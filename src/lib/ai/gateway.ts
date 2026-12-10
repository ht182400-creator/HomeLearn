/**
 * AI 网关 - 多适配器容错网关
 *
 * 支持 DeepSeek、通义千问、智谱GLM、CodeBuddy Native 与可选的本地
 * OpenAI-compatible 模型自动切换。本地适配器默认关闭，由 LOCAL_LLM_ENABLED 控制。
 * 容错策略见 gateway-policy.ts：错误分类、指数退避、熔断、LRU 缓存、
 * 请求超时、调用账本。流式输出开始后禁止切换供应商。
 */

import OpenAI from 'openai';
import { CodeBuddyAdapter, createCodeBuddyAdapter } from './codebuddy';
import { getLocalLlmConfig } from './local-config';
import {
  buildCacheKey,
  classifyError,
  computeBackoffMs,
  DEFAULT_CIRCUIT_CONFIG,
  DEFAULT_RETRY_CONFIG,
  isAdapterAvailable,
  type CircuitState,
} from './gateway-policy';

/** AI 适配器接口（保持对外兼容） */
export interface AIAdapter {
  name: string;
  enabled: boolean;
  weight: number;
  /** 实际请求模型名，本地适配器由此覆盖云端默认模型 */
  model?: string;
  client?: OpenAI;
  codebuddyAdapter?: CodeBuddyAdapter;
}

/** 网关构造选项，仅供测试或自定义装配使用 */
export interface GatewayOptions {
  /** 是否自动初始化默认适配器 */
  autoInit?: boolean;
  /** 自定义适配器，传入后不再自动初始化 */
  adapters?: Array<{ key: string; adapter: AIAdapter }>;
}

/** 适配器运行时状态 */
interface AdapterRuntime {
  circuit: CircuitState;
  consecutiveFailures: number;
  lastFailureAt: number | null;
  halfOpenUsed: boolean;
}

/** 缓存条目 */
interface CacheEntry {
  result: string;
  expires: number;
  lastAccessed: number;
}

/**
 * 创建适配器初始运行时状态
 */
function createRuntimeState(): AdapterRuntime {
  return {
    circuit: 'CLOSED',
    consecutiveFailures: 0,
    lastFailureAt: null,
    halfOpenUsed: false,
  };
}

/** 调用账本条目 */
export interface GatewayLedgerEntry {
  adapter: string;
  success: boolean;
  cached: boolean;
  durationMs: number;
  errorAction?: string;
  timestamp: number;
}

