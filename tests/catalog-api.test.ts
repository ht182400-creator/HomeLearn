/**
 * 教材考点与 RAG 接口集成测试
 * 案例库：tests/cases/catalog-api.json（ID 与测试代码一一对应）
 * 覆盖鉴权、参数校验、用户隔离、绑定授权与检索服务降级
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import rawCases from './cases/catalog-api.json';

/** 集中保存各层 mock，避免 vi.mock 提升导致变量未初始化 */
const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  subjectFindUnique: vi.fn(),
  textbookFindMany: vi.fn(),
  textbookFindFirst: vi.fn(),
  textbookCreate: vi.fn(),
  keyPointFindMany: vi.fn(),
  keyPointFindFirst: vi.fn(),
  keyPointCreate: vi.fn(),
  questionFindFirst: vi.fn(),
  deleteEditionRelation: vi.fn(),
  deleteKeyPointRelation: vi.fn(),
  deleteEmbedding: vi.fn(),
  createEditionRelation: vi.fn(),
  createKeyPointRelation: vi.fn(),
  transaction: vi.fn(),
  retrieveRagContext: vi.fn(),
  indexRagEmbeddings: vi.fn(),
  enqueueRagIndexJob: vi.fn(),
  getRagIndexJob: vi.fn(),
  scheduleRagIndexWorker: vi.fn(),
}));

