/**
 * 结构化分镜接入测试
 * 案例库：tests/cases/ai-builder.json（ID 与测试代码一一对应）
 * 验证阶段3解析步骤优先映射，且无步骤时保持原网关生成链路
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import rawCases from './cases/ai-builder.json';
import type { AnalysisStep } from '@/lib/solution/analysis-generator';

const mocks = vi.hoisted(() => ({ chat: vi.fn() }));

vi.mock('@/lib/ai/gateway', () => ({
  aiGateway: { chat: mocks.chat },
}));

import { buildScriptWithAI } from '@/lib/solution/ai-builder';

interface TestCase {
  id: string;
  description: string;
  input: {
    analysis: string;
    steps?: AnalysisStep[];
    aiResponse?: string;
  };
  expected: {
    sceneCount: number;
    source: string;
    title?: string;
    firstTitle?: string;
    gatewayCalled: boolean;
    hasFormula?: boolean;
  };
}

const cases = rawCases as TestCase[];

describe('结构化分镜接入', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      mocks.chat.mockResolvedValue({ content: testCase.input.aiResponse ?? '' });

      const script = await buildScriptWithAI(
        'q-1',
        testCase.input.analysis,
        'child-1',
        testCase.input.steps
      );

      expect(script).not.toBeNull();
      expect(script!.scenes).toHaveLength(testCase.expected.sceneCount);
      expect(script!.source).toBe(testCase.expected.source);
      if (testCase.expected.title) {
        expect(script!.title).toBe(testCase.expected.title);
      }
      if (testCase.expected.firstTitle) {
        expect(script!.scenes[0].title).toBe(testCase.expected.firstTitle);
      }
      if (testCase.expected.hasFormula) {
        const hasFormula = script!.scenes.some(
          (scene) => scene.visual.kind === 'text' && Boolean(scene.visual.formula)
        );
        expect(hasFormula).toBe(true);
      }
      expect(mocks.chat.mock.calls.length > 0).toBe(testCase.expected.gatewayCalled);
    });
  }
});
