/**
 * RAG 检索增强单元测试
 * 案例库：tests/cases/rag.json（ID 与测试代码一一对应）
 * 覆盖配置读取、Embedding 降级、混合召回、上下文构造、索引失效与输入校验
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import rawCases from './cases/rag.json';
import { getRagConfig, type RagConfig } from '@/lib/rag/config';
import {
  createOllamaEmbeddingProvider,
  probeOllamaAvailability,
  type EmbeddingProvider,
} from '@/lib/rag/embedding';
import {
  buildDocumentText,
  buildRagContext,
  cosineSimilarity,
  keywordOverlapScore,
  rankRagDocuments,
  toRagPlainText,
  tokenizeForRag,
  type RagDocument,
  type RagHit,
} from '@/lib/rag/retrieval';
import { indexRagEmbeddings, retrieveRagContext } from '@/lib/rag/service';
import type { RagQuestionRepository } from '@/lib/rag/types';
import {
  BindCatalogSchema,
  CreateSchoolKeyPointSchema,
  CreateTextbookEditionSchema,
  RagIndexSchema,
  RagSearchSchema,
} from '@/lib/validators/rag';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const cases = rawCases as TestCase[];
const groups = {
  config: cases.filter((item) => item.id.startsWith('RAG-CFG-')),
  embedding: cases.filter((item) => item.id.startsWith('RAG-EMB-')),
  probe: cases.filter((item) => item.id.startsWith('RAG-PROBE-')),
  retrieval: cases.filter((item) => item.id.startsWith('RAG-RET-')),
  service: cases.filter((item) => item.id.startsWith('RAG-SVC-')),
  validators: cases.filter((item) => item.id.startsWith('RAG-VAL-')),
};

/** 基准配置，避免测试中重复写默认值 */
const BASE_CONFIG: RagConfig = getRagConfig({});

/**
 * 展开 JSON 中的重复值指令，避免案例库出现超长字面量
 */
function materialize(value: any): any {
  if (Array.isArray(value)) return value.map(materialize);
  if (!value || typeof value !== 'object') return value;
  const directive = value as Record<string, any>;
  if (directive.repeatString) {
    return directive.repeatString.char.repeat(directive.repeatString.count);
  }
  if (directive.repeatArray) {
    return Array.from({ length: directive.repeatArray.count }, () => directive.repeatArray.value);
  }
  return Object.fromEntries(
    Object.entries(directive).map(([key, item]) => [key, materialize(item)])
  );
}

/**
 * 构造可注入的假 Embedding 提供方
 */
function makeProvider(input: Record<string, any>): EmbeddingProvider {
  return {
    name: 'mock-ollama',
    model: 'mock-embed',
    embed: vi.fn(async () => (input.vectors === undefined ? null : materialize(input.vectors))),
  };
}

/**
 * 构造检索场景的假仓储
 */
function makeRetrievalRepository(testCase: TestCase): {
  repository: RagQuestionRepository;
  findCandidates: ReturnType<typeof vi.fn>;
} {
  const findCandidates = vi.fn(async () => {
    if (testCase.input.repositoryThrows) throw new Error('database unavailable');
    return materialize(testCase.input.candidates ?? []);
  });
  return {
    repository: {
      findCandidates,
      findIndexable: vi.fn(async () => []),
      upsertEmbedding: vi.fn(async () => undefined),
    } as unknown as RagQuestionRepository,
    findCandidates,
  };
}

/**
 * 构造索引场景的假仓储
 */
function makeIndexRepository(testCase: TestCase): {
  repository: RagQuestionRepository;
  findIndexable: ReturnType<typeof vi.fn>;
  upsertEmbedding: ReturnType<typeof vi.fn>;
} {
  const findIndexable = vi.fn(async () => materialize(testCase.input.indexable ?? []));
  const upsertEmbedding = vi.fn(async () => {
    if (testCase.input.upsertThrows) throw new Error('write failed');
  });
  return {
    repository: {
      findCandidates: vi.fn(async () => []),
      findIndexable,
      upsertEmbedding,
    } as unknown as RagQuestionRepository,
    findIndexable,
    upsertEmbedding,
  };
}

describe('RAG 配置读取', () => {
  for (const testCase of groups.config) {
    it(`${testCase.id} ${testCase.description}`, () => {
      const config = getRagConfig(materialize(testCase.input.env));
      expect(config.enabled).toBe(testCase.expected.enabled);
      expect(config.embeddingModel).toBe(testCase.expected.embeddingModel ?? BASE_CONFIG.embeddingModel);
      expect(config.baseURL).toBe(testCase.expected.baseURL);
      expect(config.timeoutMs).toBe(testCase.expected.timeoutMs);
      expect(config.topK).toBe(testCase.expected.topK);
    });
  }
});

describe('Ollama Embedding 降级', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const testCase of groups.embedding) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const fetchMock = vi.fn(async () => {
        if (testCase.input.networkError) throw new TypeError('network down');
        const response = testCase.input.response;
        return {
          ok: response?.ok ?? false,
          status: response?.status ?? 500,
          json: async () => ({ embeddings: response?.embeddings }),
        } as unknown as Response;
      });
      const provider = createOllamaEmbeddingProvider(BASE_CONFIG, fetchMock as unknown as typeof fetch);
      const vectors = await provider.embed(materialize(testCase.input.inputs));
      expect(vectors).toEqual(testCase.expected.vectors);
      expect(fetchMock.mock.calls.length > 0).toBe(testCase.expected.fetchCalled);
    });
  }
});

