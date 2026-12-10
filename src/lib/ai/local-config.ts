/**
 * 本地 OpenAI-compatible 模型配置
 *
 * 仅负责读取 feature flag 与连接参数，不发起网络请求。
 * 本地服务（Ollama / vLLM）通常不需要鉴权，但 OpenAI SDK 要求 apiKey 非空，
 * 因此未配置时使用占位值，且该值不会写入账本。
 */

/** 默认本地服务地址（Ollama OpenAI-compatible） */
const DEFAULT_BASE_URL = 'http://127.0.0.1:11434/v1';
/** 默认本地模型名，可通过 LOCAL_LLM_MODEL 覆盖 */
const DEFAULT_MODEL = 'qwen2.5:7b';
/** OpenAI SDK 需要的占位 Key，本地服务忽略 */
const PLACEHOLDER_API_KEY = 'ollama';
/** 默认请求超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 30_000;
/** feature flag 真值集合 */
const ENABLED_VALUES = ['true', '1', 'yes', 'on'];

/** feature flag 环境变量名 */
const ENABLED_ENV = 'LOCAL_LLM_ENABLED';
/** 服务地址环境变量名 */
const BASE_URL_ENV = 'LOCAL_LLM_BASE_URL';
/** 模型名环境变量名 */
const MODEL_ENV = 'LOCAL_LLM_MODEL';
/** API Key 环境变量名 */
const API_KEY_ENV = 'LOCAL_LLM_API_KEY';
/** 超时环境变量名 */
const TIMEOUT_ENV = 'LOCAL_LLM_TIMEOUT_MS';

/** 本地模型配置 */
export interface LocalLlmConfig {
  /** 是否启用本地适配器 */
  enabled: boolean;
  /** 展示名称 */
  name: string;
  /** OpenAI-compatible 服务根地址 */
  baseURL: string;
  /** 请求模型名 */
  model: string;
  /** SDK 使用的 API Key（本地服务通常忽略） */
  apiKey: string;
  /** 请求超时（毫秒） */
  timeoutMs: number;
}

/**
 * 判断 feature flag 是否开启
 */
function isEnabled(value: string | undefined): boolean {
  return typeof value === 'string' && ENABLED_VALUES.includes(value.trim().toLowerCase());
}

/**
 * 读取正整数环境变量，非法值回退默认值
 */
function readPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * 读取本地模型配置；feature flag 关闭时也返回完整配置，便于测试与排查
 */
export function getLocalLlmConfig(
  env: Record<string, string | undefined> = process.env
): LocalLlmConfig {
  return {
    enabled: isEnabled(env[ENABLED_ENV]),
    name: 'Local OpenAI-compatible',
    baseURL: env[BASE_URL_ENV]?.trim() || DEFAULT_BASE_URL,
    model: env[MODEL_ENV]?.trim() || DEFAULT_MODEL,
    apiKey: env[API_KEY_ENV]?.trim() || PLACEHOLDER_API_KEY,
    timeoutMs: readPositiveInt(env[TIMEOUT_ENV], DEFAULT_TIMEOUT_MS),
  };
}
