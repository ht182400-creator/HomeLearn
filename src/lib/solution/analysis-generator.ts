/**
 * AI 解析生成与确定性校验
 *
 * 输入 NormalizedQuestion，输出结构化分步解析、最终答案、置信度与复核标记。
 * 客观题做确定性校验；主观题只做格式检查并强制人工复核。
 * AI 失败或输出非法时回退规则解析，不阻断后续流程。
 */

import { aiGateway } from '@/lib/ai/gateway';
import type { NormalizedQuestion } from '@/lib/dataset/types';
import { repairAnalysisText } from './analysis-text';

/** 单步解析 */
export interface AnalysisStep {
  /** 步骤标题 */
  title: string;
  /** 步骤正文 */
  content: string;
  /** 可选 LaTeX 公式 */
  formula?: string;
}

/** 校验状态 */
export type AnalysisVerificationStatus = 'auto' | 'mismatch' | 'format-only' | 'unknown';

/** 解析可信度写入值 */
export type AnalysisVerifiedBy = 'none' | 'auto' | 'teacher';

/** 解析生成结果 */
export interface GeneratedAnalysis {
  /** 题目 ID（使用 sourceKey，避免依赖数据库 ID） */
  questionId: string;
  /** 数据集 sourceKey */
  sourceKey: string;
  /** 分步解析 */
  steps: AnalysisStep[];
  /** 最终答案（纯文本） */
  finalAnswer: string;
  /** 置信度 0~1 */
  confidence: number;
  /** 是否需要人工复核 */
  needsReview: boolean;
  /** 确定性校验状态 */
  verification: AnalysisVerificationStatus;
  /** 步骤格式是否合法 */
  formatValid: boolean;
  /** 可信度写入值，teacher 只在人工复核阶段设置 */
  verifiedBy: AnalysisVerifiedBy;
  /** 生成来源 */
  source: 'ai' | 'rule';
  /** 可写入 Question.analysis 的 HTML */
  analysisHtml: string;
  /** 生成时间 ISO 字符串 */
  generatedAt: string;
  /** 回退原因（仅规则来源） */
  failureReason?: string;
}

/** 可注入的网关接口，便于测试 */
interface AnalysisChatGateway {
  /** 聊天补全 */
  chat(
    messages: unknown[],
    options?: { userId?: string }
  ): Promise<{ content: string }>;
}

/** 生成选项 */
export interface AnalysisGeneratorOptions {
  /** 自定义网关，默认使用全局 aiGateway */
  gateway?: AnalysisChatGateway;
  /** 用户 ID，用于网关缓存隔离 */
  userId?: string;
  /** 最大步骤数 */
  maxSteps?: number;
  /** RAG 检索到的校内题库上下文；为空时保持原提示词 */
  ragContext?: string;
}

/** 校验结果 */
interface VerificationResult {
  /** 校验状态 */
  status: AnalysisVerificationStatus;
  /** 校验说明 */
  detail: string;
}

/** 默认最大步骤数 */
const DEFAULT_MAX_STEPS = 8;
/** 步骤数硬上限 */
const HARD_MAX_STEPS = 12;
/** 合法解析最少步骤数 */
const MIN_VALID_STEPS = 2;
/** 提示词最大字符数 */
const MAX_PROMPT_TEXT_LENGTH = 4000;
/** 规则回退题干最大字符数 */
const MAX_FALLBACK_TEXT_LENGTH = 300;
/** 回退原因最大字符数 */
const MAX_REASON_LENGTH = 200;
/** AI 未声明置信度时的默认值 */
const DEFAULT_CONFIDENCE = 0.7;
/** 自动通过的最低置信度 */
const AUTO_VERIFY_CONFIDENCE = 0.75;
/** 答案不一致时的置信度上限 */
const MISMATCH_CONFIDENCE = 0.3;
/** 无法校验时的置信度上限 */
const UNKNOWN_CONFIDENCE = 0.6;
/** 规则回退置信度 */
const FALLBACK_CONFIDENCE = 0.25;
/** 数值比较容差 */
const NUMERIC_TOLERANCE = 1e-6;
/** 只做格式检查的题型 */
const FORMAT_ONLY_TYPES = new Set([
  'PROOF',
  'COMPOSITION',
  'FREE_RESPONSE',
  'COMPREHENSIVE',
  'SHORT_ANSWER',
  'WRITING',
]);

/** 解析生成提示词 */
const ANALYSIS_PROMPT = `你是一位严谨的中文数学老师。请为题目生成分步解析。

要求：
1. steps 为 2~8 步，每步 title 简短，content 只写此刻该学生看到的内容。
2. finalAnswer 只写最终答案，不要重复题干。
3. confidence 为 0~1 的数字，表示你对解析正确性的把握。
4. needsReview 为布尔值；没有把握或题型需要人工判断时为 true。
5. 公式必须用 $...$ 行内或 $$...$$ 独立包裹，不得输出 {{v}_{快}} 这类模板符号，也不得让 \\begin{cases} 脱离 $ 包裹。
6. 推导必须自洽：题干中的倍数关系必须在第一式写对；相向而行的相对速度等于两车速度之和；每个等式两边的系数必须一致；最终答案必须与推导一致。
7. 只返回 JSON，不要额外说明。

题目类型：{type}
题干：{question}
标准答案：{answer}
{ragContext}

返回格式：
{
  "steps": [{ "title": "第1步", "content": "解析内容", "formula": "可选LaTeX" }],
  "finalAnswer": "最终答案",
  "confidence": 0.9,
  "needsReview": false
}`;

