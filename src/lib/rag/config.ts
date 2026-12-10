/**
 * RAG 配置常量
 *
 * 所有默认参数集中在此，禁止在业务逻辑中直接写魔法数字。
 */

/** 默认 Ollama embedding 模型（nomic-embed-text 官方标签） */
export const DEFAULT_EMBEDDING_MODEL = 'nomic-embed-text';
/** 默认向量提供方 */
export const DEFAULT_EMBEDDING_PROVIDER = 'ollama';
/** Ollama embedding API 路径 */
export const OLLAMA_EMBED_API_PATH = '/api/embed';
/** 默认召回条数 */
export const DEFAULT_RAG_TOP_K = 5;
/** 扫描候选题目上限 */
export const MAX_RAG_CANDIDATES = 100;
/** 默认最低相似分 */
export const DEFAULT_RAG_MIN_SCORE = 0.15;
/** 注入 prompt 的上下文最大字符数 */
export const MAX_RAG_CONTEXT_CHARS = 4000;
/** 单条候选文本最大字符数 */
export const MAX_CANDIDATE_TEXT_CHARS = 1200;
/** embedding 请求默认超时（毫秒） */
export const DEFAULT_EMBED_TIMEOUT_MS = 10_000;
/** 索引单次默认处理题数 */
export const DEFAULT_INDEX_LIMIT = 50;
/** 索引单次最大题数 */
export const MAX_INDEX_LIMIT = 500;
/** 索引任务状态前缀，用于生成用户级活动任务键 */
export const RAG_INDEX_JOB_ACTIVE_PREFIX = 'rag-index';
/** 索引任务默认最大尝试次数 */
export const DEFAULT_RAG_INDEX_MAX_ATTEMPTS = 3;
/** 索引任务超时判定毫秒数，超时后由 worker 回收 */
export const RAG_INDEX_JOB_STALE_TIMEOUT_MS = 5 * 60 * 1000;
/** 索引任务首次重试延迟毫秒数，后续按指数退避 */
export const RAG_INDEX_RETRY_BASE_DELAY_MS = 1000;
/** 单次 worker 轮询间隔毫秒数 */
export const RAG_INDEX_WORKER_POLL_MS = 1000;
/** 单次 worker 最多处理任务数，防止长时间占用进程 */
export const RAG_INDEX_WORKER_MAX_JOBS = 20;
/** 单次 worker 空轮询次数上限，等待短退避任务进入可执行状态 */
export const RAG_INDEX_WORKER_MAX_IDLE_POLLS = 3;

/** RAG 开关环境变量名 */
export const RAG_ENABLED_ENV = 'RAG_ENABLED';
/** embedding 模型环境变量名 */
export const RAG_EMBEDDING_MODEL_ENV = 'RAG_EMBEDDING_MODEL';
/** Ollama 服务根地址环境变量名 */
export const RAG_BASE_URL_ENV = 'RAG_BASE_URL';
/** embedding 超时环境变量名 */
export const RAG_TIMEOUT_ENV = 'RAG_TIMEOUT_MS';
/** 召回条数环境变量名 */
export const RAG_TOP_K_ENV = 'RAG_TOP_K';

/** feature flag 真值 */
const ENABLED_VALUES = ['true', '1', 'yes', 'on'];

/** RAG 运行时配置 */
export interface RagConfig {
  /** 是否启用 RAG；关闭时仅返回空上下文 */
  enabled: boolean;
  /** embedding 模型 */
  embeddingModel: string;
  /** embedding 提供方 */
  provider: string;
  /** Ollama 服务根地址，不带 /v1 */
  baseURL: string;
  /** 请求超时 */
  timeoutMs: number;
  /** 默认召回条数 */
  topK: number;
}

/**
 * 读取正整数配置，非法值回退默认值
 */
function readPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * 去掉本地模型地址尾部的 /v1，得到 Ollama 原生 API 根地址
 */
export function toOllamaBaseURL(value: string | undefined, fallback: string): string {
  const trimmed = (value || fallback).trim();
  return trimmed.replace(/\/v1\/?$/, '').replace(/\/$/, '');
}

/**
 * 读取 RAG 配置
 */
export function getRagConfig(
  env: Record<string, string | undefined> = process.env
): RagConfig {
  const enabledValue = env[RAG_ENABLED_ENV]?.trim().toLowerCase() ?? 'true';
  return {
    enabled: ENABLED_VALUES.includes(enabledValue),
    embeddingModel: env[RAG_EMBEDDING_MODEL_ENV]?.trim() || DEFAULT_EMBEDDING_MODEL,
    provider: DEFAULT_EMBEDDING_PROVIDER,
    baseURL: toOllamaBaseURL(env[RAG_BASE_URL_ENV] || env.LOCAL_LLM_BASE_URL, 'http://127.0.0.1:11434'),
    timeoutMs: readPositiveInt(env[RAG_TIMEOUT_ENV], DEFAULT_EMBED_TIMEOUT_MS),
    topK: readPositiveInt(env[RAG_TOP_K_ENV], DEFAULT_RAG_TOP_K),
  };
}
