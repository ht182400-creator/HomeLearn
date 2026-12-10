/**
 * PDF 文本清洗与题目分割测试
 * 案例库：tests/cases/question-splitting.json（ID 一一对应）
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanText } from '@/lib/services/pdf-parser';
import { identifyQuestionsFromText } from '@/lib/services/question-identifier';
import rawCases from './cases/question-splitting.json';

interface TestCase {
  id: string;
  description: string;
  input: { text: string };
  expected: {
    minQuestions?: number;
    contains?: string;
    firstNotContain?: string;
    notContain?: string;
  };
}

const cases = rawCases as TestCase[];

/**
 * 读取字符串期望值
 */
function expectString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

describe('PDF 文本清洗与题目分割', () => {
  beforeEach(() => {
    delete process.env.OPENAI_API_KEY;
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;

      if (testCase.id === 'SPLIT-003') {
        const cleaned = cleanText(input.text);
        expect(cleaned).toContain(expectString(expected.contains));
        if (expected.notContain) expect(cleaned).not.toContain(expected.notContain);
        return;
      }

      const result = await identifyQuestionsFromText(input.text, {
        subject: 'math',
        grade: '4',
        autoDetect: false,
      });
      expect(result.questions.length).toBeGreaterThanOrEqual(expected.minQuestions ?? 1);

      const joined = result.questions.map((question) => question.content).join('\n');
      if (expected.contains) expect(joined).toContain(expected.contains);
      if (expected.firstNotContain) {
        expect(result.questions[0]?.content ?? '').not.toContain(expected.firstNotContain);
      }
    });
  }
});