/**
 * 去除 HTML 标签并压缩空白
 */
function toPlainText(input: string): string {
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|ol|ul)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * HTML 转义
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 将置信度限制在 0~1
 */
function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CONFIDENCE;
  return Math.min(1, Math.max(0, value));
}

/**
 * 从 AI 回复中提取 JSON 对象
 */
function extractJson(content: string): Record<string, unknown> | null {
  try {
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    const loose = content.match(/(\{[\s\S]*\})/);
    const candidate = fenced?.[1] ?? loose?.[1] ?? content;
    const parsed = JSON.parse(candidate) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * 归一化 AI 返回的步骤
 */
function normalizeSteps(raw: unknown, maxSteps: number): AnalysisStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, index): AnalysisStep[] => {
    if (!item || typeof item !== 'object') return [];
    const step = item as Record<string, unknown>;
    const content = typeof step.content === 'string' ? step.content.trim() : '';
    if (!content) return [];
    const title = typeof step.title === 'string' && step.title.trim()
      ? step.title.trim()
      : `第 ${index + 1} 步`;
    const formula = typeof step.formula === 'string' && step.formula.trim()
      ? step.formula.trim()
      : undefined;
    return [{ title, content, formula }];
  }).slice(0, maxSteps);
}

/**
 * 提取选择题答案字母
 */
function extractChoice(value: string): string | null {
  const plain = toPlainText(value).toUpperCase();
  return plain.match(/\b([A-E])\b/)?.[1] ?? null;
}

/**
 * 提取数值，支持整数、小数、分数和百分号
 */
