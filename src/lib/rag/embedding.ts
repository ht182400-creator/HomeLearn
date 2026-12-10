/**
 * Ollama Embedding 客户端
 *
 * 使用官方 /api/embed 端点；任何异常都降级返回 null，不阻断主流程。
 * 日志只记录错误类型与状态，不记录题目正文或向量内容。
 */

import { OLLAMA_EMBED_API_PATH, type RagConfig } from './config';
import {
  RAG_FALLBACK_REASON,
  RAG_LOG_EVENT,
  writeRagLog,
} from './logger';

/** Ollama 服务标签 API 路径 */
export const OLLAMA_TAGS_API_PATH = '/api/tags';
/** 可用性探测默认超时（毫秒） */
export const DEFAULT_PROBE_TIMEOUT_MS = 2000;

/** Ollama /api/embed 响应体 */
interface OllamaEmbedResponse {
  model?: string;
  embeddings?: number[][];
}

/** Embedding 提供方接口，便于测试注入 */
export interface EmbeddingProvider {
  /** 批量生成向量；失败返回 null */
  embed(inputs: string[]): Promise<number[][] | null>;
  /** 提供方名称 */
  readonly name: string;
  /** 模型名 */
  readonly model: string;
}

/**
 * 探测 Ollama 服务是否可用
 *
 * @param config RAG 配置
 * @param fetchImpl 可注入的 fetch，便于测试
 */
export async function probeOllamaAvailability(
  config: RagConfig,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_PROBE_TIMEOUT_MS);
    try {
      const response = await fetchImpl(`${config.baseURL}${OLLAMA_TAGS_API_PATH}`, {
        method: 'GET',
        signal: controller.signal,
      });
      return response.ok;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return false;
  }
}

/**
 * 创建 Ollama Embedding 提供方
 *
 * @param config RAG 配置
 * @param fetchImpl 可注入的 fetch，便于测试
 */
export function createOllamaEmbeddingProvider(
  config: RagConfig,
  fetchImpl: typeof fetch = fetch
): EmbeddingProvider {
  return {
    name: config.provider,
    model: config.embeddingModel,
    async embed(inputs: string[]): Promise<number[][] | null> {
      if (inputs.length === 0) return [];
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
        try {
          const response = await fetchImpl(`${config.baseURL}${OLLAMA_EMBED_API_PATH}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: config.embeddingModel, input: inputs }),
            signal: controller.signal,
          });
          if (!response.ok) {
            writeRagLog('WARN', RAG_LOG_EVENT.EMBEDDING_FAILED, {
              reason: RAG_FALLBACK_REASON.EMBEDDING_HTTP,
              status: response.status,
              inputCount: inputs.length,
              model: config.embeddingModel,
            });
            return null;
          }
          const data = (await response.json()) as OllamaEmbedResponse;
          const vectors = Array.isArray(data.embeddings) ? data.embeddings : null;
          if (!vectors || vectors.length !== inputs.length || vectors.some((v) => !Array.isArray(v) || v.length === 0)) {
            writeRagLog('WARN', RAG_LOG_EVENT.EMBEDDING_FAILED, {
              reason: RAG_FALLBACK_REASON.EMBEDDING_SCHEMA,
              inputCount: inputs.length,
              model: config.embeddingModel,
            });
            return null;
          }
          return vectors;
        } finally {
          clearTimeout(timeout);
        }
      } catch (error) {
        writeRagLog('WARN', RAG_LOG_EVENT.EMBEDDING_FAILED, {
          reason: RAG_FALLBACK_REASON.EMBEDDING_NETWORK,
          errorName: error instanceof Error ? error.name : 'UnknownError',
          inputCount: inputs.length,
          model: config.embeddingModel,
        });
        return null;
      }
    },
  };
}
