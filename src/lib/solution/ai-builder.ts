/**
 * AI 分镜构建器
 *
 * 通过 AI 网关生成结构化分镜脚本，失败时回退到规则化构建器。
 * 保证 AnimatedSolution 组件契约不变。
 */

import { aiGateway } from '@/lib/ai/gateway';
import { buildScriptFromAnalysis } from './builder';
import type { AnalysisStep } from './analysis-generator';
import type { SolutionScript } from './types';

/** 分镜生成最大幕数 */
const MAX_SCENES = 8;
/** 每幕最长旁白字符数 */
const MAX_NARRATION_LENGTH = 200;

/** 分镜生成提示词 */
const SCENE_GENERATION_PROMPT = `你是一位擅长 3Blue1Brown 风格讲解的数学老师。请把下面的解题解析改写成"分镜脚本"。

要求：
1. 拆成 3~8 幕，每幕只呈现"此刻学生该看到的内容"，结论不能提前出现。
2. 顺序必须是：读题与已知条件 → 关键思路/辅助线 → 逐步推导 → 得出结论。
3. 每幕 narration 是口语化中文旁白，不超过 200 字。
4. visual.kind 只能是 "text"（文字+可选公式）或 "formula"（公式为主）。
5. 只返回 JSON，不要额外说明。

返回格式：
{
  "title": "讲解标题",
  "scenes": [
    { "title": "第1步标题", "narration": "旁白", "visual": { "kind": "text", "content": "画面文字", "formula": "可选LaTeX" } }
  ]
}

原解析：
{analysis}`;

/**
 * 从 AI 回复中提取 JSON
 */
function extractJson(content: string): Record<string, unknown> | null {
  try {
    const match = content.match(/```(?:json)?\s*([\s\S]*?)```/) || content.match(/(\{[\s\S]*\})/);
    return JSON.parse(match ? match[1] : content) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * 解码阶段3解析 HTML 中的实体
 */
function decodeHtml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * 从阶段3生成的解析 HTML 中提取结构化步骤
 *
 * 生成的 HTML 形如 <ol><li><strong>第1步</strong><p>内容</p><p>公式：...</p></li></ol>。
 */
function parseStructuredSteps(analysis: string | Record<string, unknown> | null | undefined): AnalysisStep[] {
  if (typeof analysis !== 'string' || !analysis.includes('<li')) return [];
  const steps: AnalysisStep[] = [];
  const items = analysis.match(/<li>[\s\S]*?<\/li>/g) ?? [];

  for (const item of items) {
    const title = decodeHtml(item.match(/<strong>([\s\S]*?)<\/strong>/)?.[1] ?? '').trim();
    const paragraphs = Array.from(item.matchAll(/<p>([\s\S]*?)<\/p>/g))
      .map((match) => decodeHtml(match[1].replace(/<[^>]*>/g, '')).trim())
      .filter(Boolean);
    const formula = paragraphs.find((text) => text.startsWith('公式：'))?.slice(3);
    const content = paragraphs.find((text) => !text.startsWith('公式：')) ?? '';
    if (!content) continue;
    steps.push({
      title: title || `第 ${steps.length + 1} 步`,
      content,
      ...(formula ? { formula } : {}),
    });
  }

  return steps.slice(0, MAX_SCENES);
}

/**
 * 将阶段3结构化步骤直接映射为分镜脚本
 */
function scriptFromSteps(questionId: string, steps: AnalysisStep[]): SolutionScript | null {
  const validSteps = steps.filter((step) => step && typeof step.content === 'string' && step.content.trim());
  if (validSteps.length === 0) return null;

  return {
    questionId,
    title: '分步解析讲解',
    scenes: validSteps.slice(0, MAX_SCENES).map((step, index) => ({
      id: `analysis-scene-${index + 1}`,
      title: typeof step.title === 'string' && step.title.trim() ? step.title.trim() : `第 ${index + 1} 步`,
      narration: step.content.trim().slice(0, MAX_NARRATION_LENGTH),
      visual: {
        kind: 'text' as const,
        content: step.content.trim().slice(0, MAX_NARRATION_LENGTH),
        ...(step.formula ? { formula: step.formula } : {}),
      },
    })),
    source: 'ai',
  };
}

/**
 * 校验并归一化 AI 生成的脚本
 */
function normalizeScript(
  raw: Record<string, unknown>,
  questionId: string
): SolutionScript | null {
  if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) return null;

  const scenes = raw.scenes.slice(0, MAX_SCENES).flatMap((item: unknown, index: number) => {
    if (!item || typeof item !== 'object') return [];
    const scene = item as Record<string, unknown>;
    const visual = scene.visual as Record<string, unknown> | undefined;
    const narration = typeof scene.narration === 'string'
      ? scene.narration.slice(0, MAX_NARRATION_LENGTH)
      : '';
    if (!narration) return [];

    const kind = visual?.kind === 'formula' ? 'formula' : 'text';
    return [{
      id: `ai-scene-${index + 1}`,
      title: typeof scene.title === 'string' ? scene.title : `第 ${index + 1} 步`,
      narration,
      visual: kind === 'formula'
        ? { kind: 'formula' as const, latex: String(visual?.latex ?? ''), caption: String(visual?.caption ?? '') }
        : {
            kind: 'text' as const,
            content: String(visual?.content ?? narration),
            formula: typeof visual?.formula === 'string' ? visual.formula : undefined,
          },
    }];
  });

  if (scenes.length === 0) return null;

  return {
    questionId,
    title: typeof raw.title === 'string' ? raw.title : '解题思路演示',
    scenes,
    source: 'ai',
  };
}

/**
 * 构建分镜脚本：阶段3结构化步骤优先，其次 AI 生成，失败回退规则构建
 *
 * @param questionId 题目 ID
 * @param analysis 原始解析内容
 * @param userId 用户 ID（用于缓存隔离）
 * @param steps 阶段3生成的结构化步骤（可选）
 * @param ragContext RAG 检索上下文（可选，仅 AI 生成分镜时使用）
 */
export async function buildScriptWithAI(
  questionId: string,
  analysis: string | Record<string, unknown> | null | undefined,
  userId?: string,
  steps?: AnalysisStep[],
  ragContext?: string
): Promise<SolutionScript | null> {
  const fallback = buildScriptFromAnalysis(questionId, analysis);

  // 阶段3结构化步骤优先：直接映射，避免再次调用模型造成偏差与额外开销
  const structuredSteps = steps?.length ? steps : parseStructuredSteps(analysis);
  if (structuredSteps.length > 0) {
    return scriptFromSteps(questionId, structuredSteps) ?? fallback;
  }

  if (!analysis) return fallback;

  try {
    const analysisText = typeof analysis === 'string'
      ? analysis
      : JSON.stringify(analysis);
    const safeRagContext = typeof ragContext === 'string' && ragContext.trim()
      ? `\n【校本题库参考，仅作辅助】\n${ragContext.slice(0, 2000)}`
      : '';
    const prompt = SCENE_GENERATION_PROMPT
      .replace('{analysis}', `${analysisText.slice(0, 4000)}${safeRagContext}`);

    const result = await aiGateway.chat([{ role: 'user', content: prompt }], { userId });
    const parsed = extractJson(result.content);
    if (!parsed) return fallback;

    return normalizeScript(parsed, questionId) ?? fallback;
  } catch {
    // AI 不可用时回退规则分镜，不影响学生查看讲解
    return fallback;
  }
}
