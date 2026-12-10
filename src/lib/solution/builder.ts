/**
 * 动态解题讲解 - 分镜构建器
 *
 * 将题目已有的文本解析（analysis）转换为分镜脚本。
 * 当前使用规则化拆分；后续可替换为 AI 网关生成的结构化脚本。
 */

import type { SolutionScene, SolutionScript } from './types';
import { repairAnalysisText } from './analysis-text';

/** 每幕最短停留时长（毫秒） */
const MIN_SCENE_DURATION = 2500;
/** 每幕最长停留时长（毫秒） */
const MAX_SCENE_DURATION = 12000;
/** 每个汉字朗读估算时长（毫秒） */
const MS_PER_CHAR = 180;

/**
 * 去除 HTML 标签并归一化空白
 */
function stripHtml(input: string): string {
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 按换行与编号把解析文本拆成步骤
 */
function splitSteps(text: string): string[] {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const steps: string[] = [];
  let buffer = '';

  for (const line of lines) {
    // 遇到步骤标记时开启新的一幕：
    // "第一步" / "1." / "（1）" / "1、" / "解："
    const isStepStart = /^(第[一二三四五六七八九十\d]+步|[（(]?\d+[）)、.]|解[：:]|因为|所以)/.test(line);
    if (isStepStart && buffer) {
      steps.push(buffer);
      buffer = line;
    } else {
      buffer = buffer ? `${buffer}\n${line}` : line;
    }
  }
  if (buffer) steps.push(buffer);

  // 没有任何步骤标记时，按句子拆分为最多 6 幕
  if (steps.length <= 1) {
    const sentences = text.split(/[。！？；]/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length > 1) {
      const chunkSize = Math.max(1, Math.ceil(sentences.length / 6));
      const chunks: string[] = [];
      for (let i = 0; i < sentences.length; i += chunkSize) {
        chunks.push(sentences.slice(i, i + chunkSize).join('。') + '。');
      }
      return chunks;
    }
  }

  return steps;
}

/**
 * 估算一幕的停留时长
 */
function estimateDuration(narration: string): number {
  const raw = narration.length * MS_PER_CHAR;
  return Math.min(MAX_SCENE_DURATION, Math.max(MIN_SCENE_DURATION, raw));
}

/**
 * 提取文本中的 LaTeX 公式（$...$ 或 $$...$$）
 */
function extractFormula(text: string): string | undefined {
  const match = text.match(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/);
  return match?.[1] ?? match?.[2];
}

/**
 * 从解析文本构建分镜脚本
 *
 * @param questionId 题目 ID
 * @param rawAnalysis 原始解析内容（HTML 或纯文本）
 */
export function buildScriptFromAnalysis(
  questionId: string,
  rawAnalysis: string | Record<string, unknown> | null | undefined
): SolutionScript | null {
  try {
    if (!rawAnalysis) return null;

    let text: string;
    if (typeof rawAnalysis === 'string') {
      text = stripHtml(repairAnalysisText(rawAnalysis));
    } else if ('text' in rawAnalysis && typeof rawAnalysis.text === 'string') {
      text = stripHtml(repairAnalysisText(rawAnalysis.text));
    } else {
      text = stripHtml(repairAnalysisText(JSON.stringify(rawAnalysis)));
    }

    if (!text) return null;

    const steps = splitSteps(text).slice(0, 12);
    const scenes: SolutionScene[] = steps.map((step, index) => {
      const formula = extractFormula(step);
      const cleanText = step.replace(/\$\$?[\s\S]*?\$\$?/g, '').trim();
      return {
        id: `scene-${index + 1}`,
        title: `第 ${index + 1} 步`,
        narration: cleanText || step,
        visual: {
          kind: 'text',
          content: cleanText || step,
          formula,
        },
        durationMs: estimateDuration(cleanText || step),
      };
    });

    return {
      questionId,
      title: '解题思路演示',
      scenes,
      source: 'rule',
    };
  } catch {
    // 解析失败时不阻塞原有静态解析展示
    return null;
  }
}
