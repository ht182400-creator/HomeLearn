/**
 * AI 解析生成与写入测试
 * 案例库：tests/cases/analysis-generator.json（ID 与测试代码一一对应）
 * 覆盖答案校验、置信度、人工复核、AI 回退、已有解析保护与版本留痕
 */
import { describe, expect, it } from 'vitest';
import rawCases from './cases/analysis-generator.json';
import type { NormalizedQuestion } from '@/lib/dataset/types';
import { generateAnalysis } from '@/lib/solution/analysis-generator';
import { applyGeneratedAnalysis } from '@/lib/solution/analysis-store';
import type {
  AnalysisSaveInput,
  AnalysisStoreRepository,
  QuestionAnalysisSnapshot,
} from '@/lib/solution/analysis-store';

interface TestCase {
  id: string;
  description: string;
  input: {
    question: {
      sourceKey: string;
      type: string;
      content: string;
      answer: string;
    };
    ai?: Record<string, unknown>;
    aiContent?: string;
    aiError?: string;
    store?: {
      existingAnalysis: string | null;
      version: number;
      force?: boolean;
      questionNotFound?: boolean;
    };
  };
  expected: Record<string, unknown>;
}

const cases = rawCases as TestCase[];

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
 * 读取布尔期望值
 */
function expectBoolean(value: unknown): boolean {
  return typeof value === 'boolean' ? value : false;
}

/**
 * 构造归一化题目
 */
function makeQuestion(input: TestCase['input']['question']): NormalizedQuestion {
  return {
    sourceKey: input.sourceKey,
    datasetId: input.sourceKey.split(':')[0],
    originalId: input.sourceKey.split(':')[1] ?? input.sourceKey,
    type: input.type,
    content: input.content,
    answer: input.answer,
    difficulty: 3,
    topicPaths: [],
    metadata: {},
  };
}

/**
 * 构造可控网关
 */
function createFakeGateway(content: string, error?: string) {
  return {
    async chat() {
      if (error) throw new Error(error);
      return { content };
    },
  };
}

/**
 * 构造测试仓储
 */
function createFakeStore(snapshot: QuestionAnalysisSnapshot | null): AnalysisStoreRepository & {
  saves: AnalysisSaveInput[];
} {
  const saves: AnalysisSaveInput[] = [];
  return {
    saves,
    async findById() {
      return snapshot;
    },
    async save(input: AnalysisSaveInput) {
      saves.push(input);
    },
  };
}

describe('AI 解析生成与写入', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const input = testCase.input;
      const expected = testCase.expected;
      const question = makeQuestion(input.question);
      const aiContent = input.aiContent ?? JSON.stringify(input.ai ?? {});
      const gateway = createFakeGateway(aiContent, input.aiError);
      const generated = await generateAnalysis(question, {
        gateway,
        userId: 'user-test',
      });

      if (input.store) {
        const store = createFakeStore(input.store.questionNotFound ? null : {
          id: question.sourceKey,
          version: input.store.version,
          content: question.content,
          answer: question.answer,
          analysis: input.store.existingAnalysis,
          metadata: { datasetId: 'TEST' },
          authStatus: 'PENDING',
        });
        const result = await applyGeneratedAnalysis(question.sourceKey, generated, {
          repository: store,
          force: input.store.force === true,
          userId: 'user-test',
        });

        expect(result.applied).toBe(expectBoolean(expected.applied));
        if (expected.reason !== undefined) {
          expect(result.reason).toBe(expectString(expected.reason));
        }
        if (expected.version !== undefined) {
          expect(result.version).toBe(expectNumber(expected.version));
        }
        expect(store.saves).toHaveLength(expectNumber(expected.saves));
        if (store.saves.length > 0) {
          const saved = store.saves[0];
          expect(saved.metadata.verified_by).toBe(expectString(expected.verifiedBy));
          expect(saved.metadata.analysisNeedsReview).toBe(expectBoolean(expected.needsReview));
        }
        return;
      }

      expect(generated.verification).toBe(expectString(expected.verification));
      expect(generated.needsReview).toBe(expectBoolean(expected.needsReview));
      expect(generated.verifiedBy).toBe(expectString(expected.verifiedBy));
      expect(generated.source).toBe(expectString(expected.source));
      expect(generated.formatValid).toBe(expectBoolean(expected.formatValid));
      if (expected.minConfidence !== undefined) {
        expect(generated.confidence).toBeGreaterThanOrEqual(expectNumber(expected.minConfidence));
      }
      if (expected.maxConfidence !== undefined) {
        expect(generated.confidence).toBeLessThanOrEqual(expectNumber(expected.maxConfidence));
      }
      if (expected.contains !== undefined) {
        expect(generated.failureReason ?? '').toContain(expectString(expected.contains));
      }
      expect(generated.analysisHtml).toContain('最终答案');
    });
  }
});
