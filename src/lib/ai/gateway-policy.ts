/**
 * AI 网关容错策略（纯函数，可独立测试）
 *
 * 设计参考：错误分类状态机 + 指数退避 + 熔断 + 会话黏性。
 * 关键原则：流式输出一旦开始，禁止切换供应商，否则内容重复或语义断裂。
 */

/** 错误处置动作 */
export type ErrorAction = 'RETRYABLE' | 'FAILOVER' | 'TERMINAL';

/** 熔断器状态 */
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

/** 熔断器配置 */
export interface CircuitBreakerConfig {
  /** 触发熔断的连续失败次数 */
  failureThreshold: number;
  /** 熔断冷却时间（毫秒） */
  cooldownMs: number;
  /** 半开探测允许的请求数 */
  halfOpenProbes: number;
}

/** 默认熔断配置 */
export const DEFAULT_CIRCUIT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 3,
  cooldownMs: 60_000,
  halfOpenProbes: 1,
};

/** 重试配置 */
export interface RetryConfig {
  /** 最大尝试次数（含首次） */
  maxAttempts: number;
  /** 退避基数（毫秒） */
  backoffBaseMs: number;
  /** 退避上限（毫秒） */
  backoffCapMs: number;
}

/** 默认重试配置 */
export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxAttempts: 3,
  backoffBaseMs: 200,
  backoffCapMs: 5_000,
};

/**
 * 错误分类
 *
 * - RETRYABLE：超时/连接重置/5xx，可重试同一供应商
 * - FAILOVER：429/配额耗尽，应切换供应商
 * - TERMINAL：参数错误/内容拦截/超长输入，重试无意义
 */
export function classifyError(error: unknown): ErrorAction {
  if (!error) return 'TERMINAL';

  const raw = error instanceof Error ? error.message : String(error);
  const message = raw.toLowerCase();
  const status = extractStatus(error);

  if (status === 429 || message.includes('rate limit') || message.includes('quota')) {
    return 'FAILOVER';
  }
  if (status !== null && status >= 500) return 'RETRYABLE';
  if (
    message.includes('timeout') ||
    message.includes('etimedout') ||
    message.includes('econnreset') ||
    message.includes('network') ||
    message.includes('abort')
  ) {
    return 'RETRYABLE';
  }
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    message.includes('context length') ||
    message.includes('content filter') ||
    message.includes('invalid')
  ) {
    return 'TERMINAL';
  }
  return 'FAILOVER';
}

/**
 * 从错误对象中提取 HTTP 状态码
 */
function extractStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
  const value = candidate.status ?? candidate.statusCode ?? candidate.response?.status;
  return typeof value === 'number' ? value : null;
}

/**
 * 计算第 attempt 次失败后的退避时长（指数退避 + 抖动）
 *
 * @param attempt 从 1 开始的失败次数
 * @param config 重试配置
 */
export function computeBackoffMs(attempt: number, config: RetryConfig = DEFAULT_RETRY_CONFIG): number {
  const exponential = config.backoffBaseMs * Math.pow(2, Math.max(0, attempt - 1));
  const capped = Math.min(config.backoffCapMs, exponential);
  // 抖动：0.5~1.0 倍，避免多个请求同时重试造成惊群
  return Math.round(capped * (0.5 + Math.random() * 0.5));
}

/**
 * 判断指定适配器在熔断状态下是否可用
 *
 * @param state 当前熔断状态
 * @param lastFailureAt 最后失败时间（毫秒时间戳）
 * @param now 当前时间（毫秒时间戳）
 * @param config 熔断配置
 */
export function isAdapterAvailable(
  state: CircuitState,
  lastFailureAt: number | null,
  now: number,
  config: CircuitBreakerConfig = DEFAULT_CIRCUIT_CONFIG
): boolean {
  if (state === 'CLOSED') return true;
  if (state === 'HALF_OPEN') return true;
  if (lastFailureAt === null) return true;
  return now - lastFailureAt >= config.cooldownMs;
}

/**
 * 构建缓存键：包含模型、用户、消息内容，避免跨用户污染
 */
export function buildCacheKey(
  model: string,
  userId: string | undefined,
  messages: unknown[],
  options?: { temperature?: number; maxTokens?: number }
): string {
  const stable = JSON.stringify({
    model,
    userId: userId ?? 'anonymous',
    messages,
    temperature: options?.temperature ?? 0.7,
    maxTokens: options?.maxTokens ?? 2000,
  });
  // 简单非加密哈希，避免长文本直接做 Map 键占用内存
  let hash = 2166136261;
  for (let i = 0; i < stable.length; i++) {
    hash ^= stable.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${model}:${(hash >>> 0).toString(36)}`;
}
