/**
 * AI 网关本地模型适配器测试
 * 案例库：tests/cases/gateway-local.json（ID 与测试代码一一对应）
 * 覆盖 feature flag、配置回退、启用/禁用、超时回退、流式回退与账本脱敏
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type OpenAI from 'openai';
import rawCases from './cases/gateway-local.json';
import { AIGateway, type AIAdapter } from '@/lib/ai/gateway';
import { DEFAULT_RETRY_CONFIG } from '@/lib/ai/gateway-policy';
import { getLocalLlmConfig } from '@/lib/ai/local-config';

interface TestCase {
  id: string;
  description: string;
  input: {
    env?: Record<string, string>;
    envs?: Record<string, string>[];
    messages?: unknown[];
    localError?: string;
    localContent?: string;
    cloudContent?: string;
    localChunks?: string[];
    cloudChunks?: string[];
    streamErrorAfter?: number;
    withLocal?: boolean;
  };
  expected: Record<string, unknown>;
}

const cases = rawCases as TestCase[];
const LOCAL_NAME = 'Local OpenAI-compatible';
const CLOUD_NAME = 'Cloud';
let originalBackoffBase: number;

/**
 * 读取字符串期望值
 */
function expectString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * 读取数字期望值
 */
function expectNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/**
 * 构造模拟 OpenAI 客户端，仅实现网关用到的 chat.completions.create
 */
function createFakeClient(options: {
  content?: string;
  error?: unknown;
  streamChunks?: string[];
  streamErrorAfter?: number;
}): { client: OpenAI; create: ReturnType<typeof vi.fn> } {
  const create = vi.fn(async (params: { stream?: boolean }) => {
    if (options.error) throw options.error;
    if (params.stream) {
      return (async function* () {
        for (const chunk of options.streamChunks ?? []) {
          yield { choices: [{ delta: { content: chunk } }] };
        }
        if (options.streamErrorAfter !== undefined) {
          throw new Error('network interrupted after stream started');
        }
      })();
    }
    return { choices: [{ message: { content: options.content ?? '' } }] };
  });
  return { client: { chat: { completions: { create } } } as unknown as OpenAI, create };
}

/**
 * 构造网关与两个受控适配器
 */
function createGateway(
  localClient: OpenAI,
  cloudClient: OpenAI,
  withLocal = true
): AIGateway {
  const adapters: Array<{ key: string; adapter: AIAdapter }> = [];
  if (withLocal) {
    adapters.push({
      key: 'local',
      adapter: {
        name: LOCAL_NAME,
        enabled: true,
        weight: 10,
        model: 'local-model',
        client: localClient,
      },
    });
  }
  adapters.push({
    key: 'cloud',
    adapter: {
      name: CLOUD_NAME,
      enabled: true,
      weight: 1,
      model: 'cloud-model',
      client: cloudClient,
    },
  });
  return new AIGateway({ autoInit: false, adapters });
}

/**
 * 收集流式输出
 */
async function collectStream(gateway: AIGateway, messages: unknown[]): Promise<string> {
  let content = '';
  for await (const chunk of gateway.chatStream(messages)) {
    content += chunk;
  }
  return content;
}

