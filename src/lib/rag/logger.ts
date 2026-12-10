/**
 * RAG 结构化日志
 *
 * 只记录可观测性字段，不记录题干正文、答案、向量或用户 ID。
 */

import { randomUUID } from 'crypto';

/** 日志级别 */
export type RagLogLevel = 'INFO' | 'WARN' | 'ERROR';

/** RAG 事件名常量 */
export const RAG_LOG_EVENT = {
  /** 检索开始 */
  SEARCH_START: 'rag.search.start',
  /** 检索完成 */
  SEARCH_COMPLETE: 'rag.search.complete',
  /** 检索降级/失败 */
  SEARCH_FALLBACK: 'rag.search.fallback',
  /** 索引完成 */
  INDEX_COMPLETE: 'rag.index.complete',
  /** 索引失败 */
  INDEX_FAILED: 'rag.index.failed',
  /** Embedding 调用失败 */
  EMBEDDING_FAILED: 'rag.embedding.failed',
  /** 索引任务入队 */
  INDEX_JOB_ENQUEUED: 'rag.index.job.enqueued',
  /** 索引任务领取 */
  INDEX_JOB_CLAIMED: 'rag.index.job.claimed',
  /** 索引任务完成 */
  INDEX_JOB_COMPLETED: 'rag.index.job.completed',
  /** 索引任务重试 */
  INDEX_JOB_RETRIED: 'rag.index.job.retried',
  /** 索引任务失败 */
  INDEX_JOB_FAILED: 'rag.index.job.failed',
  /** 索引任务超时回收 */
  INDEX_JOB_STALE_RECOVERED: 'rag.index.job.stale_recovered',
} as const;

/** 降级原因常量 */
export const RAG_FALLBACK_REASON = {
  /** RAG 被关闭 */
  DISABLED: 'rag_disabled',
  /** 查询为空 */
  EMPTY_QUERY: 'empty_query',
  /** Embedding HTTP 错误 */
  EMBEDDING_HTTP: 'embedding_http_error',
  /** Embedding 返回结构异常 */
  EMBEDDING_SCHEMA: 'embedding_schema_invalid',
  /** Embedding 网络异常 */
  EMBEDDING_NETWORK: 'embedding_network_error',
  /** Embedding 未返回可用向量 */
  EMBEDDING_UNAVAILABLE: 'embedding_unavailable',
  /** 仓储异常 */
  REPOSITORY: 'repository_error',
  /** 索引任务超时回收 */
  INDEX_JOB_STALE: 'index_job_stale',
  /** 索引任务失败后等待重试 */
  INDEX_JOB_RETRY: 'index_job_retry',
} as const;

/** 日志值最大长度 */
const MAX_LOG_VALUE_CHARS = 200;

/** 可注入日志输出，便于测试 */
export interface RagLogSink {
  /** INFO 输出 */
  info(line: string): void;
  /** WARN 输出 */
  warn(line: string): void;
  /** ERROR 输出 */
  error(line: string): void;
}

/** 默认控制台输出 */
export const consoleRagLogSink: RagLogSink = {
  info: (line) => console.info(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

/**
 * 生成请求关联 ID
 */
export function createRagRequestId(): string {
  return randomUUID();
}

/**
 * 将字段值转为安全单行文本
 */
function formatValue(value: unknown): string {
  if (value === undefined || value === null) return '-';
  if (typeof value === 'number' && !Number.isFinite(value)) return '-';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.replace(/[\r\n]+/g, ' ').slice(0, MAX_LOG_VALUE_CHARS);
}

/**
 * 格式化结构化日志行
 */
export function formatRagLog(
  level: RagLogLevel,
  event: string,
  fields: Record<string, unknown>,
  now: Date = new Date()
): string {
  const timestamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
    String(now.getMilliseconds()).padStart(3, '0'),
  ];
  const datePart = `${timestamp[0]}-${timestamp[1]}-${timestamp[2]} ${timestamp[3]}:${timestamp[4]}:${timestamp[5]}.${timestamp[6]}`;
  const fieldPart = Object.entries(fields)
    .map(([key, value]) => `${key}=${formatValue(value)}`)
    .join(' ');
  return `[${datePart}] ${level} ${event}${fieldPart ? ` ${fieldPart}` : ''}`;
}

/**
 * 输出结构化日志
 */
export function writeRagLog(
  level: RagLogLevel,
  event: string,
  fields: Record<string, unknown>,
  sink: RagLogSink = consoleRagLogSink,
  now: Date = new Date()
): void {
  const line = formatRagLog(level, event, fields, now);
  if (level === 'ERROR') sink.error(line);
  else if (level === 'WARN') sink.warn(line);
  else sink.info(line);
}