function parseNumeric(value: string): number | null {
  const plain = toPlainText(value).replace(/\\(?:left|right)?/g, '');
  const match = plain.match(/-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?\s*%?/);
  if (!match) return null;
  const token = match[0].replace(/\s/g, '');
  if (token.endsWith('%')) {
    const percent = Number(token.slice(0, -1));
    return Number.isFinite(percent) ? percent / 100 : null;
  }
  if (token.includes('/')) {
    const [numerator, denominator] = token.split('/').map(Number);
    if (!denominator) return null;
    return numerator / denominator;
  }
  const numeric = Number(token);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * 归一化判断题答案
 */
function normalizeBoolean(value: string): boolean | null {
  const plain = toPlainText(value).toLowerCase();
  if (/(?:^|[：:，,\s])(true|正确|对|是)$/.test(plain)) return true;
  if (/(?:^|[：:，,\s])(false|错误|错|否)$/.test(plain)) return false;
  return null;
}

/**
 * 确定性校验最终答案
 */
function verifyAnswer(
  type: string,
  expectedAnswer: string,
  generatedAnswer: string
): VerificationResult {
  if (type === 'SINGLE_CHOICE') {
    const expected = extractChoice(expectedAnswer);
    const generated = extractChoice(generatedAnswer);
    if (!expected || !generated) return { status: 'unknown', detail: '无法提取选项字母' };
    return { status: expected === generated ? 'auto' : 'mismatch', detail: `expected=${expected} generated=${generated}` };
  }

  if (type === 'TRUE_FALSE') {
    const expected = normalizeBoolean(expectedAnswer);
    const generated = normalizeBoolean(generatedAnswer);
    if (expected === null || generated === null) return { status: 'unknown', detail: '无法提取判断题答案' };
    return { status: expected === generated ? 'auto' : 'mismatch', detail: `expected=${expected} generated=${generated}` };
  }

  if (type === 'CALCULATION') {
    const expected = parseNumeric(expectedAnswer);
    const generated = parseNumeric(generatedAnswer);
    if (expected === null || generated === null) return { status: 'unknown', detail: '无法提取数值答案' };
    const matched = Math.abs(expected - generated) <= NUMERIC_TOLERANCE;
    return { status: matched ? 'auto' : 'mismatch', detail: `expected=${expected} generated=${generated}` };
  }

  if (FORMAT_ONLY_TYPES.has(type)) {
    return { status: 'format-only', detail: '主观题仅做格式检查，必须人工复核' };
  }

  return { status: 'unknown', detail: `题型 ${type} 暂无确定性校验规则` };
}

/**
 * 渲染可写入 Question.analysis 的 HTML
 */
function renderAnalysisHtml(steps: AnalysisStep[], finalAnswer: string): string {
  const items = steps.map((step) => {
    const safeContent = escapeHtml(repairAnalysisText(step.content));
    const formula = step.formula
      ? `<p>公式：${escapeHtml(repairAnalysisText(step.formula))}</p>`
      : '';
    return `<li><strong>${escapeHtml(step.title)}</strong><p>${safeContent}</p>${formula}</li>`;
  }).join('');
  return `<ol>${items}</ol><p><strong>最终答案：</strong>${escapeHtml(repairAnalysisText(finalAnswer))}</p>`;
}

/**
 * 构造规则回退解析
 */
function buildFallbackAnalysis(
  question: NormalizedQuestion,
  reason: string
): GeneratedAnalysis {
  const questionText = toPlainText(question.content).slice(0, MAX_FALLBACK_TEXT_LENGTH);
  const answerText = toPlainText(question.answer).slice(0, MAX_FALLBACK_TEXT_LENGTH);
  const steps: AnalysisStep[] = [
    { title: '已知条件', content: questionText || '题干信息不足，请人工查看原题。' },
    { title: '标准答案', content: `标准答案为：${answerText || '未识别'}。` },
    { title: '复核提示', content: '本解析由规则生成，需人工复核后再发布。' },
  ];
  const analysisHtml = renderAnalysisHtml(steps, answerText);
  return {
    questionId: question.sourceKey,
    sourceKey: question.sourceKey,
    steps,
    finalAnswer: answerText,
    confidence: FALLBACK_CONFIDENCE,
    needsReview: true,
    verification: 'unknown',
    formatValid: true,
    verifiedBy: 'none',
    source: 'rule',
    analysisHtml,
    generatedAt: new Date().toISOString(),
    failureReason: reason.slice(0, MAX_REASON_LENGTH),
  };
}

/**
 * 构造提示词
 */
function buildPrompt(question: NormalizedQuestion, ragContext?: string): string {
  const questionText = toPlainText(question.content).slice(0, MAX_PROMPT_TEXT_LENGTH);
  const answerText = toPlainText(question.answer).slice(0, MAX_PROMPT_TEXT_LENGTH);
  const safeContext = typeof ragContext === 'string' && ragContext.trim()
    ? `\n【校本题库参考，仅作辅助；与题面冲突时以题面为准】\n${ragContext.slice(0, MAX_PROMPT_TEXT_LENGTH)}`
    : '';
  return ANALYSIS_PROMPT
    .replace('{type}', question.type)
    .replace('{question}', questionText)
    .replace('{answer}', answerText)
    .replace('{ragContext}', safeContext);
}

/**
 * 为归一化题目生成结构化解析
 *
 * @param question 归一化题目
 * @param options 生成选项，可注入网关与用户 ID
 */
export async function generateAnalysis(
  question: NormalizedQuestion,
  options: AnalysisGeneratorOptions = {}
): Promise<GeneratedAnalysis> {
  try {
    const gateway = options.gateway ?? aiGateway;
    const maxSteps = Math.min(
      HARD_MAX_STEPS,
      Math.max(MIN_VALID_STEPS, options.maxSteps ?? DEFAULT_MAX_STEPS)
    );
    const result = await gateway.chat(
      [{ role: 'user', content: buildPrompt(question, options.ragContext) }],
      { userId: options.userId }
    );
    const raw = extractJson(result.content ?? '');
    if (!raw) return buildFallbackAnalysis(question, 'AI 返回内容不是合法 JSON');

    const steps = normalizeSteps(raw.steps, maxSteps).map((step) => ({
      ...step,
      content: repairAnalysisText(step.content),
      ...(step.formula ? { formula: repairAnalysisText(step.formula) } : {}),
    }));
    const finalAnswer = typeof raw.finalAnswer === 'string' ? raw.finalAnswer.trim() : '';
    if (steps.length === 0 || !finalAnswer) {
      return buildFallbackAnalysis(question, 'AI 返回缺少 steps 或 finalAnswer');
    }

    const verification = verifyAnswer(
      question.type,
      toPlainText(question.answer),
      finalAnswer
    );
    const declaredConfidence = typeof raw.confidence === 'number'
      ? raw.confidence
      : DEFAULT_CONFIDENCE;
    let confidence = clampConfidence(declaredConfidence);
    if (verification.status === 'mismatch') confidence = Math.min(confidence, MISMATCH_CONFIDENCE);
    if (verification.status === 'unknown') confidence = Math.min(confidence, UNKNOWN_CONFIDENCE);

    const formatValid = steps.length >= MIN_VALID_STEPS && steps.length <= maxSteps;
    const aiNeedsReview = typeof raw.needsReview === 'boolean' ? raw.needsReview : false;
    const needsReview = aiNeedsReview
      || verification.status !== 'auto'
      || !formatValid
      || confidence < AUTO_VERIFY_CONFIDENCE;
    const verifiedBy: AnalysisVerifiedBy = !needsReview && verification.status === 'auto'
      ? 'auto'
      : 'none';
    const analysisHtml = renderAnalysisHtml(steps, finalAnswer);

    return {
      questionId: question.sourceKey,
      sourceKey: question.sourceKey,
      steps,
      finalAnswer,
      confidence,
      needsReview,
      verification: verification.status,
      formatValid,
      verifiedBy,
      source: 'ai',
      analysisHtml,
      generatedAt: new Date().toISOString(),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return buildFallbackAnalysis(question, reason);
  }
}