/** 可用模型配置 */
const AI_MODELS = {
  deepseek: {
    name: 'DeepSeek Chat',
    apiKey: process.env.DEEPSEEK_API_KEY || '',
    baseURL: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
  dashscope: {
    name: 'Tongyi Qianwen',
    apiKey: process.env.DASHSCOPE_API_KEY || '',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-turbo',
  },
  zhipu: {
    name: 'Zhipu GLM',
    apiKey: process.env.ZHIPU_API_KEY || '',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
  },
} as const;

/** 缓存 TTL（毫秒） */
const CACHE_TTL_MS = 5 * 60 * 1000;
/** 缓存最大条目数（LRU） */
const CACHE_MAX_ENTRIES = 200;
/** 单次请求超时（毫秒） */
const REQUEST_TIMEOUT_MS = 30_000;
/** 账本最大条目数 */
const LEDGER_MAX_ENTRIES = 500;
/** 默认温度 */
const DEFAULT_TEMPERATURE = 0.7;
/** 默认最大输出 token */
const DEFAULT_MAX_TOKENS = 2000;
/** 本地适配器键名 */
const LOCAL_ADAPTER_KEY = 'local';
/** 本地适配器权重：启用后优先走本地，失败再回退云端 */
const LOCAL_ADAPTER_WEIGHT = 10;

/**
 * AI 网关主体
 */
export class AIGateway {
  private adapters: Map<string, AIAdapter> = new Map();
  private runtime: Map<string, AdapterRuntime> = new Map();
  private cache: Map<string, CacheEntry> = new Map();
  private ledger: GatewayLedgerEntry[] = [];

  constructor(options: GatewayOptions = {}) {
    if (options.adapters) {
      for (const { key, adapter } of options.adapters) {
        this.adapters.set(key, adapter);
        this.runtime.set(key, createRuntimeState());
      }
      return;
    }
    if (options.autoInit !== false) {
      this.initAdapters();
    }
  }

  /**
   * 初始化适配器
   */
  private initAdapters(): void {
    for (const [key, config] of Object.entries(AI_MODELS)) {
      if (!config.apiKey) continue;
      this.adapters.set(key, {
        name: config.name,
        enabled: true,
        weight: key === 'deepseek' ? 5 : key === 'dashscope' ? 3 : 2,
        model: config.model,
        client: new OpenAI({
          apiKey: config.apiKey,
          baseURL: config.baseURL,
          timeout: REQUEST_TIMEOUT_MS,
        }),
      });
    }

    const localConfig = getLocalLlmConfig();
    if (localConfig.enabled) {
      this.adapters.set(LOCAL_ADAPTER_KEY, {
        name: localConfig.name,
        enabled: true,
        weight: LOCAL_ADAPTER_WEIGHT,
        model: localConfig.model,
        client: new OpenAI({
          apiKey: localConfig.apiKey,
          baseURL: localConfig.baseURL,
          timeout: localConfig.timeoutMs,
        }),
      });
    }

    const codebuddyAdapter = createCodeBuddyAdapter();
    if (codebuddyAdapter) {
      this.adapters.set('codebuddy', {
        name: codebuddyAdapter.getName(),
        enabled: true,
        weight: 4,
        codebuddyAdapter,
      });
    }

    for (const key of this.adapters.keys()) {
      this.runtime.set(key, createRuntimeState());
    }

    if (this.adapters.size === 0) {
      console.warn('[AI Gateway] No AI adapter available. Please configure at least one provider.');
    }
  }

  /**
   * 选择可用适配器（按权重随机，跳过已尝试与熔断中的）
   */
  private selectAdapter(excluded: Set<string> = new Set()): { key: string; adapter: AIAdapter } | null {
    const now = Date.now();
    const available = [...this.adapters.entries()].filter(([key, adapter]) => {
      if (!adapter.enabled || excluded.has(key)) return false;
      const state = this.runtime.get(key);
      return isAdapterAvailable(
        state?.circuit ?? 'CLOSED',
        state?.lastFailureAt ?? null,
        now,
        DEFAULT_CIRCUIT_CONFIG
      );
    });

    if (available.length === 0) return null;

    const totalWeight = available.reduce((sum, [, adapter]) => sum + adapter.weight, 0);
    let random = Math.random() * totalWeight;
    for (const [key, adapter] of available) {
      random -= adapter.weight;
      if (random <= 0) return { key, adapter };
    }
    return { key: available[0][0], adapter: available[0][1] };
  }

  /**
   * 记录调用账本
   */
  private record(entry: GatewayLedgerEntry): void {
    this.ledger.push(entry);
    if (this.ledger.length > LEDGER_MAX_ENTRIES) {
      this.ledger.splice(0, this.ledger.length - LEDGER_MAX_ENTRIES);
    }
  }

  /**
   * 记录失败并更新熔断状态
   */
  private recordFailure(key: string, action: string): void {
    const state = this.runtime.get(key);
    if (!state) return;

    state.consecutiveFailures += 1;
    state.lastFailureAt = Date.now();
    if (state.consecutiveFailures >= DEFAULT_CIRCUIT_CONFIG.failureThreshold) {
      state.circuit = 'OPEN';
      console.warn(`[AI Gateway] Adapter ${key} circuit opened after ${state.consecutiveFailures} failures`);
    }
    void action;
  }

  /**
   * 记录成功并重置熔断状态
   */
  private recordSuccess(key: string): void {
    const state = this.runtime.get(key);
    if (!state) return;
    state.circuit = 'CLOSED';
    state.consecutiveFailures = 0;
    state.lastFailureAt = null;
    state.halfOpenUsed = false;
  }

  /**
   * 从缓存读取（同时更新 LRU 访问时间）
   */
  private getFromCache(key: string): string | null {
    const cached = this.cache.get(key);
    if (!cached) return null;
    if (cached.expires <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    cached.lastAccessed = Date.now();
    return cached.result;
  }

  /**
   * 写入缓存并执行 LRU 淘汰
   */
  private setCache(key: string, result: string): void {
    if (!result) return;
    this.cache.set(key, {
      result,
      expires: Date.now() + CACHE_TTL_MS,
      lastAccessed: Date.now(),
    });
    if (this.cache.size > CACHE_MAX_ENTRIES) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, v] of this.cache) {
        if (v.lastAccessed < oldestTime) {
          oldestTime = v.lastAccessed;
          oldestKey = k;
        }
      }
      if (oldestKey) this.cache.delete(oldestKey);
    }
  }

  /**
   * 调用单个适配器（非流式）
   */
  private async callAdapter(
    adapter: AIAdapter,
    messages: unknown[],
    signal?: AbortSignal
  ): Promise<string> {
    if (adapter.codebuddyAdapter) {
      return adapter.codebuddyAdapter.chat(messages as never[]);
    }

    const model = adapter.model ?? 'unknown';
    const response = await adapter.client!.chat.completions.create(
      {
        model,
        messages: messages as never,
        temperature: DEFAULT_TEMPERATURE,
        max_tokens: DEFAULT_MAX_TOKENS,
      },
      { signal }
    );
    return response.choices[0]?.message?.content ?? '';
  }

  /**
   * 聊天补全（非流式）
   * 保持接口兼容：返回 { content, adapter, cached }
   */
  async chat(
    messages: unknown[],
    options?: { userId?: string }
  ): Promise<{ content: string; adapter: string; cached: boolean }> {
    const startedAt = Date.now();
    // 使用消息内容做缓存键，模型维度在写入时由实际适配器补充
    const cacheKey = buildCacheKey('any', options?.userId, messages);
    const cached = this.getFromCache(cacheKey);
    if (cached !== null) {
      this.record({
        adapter: 'cache', success: true, cached: true,
        durationMs: Date.now() - startedAt, timestamp: Date.now(),
      });
      return { content: cached, adapter: 'cache', cached: true };
    }

    let lastError: unknown = null;
    const attempted = new Set<string>();

    // 有上限的迭代重试；同一次请求内不再重复选择已失败适配器
    for (let attempt = 1; attempt <= DEFAULT_RETRY_CONFIG.maxAttempts; attempt++) {
      const selected = this.selectAdapter(attempted);
      if (!selected) break;

      const { key, adapter } = selected;
      attempted.add(key);
      try {
        const content = await this.callAdapter(adapter, messages);
        this.recordSuccess(key);
        this.setCache(cacheKey, content);
        this.record({
          adapter: adapter.name, success: true, cached: false,
          durationMs: Date.now() - startedAt, timestamp: Date.now(),
        });
        return { content, adapter: adapter.name, cached: false };
      } catch (error) {
        lastError = error;
        const action = classifyError(error);
        this.recordFailure(key, action);
        this.record({
          adapter: adapter.name, success: false, cached: false,
          durationMs: Date.now() - startedAt, errorAction: action, timestamp: Date.now(),
        });

        if (action === 'TERMINAL') break;
        if (attempt < DEFAULT_RETRY_CONFIG.maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, computeBackoffMs(attempt)));
        }
      }
    }

    const message = lastError instanceof Error ? lastError.message : String(lastError ?? '未知错误');
    throw new Error(`所有 AI 适配器均不可用: ${message}`);
  }

  /**
   * 聊天补全（流式）
   * 关键：一旦开始 yield，后续错误不再切换供应商，避免内容重复
   */
  async *chatStream(
    messages: unknown[],
    options?: { userId?: string }
  ): AsyncGenerator<string, void, unknown> {
    const attempted = new Set<string>();
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= DEFAULT_RETRY_CONFIG.maxAttempts; attempt++) {
      const selected = this.selectAdapter(attempted);
      if (!selected) break;

      const { key, adapter } = selected;
      attempted.add(key);
      let streamStarted = false;

      try {
        if (adapter.codebuddyAdapter) {
          for await (const chunk of adapter.codebuddyAdapter.chatStream(messages as never[])) {
            streamStarted = true;
            yield chunk;
          }
        } else {
          const stream = await adapter.client!.chat.completions.create({
            model: adapter.model ?? 'unknown',
            messages: messages as never,
            temperature: DEFAULT_TEMPERATURE,
            max_tokens: DEFAULT_MAX_TOKENS,
            stream: true,
          });

          for await (const chunk of stream) {
            const content = chunk.choices[0]?.delta?.content ?? '';
            if (content) {
              streamStarted = true;
              yield content;
            }
          }
        }
        this.recordSuccess(key);
        return;
      } catch (error) {
        lastError = error;
        const action = classifyError(error);
        this.recordFailure(key, action);
        // 流式已开始时不切换供应商：内容已发送到客户端，切换会导致重复
        if (streamStarted) {
          console.error(`[AI Gateway] Stream interrupted after output started: ${action}`);
          return;
        }
      }
    }

    const message = lastError instanceof Error ? lastError.message : String(lastError ?? '未知错误');
    throw new Error(`所有 AI 适配器均不可用: ${message}`);
  }

  /**
   * 获取适配器状态（保持接口兼容）
   */
  getStatus(): { name: string; enabled: boolean; weight: number }[] {
    return [...this.adapters.values()].map((adapter) => ({
      name: adapter.name,
      enabled: adapter.enabled,
      weight: adapter.weight,
    }));
  }

  /**
   * 获取调用账本快照
   */
  getLedger(): GatewayLedgerEntry[] {
    return [...this.ledger];
  }

  /**
   * 重置适配器状态（保持接口兼容）
   */
  resetAdapters(): void {
    for (const [key, adapter] of this.adapters) {
      adapter.enabled = true;
      this.runtime.set(key, {
        circuit: 'CLOSED',
        consecutiveFailures: 0,
        lastFailureAt: null,
        halfOpenUsed: false,
      });
    }
    this.cache.clear();
  }
}

/** 导出单例 */
export const aiGateway = new AIGateway();
