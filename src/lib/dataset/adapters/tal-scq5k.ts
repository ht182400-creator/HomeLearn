/**
 * TAL-SCQ5K-CN 数据集适配器
 *
 * 将原始竞赛选择题归一化为 HomeLearn 的 NormalizedQuestion。
 * 仅做结构映射与 HTML 转义，不修改原始答案。
 */

import type { DatasetAdapter, NormalizedQuestion } from '../types';

/** TAL 数据集 ID */
const DATASET_ID = 'TAL_SCQ5K_CN';
/** 题目类型固定为单选 */
const QUESTION_TYPE = 'SINGLE_CHOICE';
/** TAL 原始难度下限 */
const RAW_DIFFICULTY_MIN = 0;
/** TAL 原始难度上限 */
const RAW_DIFFICULTY_MAX = 4;
/** 归一化难度下限 */
const NORMALIZED_DIFFICULTY_MIN = 1;
/** 归一化难度上限 */
const NORMALIZED_DIFFICULTY_MAX = 5;
/** 默认难度 */
const DEFAULT_DIFFICULTY = 3;

/** 原始选项 */
interface RawOption {
  aoVal?: string;
  content?: string;
}

/** 原始记录 */
interface RawTalRecord {
  qid?: string;
  queId?: string;
  problem?: string;
  answer_option_list?: unknown;
  answer_analysis?: unknown;
  answer_value?: string;
  difficulty?: string | number;
  knowledge_point_routes?: unknown;
}

/**
 * 转义 HTML 特殊字符，避免外部文本直接注入页面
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
 * 将 0~4 难度映射到 1~5
 */
function normalizeDifficulty(value: unknown): number {
  const raw = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(raw)) return DEFAULT_DIFFICULTY;
  const clamped = Math.min(RAW_DIFFICULTY_MAX, Math.max(RAW_DIFFICULTY_MIN, raw));
  const mapped = clamped + NORMALIZED_DIFFICULTY_MIN;
  return Math.min(NORMALIZED_DIFFICULTY_MAX, Math.max(NORMALIZED_DIFFICULTY_MIN, mapped));
}

/**
 * 展开嵌套选项数组
 */
function flattenOptions(value: unknown): RawOption[] {
  if (!Array.isArray(value)) return [];
  return value.flat().filter((item): item is RawOption => Boolean(item) && typeof item === 'object');
}

/**
 * 格式化题干与选项
 */
function buildContent(problem: string, options: RawOption[]): string {
  const problemHtml = `<p>${escapeHtml(problem)}</p>`;
  const optionHtml = options
    .map((option) => {
      const label = escapeHtml(String(option.aoVal ?? ''));
      const content = escapeHtml(String(option.content ?? ''));
      return `<li>${label}. ${content}</li>`;
    })
    .join('');
  return optionHtml ? `${problemHtml}<ul>${optionHtml}</ul>` : problemHtml;
}

/**
 * 格式化分步解析
 */
function buildAnalysis(value: unknown): string | undefined {
  const parts = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : typeof value === 'string' && value.trim().length > 0
      ? [value]
      : [];
  if (parts.length === 0) return undefined;
  return parts.map((part) => `<p>${escapeHtml(part)}</p>`).join('');
}

/**
 * 解析单条 TAL-SCQ5K 记录
 */
function parseTalScq5kRecord(raw: unknown): NormalizedQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as RawTalRecord;
  const originalId = record.queId || record.qid;
  const problem = typeof record.problem === 'string' ? record.problem.trim() : '';
  const answer = typeof record.answer_value === 'string' ? record.answer_value.trim() : '';
  if (!originalId || !problem || !answer) return null;

  const options = flattenOptions(record.answer_option_list);
  const topicPaths = Array.isArray(record.knowledge_point_routes)
    ? record.knowledge_point_routes.filter((item): item is string => typeof item === 'string')
    : [];
  const analysis = buildAnalysis(record.answer_analysis);

  return {
    sourceKey: `${DATASET_ID}:${originalId}`,
    datasetId: DATASET_ID,
    originalId,
    type: QUESTION_TYPE,
    content: buildContent(problem, options),
    answer: `<p>正确答案：${escapeHtml(answer)}</p>`,
    ...(analysis ? { analysis } : {}),
    difficulty: normalizeDifficulty(record.difficulty),
    topicPaths,
    metadata: {
      datasetId: DATASET_ID,
      originalId,
      license: 'MIT',
      sourceUrl: 'https://github.com/math-eval/TAL-SCQ5K',
      verifiedBy: 'auto',
      topicPaths,
    },
  };
}

/** TAL-SCQ5K-CN 适配器 */
export const talScq5kCnAdapter: DatasetAdapter = {
  id: DATASET_ID,
  parse: parseTalScq5kRecord,
};

export { parseTalScq5kRecord };
