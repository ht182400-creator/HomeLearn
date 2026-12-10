/**
 * CMATH 数据集适配器
 *
 * 官方记录字段为 grade / input / golden / reasoning_step / num_digits。
 * 社区转换版可能使用 question / problem / final_answer / reasoning_steps，这里一并兼容。
 * 数据集无唯一 ID，使用内容哈希生成稳定的 sourceKey。
 */

import { createHash } from 'crypto';
import type { DatasetAdapter, NormalizedQuestion } from '../types';

/** 数据集 ID */
const DATASET_ID = 'CMATH';
/** 题目类型：数学应用题 */
const QUESTION_TYPE = 'CALCULATION';
/** 无推理步数时的默认难度 */
const DEFAULT_DIFFICULTY = 3;
/** 归一化难度下限 */
const DIFFICULTY_MIN = 1;
/** 归一化难度上限 */
const DIFFICULTY_MAX = 5;
/** 内容哈希截取长度 */
const ID_HASH_LENGTH = 16;
/** 数据集来源页 */
const SOURCE_URL = 'https://github.com/XiaoMi/cmath';
/** 数据许可 */
const LICENSE_CC_BY = 'CC BY 4.0';

/** 原始记录（官方字段 + 社区别名） */
interface RawCmathRecord {
  id?: string | number;
  grade?: number | string;
  input?: string;
  question?: string;
  problem?: string;
  golden?: string | number;
  final_answer?: string | number;
  reasoning_step?: number | string;
  reasoning_steps?: number | string;
  num_digits?: number | string;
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
 * 读取有限整数，非法值返回 null
 */
function readInteger(value: number | string | undefined): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

/**
 * 读取题干，优先官方 input，其次兼容 question / problem
 */
function readProblem(record: RawCmathRecord): string {
  for (const value of [record.input, record.question, record.problem]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * 读取答案，优先官方 golden，其次社区别名 final_answer
 */
function readAnswer(record: RawCmathRecord): string {
  if (typeof record.golden === 'string' || typeof record.golden === 'number') {
    return String(record.golden).trim();
  }
  if (typeof record.final_answer === 'string' || typeof record.final_answer === 'number') {
    return String(record.final_answer).trim();
  }
  return '';
}

/**
 * 生成原始 ID；无官方 ID 时用内容哈希，保证重复导入可去重
 */
function buildOriginalId(record: RawCmathRecord, problem: string, answer: string): string {
  if (typeof record.id === 'string' && record.id.trim()) return record.id.trim();
  if (typeof record.id === 'number' && Number.isFinite(record.id)) return String(record.id);
  const grade = readInteger(record.grade) ?? '';
  return createHash('sha1')
    .update(`${grade}|${problem}|${answer}`)
    .digest('hex')
    .slice(0, ID_HASH_LENGTH);
}

/**
 * 把推理步数映射为 1~5 难度
 */
function normalizeDifficulty(record: RawCmathRecord): number {
  const steps = readInteger(record.reasoning_step ?? record.reasoning_steps);
  if (steps === null) return DEFAULT_DIFFICULTY;
  return Math.min(DIFFICULTY_MAX, Math.max(DIFFICULTY_MIN, steps));
}

/**
 * 解析单条 CMATH 记录
 */
function parseCmathRecord(raw: unknown): NormalizedQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as RawCmathRecord;
  const problem = readProblem(record);
  const answer = readAnswer(record);
  if (!problem || !answer) return null;

  const originalId = buildOriginalId(record, problem, answer);
  const grade = readInteger(record.grade);
  const reasoningStep = readInteger(record.reasoning_step ?? record.reasoning_steps);
  const numDigits = readInteger(record.num_digits);

  return {
    sourceKey: `${DATASET_ID}:${originalId}`,
    datasetId: DATASET_ID,
    originalId,
    type: QUESTION_TYPE,
    content: `<p>${escapeHtml(problem)}</p>`,
    answer: `<p>正确答案：${escapeHtml(answer)}</p>`,
    difficulty: normalizeDifficulty(record),
    topicPaths: [],
    metadata: {
      datasetId: DATASET_ID,
      originalId,
      license: LICENSE_CC_BY,
      sourceUrl: SOURCE_URL,
      verifiedBy: 'auto',
      ...(grade !== null ? { grade } : {}),
      ...(reasoningStep !== null ? { reasoningStep } : {}),
      ...(numDigits !== null ? { numDigits } : {}),
    },
  };
}

/** CMATH 适配器 */
export const cmathAdapter: DatasetAdapter = {
  id: DATASET_ID,
  parse: parseCmathRecord,
};

export { parseCmathRecord };