describe('AI 网关本地模型适配器', () => {
  beforeAll(() => {
    originalBackoffBase = DEFAULT_RETRY_CONFIG.backoffBaseMs;
    DEFAULT_RETRY_CONFIG.backoffBaseMs = 0;
  });

  afterAll(() => {
    DEFAULT_RETRY_CONFIG.backoffBaseMs = originalBackoffBase;
  });

  beforeEach(() => {
    // 固定选择第一个可用适配器，使回退路径确定可测
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const input = testCase.input;
      const expected = testCase.expected;

      switch (testCase.id) {
        case 'GW-LOCAL-001':
        case 'GW-LOCAL-002':
        case 'GW-LOCAL-004': {
          const config = getLocalLlmConfig(input.env ?? {});
          expect(config.enabled).toBe(Boolean(expected.enabled));
          if (expected.baseURL !== undefined) {
            expect(config.baseURL).toBe(expectString(expected.baseURL));
          }
          if (expected.model !== undefined) {
            expect(config.model).toBe(expectString(expected.model));
          }
          if (expected.apiKey !== undefined) {
            expect(config.apiKey).toBe(expectString(expected.apiKey));
          }
          if (expected.timeoutMs !== undefined) {
            expect(config.timeoutMs).toBe(expectNumber(expected.timeoutMs));
          }
          break;
        }

        case 'GW-LOCAL-003': {
          const configs = (input.envs ?? []).map((env) => getLocalLlmConfig(env));
          expect(configs).toHaveLength(expectNumber(expected.count));
          expect(configs.every((config) => config.enabled)).toBe(Boolean(expected.enabled));
          break;
        }

        case 'GW-LOCAL-005': {
          const local = createFakeClient({ content: 'local' });
          const cloud = createFakeClient({ content: 'cloud' });
          const gateway = createGateway(local.client, cloud.client, input.withLocal === true);
          const names = gateway.getStatus().map((adapter) => adapter.name);
          expect(names).toContain(expectString(expected.cloudName));
          if (input.withLocal === true) {
            expect(names).toContain(expectString(expected.localName));
          } else {
            expect(names).not.toContain(expectString(expected.localName));
          }
          break;
        }

        case 'GW-LOCAL-006': {
          const local = createFakeClient({ error: new Error(expectString(input.localError)) });
          const cloud = createFakeClient({ content: expectString(input.cloudContent) });
          const gateway = createGateway(local.client, cloud.client);
          const result = await gateway.chat(input.messages ?? []);
          expect(result.content).toBe(expectString(expected.content));
          expect(result.adapter).toBe(expectString(expected.adapter));
          expect(local.create).toHaveBeenCalledTimes(expectNumber(expected.localCalls));
          expect(cloud.create).toHaveBeenCalledTimes(expectNumber(expected.cloudCalls));
          break;
        }

        case 'GW-LOCAL-007': {
          const local = createFakeClient({ error: new Error(expectString(input.localError)) });
          const cloud = createFakeClient({ streamChunks: input.cloudChunks ?? [] });
          const gateway = createGateway(local.client, cloud.client);
          const content = await collectStream(gateway, input.messages ?? []);
          expect(content).toBe(expectString(expected.content));
          expect(cloud.create).toHaveBeenCalledTimes(expectNumber(expected.cloudCalls));
          break;
        }

        case 'GW-LOCAL-008': {
          const local = createFakeClient({
            streamChunks: input.localChunks ?? [],
            streamErrorAfter: input.streamErrorAfter,
          });
          const cloud = createFakeClient({ streamChunks: ['unexpected-cloud'] });
          const gateway = createGateway(local.client, cloud.client);
          const content = await collectStream(gateway, input.messages ?? []);
          expect(content).toBe(expectString(expected.content));
          expect(cloud.create).toHaveBeenCalledTimes(expectNumber(expected.cloudCalls));
          break;
        }

        case 'GW-LOCAL-009': {
          const local = createFakeClient({ content: 'local' });
          const cloud = createFakeClient({ content: expectString(input.cloudContent) });
          const gateway = createGateway(local.client, cloud.client);
          await gateway.chat(input.messages ?? []);
          const ledger = gateway.getLedger();
          expect(JSON.stringify(ledger)).not.toContain(expectString(expected.forbiddenText));
          expect(ledger.length).toBeLessThanOrEqual(expectNumber(expected.maxEntries));
          break;
        }

        case 'GW-LOCAL-010': {
          const local = createFakeClient({ content: expectString(input.localContent) });
          const cloud = createFakeClient({ content: 'cloud' });
          const gateway = createGateway(local.client, cloud.client);
          const messages = input.messages ?? [];
          const first = await gateway.chat(messages);
          const second = await gateway.chat(messages);
          expect(first.content).toBe(expectString(expected.content));
          expect(second.content).toBe(expectString(expected.content));
          expect(second.adapter).toBe(expectString(expected.adapter));
          expect(second.cached).toBe(true);
          expect(local.create).toHaveBeenCalledTimes(expectNumber(expected.localCalls));
          expect(cloud.create).toHaveBeenCalledTimes(expectNumber(expected.cloudCalls));
          break;
        }

        case 'GW-LOCAL-011': {
          const local = createFakeClient({ content: expectString(input.localContent) });
          const cloud = createFakeClient({ content: 'cloud' });
          const gateway = createGateway(local.client, cloud.client);
          const messages = input.messages ?? [];
          await gateway.chat(messages);
          await gateway.chat(messages);
          gateway.resetAdapters();
          const third = await gateway.chat(messages);
          expect(third.content).toBe(expectString(expected.content));
          expect(third.adapter).toBe(expectString(expected.adapter));
          expect(third.cached).toBe(false);
          expect(local.create).toHaveBeenCalledTimes(expectNumber(expected.localCalls));
          break;
        }

        default:
          throw new Error(`未实现的测试 ID: ${testCase.id}`);
      }
    });
  }
});
