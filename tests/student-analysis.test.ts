/**
 * 学生端解析状态与按需生成测试
 * 案例库：tests/cases/student-analysis.json（ID 与测试代码一一对应）
 * 覆盖可信度派生、已有解析保护、成功生成与错题归属校验
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import rawCases from './cases/student-analysis.json';

const mocks = vi.hoisted(() => ({
  getChildSession: vi.fn(),
  wrongFindFirst: vi.fn(),
  questionFindUnique: vi.fn(),
  generateAnalysis: vi.fn(),
  applyGeneratedAnalysis: vi.fn(),
  retrieveRagContext: vi.fn(),
}));

vi.mock('@/lib/child-session', () => ({
  getChildSession: mocks.getChildSession,
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    wrongQuestion: { findFirst: mocks.wrongFindFirst },
    question: { findUnique: mocks.questionFindUnique },
  },
}));

vi.mock('@/lib/solution/analysis-generator', () => ({
  generateAnalysis: mocks.generateAnalysis,
}));

vi.mock('@/lib/solution/analysis-store', () => ({
  applyGeneratedAnalysis: mocks.applyGeneratedAnalysis,
}));

vi.mock('@/lib/rag/service', () => ({
  retrieveRagContext: mocks.retrieveRagContext,
}));

import { getAnalysisStatus } from '@/lib/solution/analysis-status';
import { POST } from '@/app/api/student/questions/[id]/analysis/route';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const cases = rawCases as TestCase[];
const statusCases = cases.filter((item) => item.id.startsWith('ST-'));
const apiCases = cases.filter((item) => item.id.startsWith('SA-'));

/**
 * 构造生成解析请求
 */
function makeRequest(): NextRequest {
  return new NextRequest('http://localhost:10001/api/student/questions/wq-1/analysis', {
    method: 'POST',
  });
}

describe('学生端解析状态派生', () => {
  for (const testCase of statusCases) {
    it(`${testCase.id} ${testCase.description}`, () => {
      const status = getAnalysisStatus({
        analysis: testCase.input.analysis,
        metadata: testCase.input.metadata,
        authStatus: testCase.input.authStatus,
      });
      expect(status.label).toBe(testCase.expected.label);
      expect(status.verifiedBy).toBe(testCase.expected.verifiedBy);
      expect(status.needsReview).toBe(testCase.expected.needsReview ?? false);
      expect(status.hasAnalysis).toBe(testCase.expected.hasAnalysis);
    });
  }
});

describe('学生端按需生成解析 API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.retrieveRagContext.mockResolvedValue({ usedEmbedding: false, hits: [], context: '' });
  });

  for (const testCase of apiCases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;
      mocks.getChildSession.mockResolvedValue(
        input.authenticated
          ? { child: { id: 'child-1' }, parent: { id: 'parent-1' } }
          : null
      );
      mocks.retrieveRagContext.mockResolvedValue({
        usedEmbedding: false,
        hits: [],
        context: input.ragContext ?? '',
      });
      mocks.wrongFindFirst.mockResolvedValue(
        input.wrongQuestionFound === false
          ? null
          : {
              id: 'wq-1',
              childId: 'child-1',
              question: {
                id: 'q-1',
                type: 'SINGLE_CHOICE',
                content: '<p>1+1=?</p>',
                answer: '<p>B</p>',
                analysis: input.analysis ?? null,
                difficulty: 3,
                authStatus: 'PENDING',
                metadata: { verified_by: 'none' },
              },
            }
      );
      const generated = input.generated ?? {
        analysisHtml: '<ol><li><strong>第1步</strong><p>计算</p></li></ol>',
        needsReview: true,
        verifiedBy: 'none',
      };
      mocks.generateAnalysis.mockResolvedValue(generated);
      mocks.applyGeneratedAnalysis.mockResolvedValue({ applied: true, version: 2 });
      mocks.questionFindUnique.mockResolvedValue({
        analysis: generated.analysisHtml,
        metadata: { verified_by: generated.verifiedBy, analysisNeedsReview: generated.needsReview },
        authStatus: 'PENDING',
      });

      const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'wq-1' }) });
      expect(response.status).toBe(expected.status);
      const data = await response.json();
      if (expected.error) {
        expect(data.error).toBe(expected.error);
      }
      if (expected.status === 200) {
        expect(data.verifiedBy).toBe(expected.verifiedBy);
        expect(data.needsReview).toBe(expected.needsReview);
        expect(data.version).toBe(expected.version);
        expect(data.analysisStatus.label).toBe(expected.label);
        expect(mocks.generateAnalysis).toHaveBeenCalledTimes(1);
        expect(mocks.applyGeneratedAnalysis).toHaveBeenCalledTimes(1);
        expect(mocks.retrieveRagContext).toHaveBeenCalledTimes(1);
        expect(mocks.retrieveRagContext.mock.calls[0][0]).toBe('parent-1');
        expect(mocks.generateAnalysis.mock.calls[0][1]?.ragContext).toBe(expected.ragContext ?? '');
      } else {
        expect(mocks.generateAnalysis).not.toHaveBeenCalled();
        expect(mocks.retrieveRagContext).not.toHaveBeenCalled();
      }
    });
  }
});
