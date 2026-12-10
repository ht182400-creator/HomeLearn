/**
 * RAG 效果指标单元测试
 * 案例库：tests/cases/rag-metrics.json（ID 与测试代码一一对应）
 */
import { describe, expect, it } from 'vitest';
import rawCases from './cases/rag-metrics.json';
import { computeRagMetrics, type RagEvalCaseResult } from '@/lib/rag/metrics';

interface TestCase {
  id: string;
  description: string;
  input: { results: RagEvalCaseResult[] };
  expected: Record<string, number>;
}

const cases = rawCases as TestCase[];

describe('RAG 效果指标', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, () => {
      const metrics = computeRagMetrics(testCase.input.results);
      expect(metrics.total).toBe(testCase.expected.total);
      expect(metrics.hits).toBe(testCase.expected.hits);
      expect(metrics.hitAtK).toBeCloseTo(testCase.expected.hitAtK);
      expect(metrics.mrrAtK).toBeCloseTo(testCase.expected.mrrAtK);
      expect(metrics.fallbackRate).toBeCloseTo(testCase.expected.fallbackRate);
      expect(metrics.details).toHaveLength(testCase.input.results.length);
    });
  }
});
