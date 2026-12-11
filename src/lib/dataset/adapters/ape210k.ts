/**
 * Ape210K 数据集适配器
 *
 * 官方原始文件为 JSON 数组，字段为 id / original_text / ans / equation。
 * 社区转换版可能使用 question_chinese / result / chain，这里一并兼容。
 * 数据集本身许可未明确，本适配器只负责解析，不代表允许进入正式题库。
 */

import type { DatasetAdapter, NormalizedQuestion } from '../types';

/** 数据集 ID */
const DATASET_ID = 'APE210K';
/** 题目类型：数学应用题 */
const QUESTION_TYPE = 'CALCULATION';
/** 无难度字段时的默认难度 */
const DEFAULT_DIFFICULTY = 3;
/** 数据集来源页 */
const SOURCE_URL = 'https://github.com/Chenny0808/ape210k';
/** 数据许可口径：使用者已确认授权，与 src/lib/dataset/registry.ts 保持一致 */
const LICENSE_NOTE = 'USER_CONFIRMED';

/** 原始记录（官方字段 + 社区别名） */
interface RawApeRecord {
  id?: string | number;
  original_text?: string;
  question_chinese?: string;
  ans?: string | number;
  result?: string | number;
  equation?: string;
  chain?: string;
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
 * 读取原始 ID，兼容字符串与数字
 */
function readOriginalId(value: string | number | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/**
 * 读取题干，优先官方 original_text，其次社区转换版 question_chinese
 */
function readProblem(record: RawApeRecord): string {
  const official = typeof record.original_text === 'string' ? record.original_text.trim() : '';
  if (official) return official;
  return typeof record.question_chinese === 'string' ? record.question_chinese.trim() : '';
}

/**
 * 读取答案，优先官方 ans，其次社区转换版 result
 */
function readAnswer(record: RawApeRecord): string {
  if (typeof record.ans === 'string' || typeof record.ans === 'number') {
    return String(record.ans).trim();
  }
  if (typeof record.result === 'string' || typeof record.result === 'number') {
    return String(record.result).trim();
  }
  return '';
}

/**
 * 构造解析展示；equation 只展示不求值，避免百分号/带分数导致误算
 */
function buildAnalysis(record: RawApeRecord): string | undefined {
  const equation = typeof record.equation === 'string' ? record.equation.trim() : '';
  if (equation) return `<p>解题方程：${escapeHtml(equation)}</p>`;
  // 社区转换版 chain 是分步算式文本，按纯文本转义后展示
  const chain = typeof record.chain === 'string' ? record.chain.trim() : '';
  return chain ? `<p>${escapeHtml(chain)}</p>` : undefined;
}

/**
 * 解析单条 Ape210K 记录
 */
function parseApe210kRecord(raw: unknown): NormalizedQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as RawApeRecord;
  const originalId = readOriginalId(record.id);
  const problem = readProblem(record);
  const answer = readAnswer(record);
  if (!originalId || !problem || !answer) return null;

  const analysis = buildAnalysis(record);
  return {
    sourceKey: `${DATASET_ID}:${originalId}`,
    datasetId: DATASET_ID,
    originalId,
    type: QUESTION_TYPE,
    content: `<p>${escapeHtml(problem)}</p>`,
    answer: `<p>正确答案：${escapeHtml(answer)}</p>`,
    ...(analysis ? { analysis } : {}),
    difficulty: DEFAULT_DIFFICULTY,
    topicPaths: [],
    metadata: {
      datasetId: DATASET_ID,
      originalId,
      license: LICENSE_NOTE,
      sourceUrl: SOURCE_URL,
      verifiedBy: 'auto',
    },
  };
}

/** Ape210K 适配器 */
export const ape210kAdapter: DatasetAdapter = {
  id: DATASET_ID,
  parse: parseApe210kRecord,
};

export { parseApe210kRecord };