describe('Ollama 可用性探测', () => {
  for (const testCase of groups.probe) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const fetchMock = vi.fn(async () => {
        if (testCase.input.networkError) throw new TypeError('offline');
        return { ok: testCase.input.ok } as Response;
      });
      const available = await probeOllamaAvailability(
        BASE_CONFIG,
        fetchMock as unknown as typeof fetch
      );
      expect(available).toBe(testCase.expected.available);
    });
  }
});

describe('RAG 纯逻辑召回', () => {
  for (const testCase of groups.retrieval) {
    it(`${testCase.id} ${testCase.description}`, () => {
      const input = testCase.input;
      if (input.document !== undefined) {
        const text = buildDocumentText(materialize(input.document) as RagDocument);
        for (const fragment of testCase.expected.includes ?? []) expect(text).toContain(fragment);
        for (const fragment of testCase.expected.excludes ?? []) expect(text).not.toContain(fragment);
        return;
      }
      if (input.text !== undefined && input.left === undefined && input.hits === undefined && input.documents === undefined) {
        expect(toRagPlainText(input.text)).toBe(testCase.expected.text ?? toRagPlainText(input.text));
        const tokens = tokenizeForRag(input.text);
        for (const token of testCase.expected.includes ?? []) expect(tokens).toContain(token);
        for (const token of testCase.expected.excludes ?? []) expect(tokens).not.toContain(token);
        return;
      }
      if (input.left !== undefined) {
        expect(cosineSimilarity(materialize(input.left), materialize(input.right))).toBeCloseTo(testCase.expected.score);
        return;
      }
      if (input.queryTokens !== undefined) {
        expect(keywordOverlapScore(input.queryTokens, input.docTokens)).toBeCloseTo(testCase.expected.score);
        return;
      }
      if (input.hits !== undefined) {
        const context = buildRagContext(materialize(input.hits), input.maxChars);
        expect(context).toBe(testCase.expected.context ?? context);
        for (const fragment of testCase.expected.includes ?? []) expect(context).toContain(fragment);
        for (const fragment of testCase.expected.excludes ?? []) expect(context).not.toContain(fragment);
        return;
      }
      const hits = rankRagDocuments(
        materialize(input.query),
        materialize(input.documents ?? []) as RagDocument[],
        input.queryEmbedding ?? null
      );
      if (testCase.expected.hitsLength !== undefined) {
        expect(hits).toHaveLength(testCase.expected.hitsLength);
      } else {
        expect(hits.length).toBeGreaterThanOrEqual(testCase.expected.minHits);
        expect(hits[0].questionId).toBe(testCase.expected.topId);
      }
    });
  }
});

describe('RAG 服务编排', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const testCase of groups.service) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const input = testCase.input;
      const config: RagConfig = { ...BASE_CONFIG, ...(input.config ?? {}) };
      const provider = makeProvider(input);
      const isIndexCase = input.indexable !== undefined;

      if (isIndexCase) {
        const { repository, findIndexable, upsertEmbedding } = makeIndexRepository(testCase);
        const result = await indexRagEmbeddings('parent-1', 50, { config, provider, repository });
        expect(result).toMatchObject(testCase.expected);
        expect(findIndexable).toHaveBeenCalledWith('parent-1', 50, config.embeddingModel);
        if (testCase.expected.indexed > 0) expect(upsertEmbedding).toHaveBeenCalledTimes(testCase.expected.indexed);
        return;
      }

      const { repository, findCandidates } = makeRetrievalRepository(testCase);
      const result = await retrieveRagContext('parent-1', input.query ?? { query: '分数' }, {
        config,
        provider,
        repository,
      });
      expect(result.hits).toHaveLength(testCase.expected.hitsLength ?? 1);
      expect(result.context).toBe(testCase.expected.context ?? result.context);
      if (testCase.expected.usedEmbedding !== undefined) {
        expect(result.usedEmbedding).toBe(testCase.expected.usedEmbedding);
      }
      if (testCase.expected.semanticScore !== undefined) {
        expect(result.hits[0].semanticScore).toBeCloseTo(testCase.expected.semanticScore);
      }
      expect(findCandidates.mock.calls.length > 0).toBe(testCase.expected.findCandidatesCalled ?? true);
      expect((provider.embed as ReturnType<typeof vi.fn>).mock.calls.length > 0).toBe(
        testCase.expected.providerCalled ?? true
      );
    });
  }
});

describe('RAG 输入校验', () => {
  const schemas = {
    RagSearchSchema,
    RagIndexSchema,
    CreateTextbookEditionSchema,
    CreateSchoolKeyPointSchema,
    BindCatalogSchema,
  };
  type SchemaName = keyof typeof schemas;

  for (const testCase of groups.validators) {
    it(`${testCase.id} ${testCase.description}`, () => {
      const name = testCase.input.schema as SchemaName;
      const result = schemas[name].safeParse(materialize(testCase.input.value));
      expect(result.success).toBe(testCase.expected.valid);
      if (!result.success) return;
      const data = result.data as Record<string, unknown>;
      if (testCase.expected.topK !== undefined) expect(data.topK).toBe(testCase.expected.topK);
      if (testCase.expected.minScore !== undefined) expect(data.minScore).toBe(testCase.expected.minScore);
      if (testCase.expected.limit !== undefined) expect(data.limit).toBe(testCase.expected.limit);
      if (testCase.expected.level !== undefined) expect(data.level).toBe(testCase.expected.level);
      if (testCase.expected.keywords !== undefined) expect(data.keywords).toEqual(testCase.expected.keywords);
    });
  }
});

/** 仅用于类型检查，避免未使用的 RagHit 导入告警 */
export type RagHitCase = RagHit;
