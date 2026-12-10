/**
 * 数据集文件解析工具
 *
 * 官方数据存在“扩展名是 .json，但内容是逐行 JSON”的情况（如 Ape210K），
 * 因此不能只按扩展名判断格式：先尝试整体 JSON，再回退到逐行 JSON。
 */

import { extname } from 'path';

/** JSONL 扩展名 */
const JSONL_EXTENSION = '.jsonl';
/** 对象包装形式数据的数组字段名 */
const DATA_FIELD = 'data';
/** 文件格式不正确时的友好提示 */
const INVALID_FORMAT_MESSAGE = '数据集文件必须是 JSON 数组、包含 data 数组的对象，或逐行 JSON';

/**
 * 解析逐行 JSON 文本
 *
 * @param content 已去除首尾空白的数据集文本
 * @returns 逐行解析后的记录数组
 */
function parseJsonLines(content: string): unknown[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown);
}

/**
 * 读取对象包装形式的数据数组
 *
 * @param parsed 整体 JSON 解析结果
 * @returns data 数组；不是合法包装时返回 null
 */
function readWrappedData(parsed: unknown): unknown[] | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const data = (parsed as Record<string, unknown>)[DATA_FIELD];
  return Array.isArray(data) ? data : null;
}

/**
 * 按扩展名与内容解析数据集记录
 *
 * @param filePath 数据集文件路径，仅用于识别 .jsonl 扩展名
 * @param content 数据集文件全文
 * @returns 原始记录数组
 */
export function parseDatasetFile(filePath: string, content: string): unknown[] {
  const trimmed = content.trim();
  if (!trimmed) return [];
  if (extname(filePath).toLowerCase() === JSONL_EXTENSION) return parseJsonLines(trimmed);

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return parsed;
    const wrapped = readWrappedData(parsed);
    if (wrapped) return wrapped;
  } catch {
    // 官方 Ape210K 文件使用 .json 扩展名但内容为逐行 JSON，按 NDJSON 兜底解析
    try {
      const lines = parseJsonLines(trimmed);
      if (lines.length > 0) return lines;
    } catch {
      throw new Error(INVALID_FORMAT_MESSAGE);
    }
  }

  throw new Error(INVALID_FORMAT_MESSAGE);
}