vi.mock('next-auth', () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock('@/lib/auth', () => ({ authOptions: {} }));

vi.mock('@/lib/db', () => ({
  default: {
    subject: { findUnique: mocks.subjectFindUnique },
    textbookEdition: {
      findMany: mocks.textbookFindMany,
      findFirst: mocks.textbookFindFirst,
      create: mocks.textbookCreate,
    },
    schoolKeyPoint: {
      findMany: mocks.keyPointFindMany,
      findFirst: mocks.keyPointFindFirst,
      create: mocks.keyPointCreate,
    },
    question: { findFirst: mocks.questionFindFirst },
    questionTextbookEdition: {
      deleteMany: mocks.deleteEditionRelation,
      createMany: mocks.createEditionRelation,
    },
    questionKeyPoint: {
      deleteMany: mocks.deleteKeyPointRelation,
      createMany: mocks.createKeyPointRelation,
    },
    questionEmbedding: { deleteMany: mocks.deleteEmbedding },
    $transaction: mocks.transaction,
  },
}));

vi.mock('@/lib/rag/service', () => ({
  retrieveRagContext: mocks.retrieveRagContext,
  indexRagEmbeddings: mocks.indexRagEmbeddings,
}));

vi.mock('@/lib/rag/index-jobs', () => ({
  enqueueRagIndexJob: mocks.enqueueRagIndexJob,
  getRagIndexJob: mocks.getRagIndexJob,
  scheduleRagIndexWorker: mocks.scheduleRagIndexWorker,
}));

import { GET as getEditions, POST as postEdition } from '@/app/api/catalog/textbook-editions/route';
import { GET as getKeyPoints, POST as postKeyPoint } from '@/app/api/catalog/key-points/route';
import { POST as postBind } from '@/app/api/catalog/bind/route';
import { POST as postRagSearch } from '@/app/api/rag/search/route';
import { GET as getRagIndex, POST as postRagIndex } from '@/app/api/rag/index/route';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const cases = rawCases as TestCase[];

/**
 * 构造 JSON POST 请求
 */
function makePost(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:10001/api/catalog/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * 构造带 editionId 的考点查询请求
 */
function makeKeyPointGet(editionId?: string): NextRequest {
  const suffix = editionId ? `?editionId=${editionId}` : '';
  return new NextRequest(`http://localhost:10001/api/catalog/key-points${suffix}`);
}

/**
 * 根据案例配置各层 mock
 */
function configureMocks(input: Record<string, any>): void {
  mocks.getServerSession.mockResolvedValue(
    input.authenticated ? { user: { id: 'parent-1' } } : null
  );
  mocks.subjectFindUnique.mockResolvedValue(
    input.subjectFound === false ? null : { id: 'subject-1' }
  );
  mocks.textbookFindFirst.mockResolvedValue(
    input.editionFound === false ? null : { id: 'edition-1' }
  );
  mocks.keyPointFindFirst.mockResolvedValue(
    input.parentFound === false ? null : { id: 'kp-parent' }
  );
  mocks.questionFindFirst.mockResolvedValue(
    input.questionFound === false ? null : { id: 'q1' }
  );
  mocks.textbookCreate.mockImplementation(async () => {
    if (input.dbConflict) {
      const error = new Error('duplicate') as Error & { code?: string };
      error.code = 'P2002';
      throw error;
    }
    return { id: 'edition-1' };
  });
  mocks.keyPointCreate.mockResolvedValue({ id: 'kp-1' });

  const editions = input.catalogEditionCount !== undefined
    ? Array.from({ length: input.catalogEditionCount }, (_, index) => ({ id: `e${index + 1}` }))
    : (input.editions ?? []);
  const keyPoints = input.catalogKeyPointCount !== undefined
    ? Array.from({ length: input.catalogKeyPointCount }, (_, index) => ({ id: `kp${index + 1}` }))
    : (input.keyPoints ?? []);
  mocks.textbookFindMany.mockResolvedValue(editions);
  mocks.keyPointFindMany.mockResolvedValue(keyPoints);
  mocks.transaction.mockResolvedValue([]);

  mocks.retrieveRagContext.mockImplementation(async () => {
    if (input.ragThrows) throw new Error('rag unavailable');
    return input.ragResult ?? { usedEmbedding: false, hits: [], context: '' };
  });
  mocks.indexRagEmbeddings.mockResolvedValue(
    input.indexResult ?? { scanned: 0, indexed: 0, skipped: 0, failed: 0 }
  );
  mocks.enqueueRagIndexJob.mockResolvedValue(
    input.enqueueResult ?? {
      taskId: 'task-1',
      status: 'QUEUED',
      limit: input.body?.limit ?? 50,
      attempts: 0,
      maxAttempts: 3,
      scanned: 0,
      indexed: 0,
      skipped: 0,
      failed: 0,
      lastError: null,
      createdAt: new Date('2026-12-09T12:00:00.000Z'),
      finishedAt: null,
    }
  );
  mocks.getRagIndexJob.mockImplementation(async (userId: string, taskId: string) => {
    if (input.taskNotFound) return null;
    return {
      taskId,
      status: input.taskStatus ?? 'SUCCEEDED',
      limit: 50,
      attempts: 1,
      maxAttempts: 3,
      scanned: 1,
      indexed: 1,
      skipped: 0,
      failed: 0,
      lastError: null,
      createdAt: new Date('2026-12-09T12:00:00.000Z'),
      finishedAt: new Date('2026-12-09T12:00:01.000Z'),
    };
  });
  mocks.scheduleRagIndexWorker.mockImplementation(() => undefined);
}

/**
 * 按案例路由调用对应 Route Handler
 */
async function callRoute(input: Record<string, any>) {
  switch (`${input.route}:${input.method}`) {
    case 'editions:GET':
      return getEditions();
    case 'editions:POST':
      return postEdition(makePost(input.body ?? {}));
    case 'key-points:GET':
      return getKeyPoints(makeKeyPointGet(input.editionId));
    case 'key-points:POST':
      return postKeyPoint(makePost(input.body ?? {}));
    case 'bind:POST':
      return postBind(makePost(input.body ?? {}));
    case 'rag-search:POST':
      return postRagSearch(makePost(input.body ?? {}));
    case 'rag-index:POST':
      return postRagIndex(makePost(input.body ?? {}));
    case 'rag-index:GET':
      return getRagIndex(new NextRequest(
        `http://localhost:10001/api/rag/index${input.taskId ? `?taskId=${encodeURIComponent(input.taskId)}` : ''}`
      ));
    default:
      throw new Error(`未支持的测试路由: ${input.route}:${input.method}`);
  }
}

describe('教材考点与 RAG 接口集成测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      configureMocks(testCase.input);
      const response = await callRoute(testCase.input);
      expect(response.status).toBe(testCase.expected.status);
      const data = await response.json();

      if (testCase.expected.error) {
        expect(data.error).toBe(testCase.expected.error);
      }
      if (testCase.expected.errorField) {
        expect(
          (data.details ?? []).some((detail: any) => detail.path?.includes(testCase.expected.errorField))
        ).toBe(true);
      }
      if (testCase.expected.count !== undefined) {
        const list = testCase.input.route === 'editions' ? data.editions : data.keyPoints;
        expect(list).toHaveLength(testCase.expected.count);
      }
      if (testCase.expected.editionFilter) {
        expect(mocks.keyPointFindMany.mock.calls[0][0].where.editionId).toBe(
          testCase.expected.editionFilter
        );
      }
      if (testCase.expected.created === 'edition') {
        expect(mocks.textbookCreate).toHaveBeenCalledTimes(1);
      }
      if (testCase.expected.created === 'keyPoint') {
        expect(mocks.keyPointCreate).toHaveBeenCalledTimes(1);
      }
      if (testCase.expected.transactionCalls !== undefined) {
        expect(mocks.transaction).toHaveBeenCalledTimes(testCase.expected.transactionCalls);
      }
      if (testCase.expected.deleteEmbeddingCalled) {
        expect(mocks.deleteEmbedding).toHaveBeenCalledTimes(1);
      }
      if (testCase.expected.editionCount !== undefined) {
        expect(data.editionCount).toBe(testCase.expected.editionCount);
      }
      if (testCase.expected.keyPointCount !== undefined) {
        expect(data.keyPointCount).toBe(testCase.expected.keyPointCount);
      }
      if (testCase.expected.ragCalled) {
        expect(mocks.retrieveRagContext).toHaveBeenCalledTimes(1);
        expect(mocks.retrieveRagContext.mock.calls[0][0]).toBe(testCase.expected.ragUserId);
        expect(mocks.retrieveRagContext.mock.calls[0][1].query).toContain(testCase.expected.queryContains);
        // 校验结构化日志来源已由路由层注入
        if (testCase.expected.ragSource) {
          expect(mocks.retrieveRagContext.mock.calls[0][2]).toMatchObject({
            source: testCase.expected.ragSource,
          });
        }
      }
      if (testCase.expected.indexLimit !== undefined) {
        expect(mocks.enqueueRagIndexJob).toHaveBeenCalledWith('parent-1', testCase.expected.indexLimit);
        expect(mocks.scheduleRagIndexWorker).toHaveBeenCalledTimes(1);
        expect(data.taskId).toBe(testCase.expected.taskId);
      }
      if (testCase.expected.taskStatus !== undefined) {
        expect(mocks.getRagIndexJob).toHaveBeenCalledWith('parent-1', testCase.input.taskId);
        expect(data.taskId).toBe(testCase.input.taskId);
        expect(data.status).toBe(testCase.expected.taskStatus);
      }
    });
  }
});
