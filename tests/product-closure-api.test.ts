/**
 * 阶段4产品闭环 API 集成测试
 * 案例库：tests/cases/product-closure-api.json（ID 与测试代码一一对应）
 * 覆盖审核发布的权限/状态/版本留痕，以及题包导入的鉴权、许可门禁与参数分支
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import rawCases from './cases/product-closure-api.json';

/** 集中保存各层 mock，避免 vi.mock 提升导致变量未初始化 */
const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  questionFindUnique: vi.fn(),
  questionUpdate: vi.fn(),
  versionCreate: vi.fn(),
  transaction: vi.fn(),
  subjectFindUnique: vi.fn(),
  parseDatasetFile: vi.fn(),
  importDataset: vi.fn(),
}));

vi.mock('next-auth', () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock('@/lib/auth', () => ({ authOptions: {} }));

vi.mock('@/lib/db', () => ({
  prisma: {
    question: {
      findUnique: mocks.questionFindUnique,
      update: mocks.questionUpdate,
    },
    questionVersion: { create: mocks.versionCreate },
    subject: { findUnique: mocks.subjectFindUnique },
    $transaction: mocks.transaction,
  },
}));

vi.mock('@/lib/dataset/file-loader', () => ({
  parseDatasetFile: mocks.parseDatasetFile,
}));

vi.mock('@/lib/dataset/import-service', () => ({
  importDataset: mocks.importDataset,
}));

vi.mock('@/lib/dataset/prisma-repository', () => ({
  prismaQuestionRepository: {},
}));

import { PATCH } from '@/app/api/questions/[id]/route';
import { POST } from '@/app/api/dataset/import/route';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const cases = rawCases as TestCase[];
const reviewCases = cases.filter((item) => item.id.startsWith('PC-REVIEW-'));
const importCases = cases.filter((item) => item.id.startsWith('PC-IMPORT-'));

/**
 * 构造带 JSON body 的 NextRequest
 */
function makeRequest(path: string, body: Record<string, unknown>): NextRequest {
  return new NextRequest(`http://localhost:10001${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('阶段4审核发布 API 集成测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  for (const testCase of reviewCases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;
      mocks.getServerSession.mockResolvedValue(
        input.authenticated ? { user: { id: 'parent-1' } } : null
      );
      mocks.questionFindUnique.mockResolvedValue(input.question ?? null);
      mocks.versionCreate.mockResolvedValue({ id: 'version-1' });
      mocks.questionUpdate.mockResolvedValue({ id: 'q1' });
      mocks.transaction.mockResolvedValue([{ id: 'version-1' }, { id: 'q1' }]);

      const response = await PATCH(
        makeRequest('/api/questions/q1', { action: input.action }),
        { params: { id: 'q1' } }
      );
      expect(response.status).toBe(expected.status);

      const data = await response.json();
      if (expected.error) {
        expect(data.error).toBe(expected.error);
      }
      if (expected.status === 200) {
        const updateData = mocks.questionUpdate.mock.calls[0][0].data;
        expect(updateData.authStatus).toBe(expected.authStatus);
        expect(updateData.status).toBe(expected.questionStatus);
        expect(updateData.metadata.verified_by).toBe(expected.verifiedBy);
        expect(updateData.version).toBe(expected.version);
        expect(mocks.versionCreate).toHaveBeenCalledTimes(expected.versionCreated ? 1 : 0);
      }
    });
  }
});

describe('阶段4题包导入 API 集成测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  for (const testCase of importCases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;
      mocks.getServerSession.mockResolvedValue(
        input.authenticated ? { user: { id: 'parent-1' } } : null
      );
      mocks.subjectFindUnique.mockResolvedValue(
        input.subjectFound ? { id: 'subject-1' } : null
      );
      mocks.parseDatasetFile.mockImplementation(() => {
        if (input.parseError) throw new Error(input.parseError);
        return input.parsedRecords ?? [];
      });
      mocks.importDataset.mockImplementation(async () => {
        if (input.importError) throw new Error(input.importError);
        return input.importResult ?? { imported: 0 };
      });

      const response = await POST(makeRequest('/api/dataset/import', {
        datasetId: input.datasetId,
        subjectId: 'subject-1',
        fileName: 'dataset.jsonl',
        content: '{"q":"1+1=?"}',
        limit: 50,
      }));
      expect(response.status).toBe(expected.status);

      const data = await response.json();
      if (expected.error) {
        expect(data.error).toBe(expected.error);
      }
      if (expected.imported !== undefined) {
        expect(data.result.imported).toBe(expected.imported);
      }
      if (expected.importCalled !== undefined) {
        expect(mocks.importDataset.mock.calls.length > 0).toBe(expected.importCalled);
      }
      if (expected.status === 200) {
        const options = mocks.importDataset.mock.calls[0][0];
        expect(options.userId).toBe('parent-1');
        expect(options.subjectId).toBe('subject-1');
        expect(mocks.parseDatasetFile).toHaveBeenCalledWith('dataset.jsonl', '{"q":"1+1=?"}');
      }
    });
  }
});
