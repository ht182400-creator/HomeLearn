/**
 * 解析公式修复与渲染测试
 * 案例库：tests/cases/analysis-formula.json（ID 与测试代码一一对应）
 * 覆盖模板变量、cases 环境、相向而行推导纠错、生成入库修复与提示词约束。
 */
import { describe, expect, it, vi } from 'vitest';
import rawCases from './cases/analysis-formula.json';
import { normalizeMathForPreview, repairAnalysisText } from '@/lib/solution/analysis-text';
import { renderAnalysisHtml } from '@/lib/solution/math-render';
import { normalizeLatexForDisplay } from '@/lib/utils';
import { generateAnalysis } from '@/lib/solution/analysis-generator';
import type { NormalizedQuestion } from '@/lib/dataset/types';

// 测试仅注入 fake gateway，禁止真实网关加载本机凭据
vi.mock('@/lib/ai/gateway', () => ({
  aiGateway: {
    async chat() {
      throw new Error('测试不应调用真实 AI 网关');
    },
  },
}));

interface TestCase {
  id: string;
  description: string;
  input: {
    text?: string;
    ai?: Record<string, unknown>;
  };
  expected: {
    repairContains?: string[];
    repairNotContains?: string[];
    previewContains?: string[];
    previewNotContains?: string[];
    renderContains?: string[];
    renderNotContains?: string[];
    generatedContains?: string[];
    generatedNotContains?: string[];
    promptContains?: string[];
  };
}

const cases = rawCases as TestCase[];

/**
 * 构造归一化题目。
 */
function makeQuestion(): NormalizedQuestion {
  return {
    sourceKey: 'TEST:relative-speed',
    datasetId: 'TEST',
    originalId: 'relative-speed',
    type: 'SINGLE_CHOICE',
    content: '<p>快慢两列火车相向而行，快车速度是慢车的2倍。</p>',
    answer: '<p>正确答案：C</p>',
    difficulty: 3,
    topicPaths: [],
    metadata: {},
  };
}

describe('解析公式修复与渲染', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;

      if (testCase.id === 'ANALF-005') {
        const generated = await generateAnalysis(makeQuestion(), {
          gateway: {
            async chat() {
              return { content: JSON.stringify(input.ai ?? {}) };
            },
          },
        });
        const joined = generated.steps.map((step) => `${step.content} ${step.formula ?? ''}`).join('\n');
        for (const fragment of expected.generatedContains ?? []) expect(joined).toContain(fragment);
        for (const fragment of expected.generatedNotContains ?? []) expect(joined).not.toContain(fragment);
        expect(generated.analysisHtml).not.toContain('{{v}_{快}}={{v}_{慢}}');
        return;
      }

      if (testCase.id === 'ANALF-006') {
        let capturedPrompt = '';
        await generateAnalysis(makeQuestion(), {
          gateway: {
            async chat(messages) {
              const first = messages[0] as { content?: string };
              capturedPrompt = first?.content ?? '';
              return { content: JSON.stringify({ steps: [], finalAnswer: '' }) };
            },
          },
        });
        for (const fragment of expected.promptContains ?? []) expect(capturedPrompt).toContain(fragment);
        return;
      }

      const text = input.text ?? '';
      const repaired = repairAnalysisText(text);
      for (const fragment of expected.repairContains ?? []) expect(repaired).toContain(fragment);
      for (const fragment of expected.repairNotContains ?? []) expect(repaired).not.toContain(fragment);

      const preview = normalizeMathForPreview(text);
      for (const fragment of expected.previewContains ?? []) expect(preview).toContain(fragment);
      for (const fragment of expected.previewNotContains ?? []) expect(preview).not.toContain(fragment);

      // 公共预览函数与纯预览函数保持一致
      expect(normalizeLatexForDisplay(text)).toBe(preview);

      const rendered = renderAnalysisHtml(text);
      for (const fragment of expected.renderContains ?? []) expect(rendered).toContain(fragment);
      for (const fragment of expected.renderNotContains ?? []) expect(rendered).not.toContain(fragment);
    });
  }
});
