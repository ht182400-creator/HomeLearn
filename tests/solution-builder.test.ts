/**
 * 分镜构建器单元测试
 * 案例库：tests/cases/solution-builder.json（ID 一一对应）
 */
import { describe, it, expect } from 'vitest';
import { buildScriptFromAnalysis } from '@/lib/solution/builder';

interface TestCase {
  id: string;
  description: string;
  input: { analysis: unknown };
  expected: {
    null?: boolean;
    sceneCount?: number;
    sceneCountMax?: number;
    source?: string;
    noHtml?: boolean;
    hasFormula?: boolean;
  };
}

const cases: TestCase[] = [
  { id: 'BUILDER-001', description: '空解析应返回 null 而非抛异常', input: { analysis: null }, expected: { null: true } },
  { id: 'BUILDER-002', description: '带步骤标记的解析应拆成多幕', input: { analysis: '第一步：读题\n第二步：列式\n第三步：得出答案' }, expected: { sceneCount: 3, source: 'rule' } },
  { id: 'BUILDER-003', description: 'HTML 标签应被剥离，不出现在分镜文本中', input: { analysis: '<p>第一步：<b>已知</b> AB=AC</p>' }, expected: { noHtml: true, sceneCount: 1 } },
  { id: 'BUILDER-004', description: '超长解析应限制最多 12 幕', input: { analysis: Array.from({ length: 15 }, (_, i) => `步骤${i + 1}`).join('\n') }, expected: { sceneCountMax: 12 } },
  { id: 'BUILDER-005', description: 'LaTeX 公式应被提取到 visual.formula', input: { analysis: '第一步：代入公式 $x = \\frac{1}{2}at^2$' }, expected: { hasFormula: true } },
  { id: 'BUILDER-006', description: '对象格式的 analysis 应提取 text 字段', input: { analysis: { text: '第一步：计算\n第二步：验证' } }, expected: { sceneCount: 2 } },
];

describe('分镜构建器', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, () => {
      const result = buildScriptFromAnalysis('q-1', testCase.input.analysis as string);

      if (testCase.expected.null) {
        expect(result).toBeNull();
        return;
      }

      expect(result).not.toBeNull();
      expect(result?.source).toBe(testCase.expected.source ?? 'rule');

      if (testCase.expected.sceneCount !== undefined) {
        expect(result?.scenes).toHaveLength(testCase.expected.sceneCount);
      }
      if (testCase.expected.sceneCountMax !== undefined) {
        expect(result!.scenes.length).toBeLessThanOrEqual(testCase.expected.sceneCountMax);
      }
      if (testCase.expected.noHtml) {
        for (const scene of result!.scenes) {
          if (scene.visual.kind === 'text') {
            expect(scene.visual.content).not.toMatch(/<[^>]+>/);
          }
        }
      }
      if (testCase.expected.hasFormula) {
        const hasFormula = result!.scenes.some(
          (s) => s.visual.kind === 'text' && !!s.visual.formula
        );
        expect(hasFormula).toBe(true);
      }
    });
  }
});
