/**
 * RAG 检索与索引编排
 *
 * 串联配置、Embedding、候选仓储与混合召回；任何异常均降级，不影响主业务。
 */

import { getRagConfig, type RagConfig } from './config';
import { createOllamaEmbeddingProvider, type EmbeddingProvider } from './embedding';
import {
  createRagRequestId,
  RAG_FALLBACK_REASON,
  RAG_LOG_EVENT,
  writeRagLog,
  type RagLogSink,
} from './logger';
import { prismaRagRepository } from './prisma-repository';
import {
  buildRagContext,
  rankRagDocuments,
  type RagQuery,
  type RagResult,
} from './retrieval';
import type { RagQuestionRepository } from './types';

/** 服务依赖，便于测试注入 */
export interface RagServiceDependencies {
  /** RAG 配置 */
  config?: RagConfig;
  /** Embedding 提供方 */
  provider?: EmbeddingProvider;
  /** 题目仓储 */
  repository?: RagQuestionRepository;
  /** 可注入日志输出 */
  logSink?: RagLogSink;
  /** 请求关联 ID；未提供时自动生成 */
  requestId?: string;
  /** 调用来源，便于区分搜索与索引 */
  source?: string;
}

/** 索引结果 */
export interface RagIndexResult {
  /** 扫描题数 */
  scanned: number;
  /** 实际写入/更新向量数 */
  indexed: number;
  /** 因内容哈希未变而跳过数 */
  skipped: number;
  /** 向量失败数 */
  failed: number;
}

/**
 * 解析查询中的年级字段，非法值不传给 Prisma
 */
function normalizeGrade(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return /^[A-Z_0-9]+$/.test(value) ? value : undefined;
}

/**
 * 执行 RAG 召回
 *
 * @param userId 家长用户 ID，题目按用户隔离
 * @param query 查询条件
 * @param dependencies 可注入依赖
 */
export async function retrieveRagContext(
  userId: string,
  query: RagQuery,
  dependencies: RagServiceDependencies = {}
): Promise<RagResult> {
  const empty: RagResult = { usedEmbedding: false, hits: [], context: '' };
  const config = dependencies.config ?? getRagConfig();
  const requestId = dependencies.requestId ?? createRagRequestId();
  const source = dependencies.source ?? 'rag-service';
  const logSink = dependencies.logSink;
  const baseFields = { requestId, source, model: config.embeddingModel };

  if (!config.enabled || !query.query.trim()) {
    writeRagLog('INFO', RAG_LOG_EVENT.SEARCH_COMPLETE, {
      ...baseFields,
      usedEmbedding: false,
      hits: 0,
      durationMs: 0,
      fallbackReason: !config.enabled
        ? RAG_FALLBACK_REASON.DISABLED
        : RAG_FALLBACK_REASON.EMPTY_QUERY,
    }, logSink);
    return empty;
  }

  const startedAt = Date.now();
  writeRagLog('INFO', RAG_LOG_EVENT.SEARCH_START, {
    ...baseFields,
    subjectId: query.subjectId,
    grade: query.grade,
    editionId: query.editionId,
    keyPointId: query.keyPointId,
    topK: query.topK,
  }, logSink);

  const repository = dependencies.repository ?? prismaRagRepository;
  const provider = dependencies.provider ?? createOllamaEmbeddingProvider(config);

  try {
    const [candidates, queryVectors] = await Promise.all([
      repository.findCandidates({
        ...query,
        grade: normalizeGrade(query.grade),
        embeddingModel: config.embeddingModel,
        userId,
      }),
      provider.embed([query.query]).catch(() => null),
    ]);
    const queryEmbedding = queryVectors?.[0] ?? null;
    const usedEmbedding = Array.isArray(queryEmbedding) && queryEmbedding.length > 0;
    const hits = rankRagDocuments(query, candidates, queryEmbedding);
    writeRagLog('INFO', RAG_LOG_EVENT.SEARCH_COMPLETE, {
      ...baseFields,
      usedEmbedding,
      hits: hits.length,
      topScore: hits[0]?.score ?? 0,
      durationMs: Date.now() - startedAt,
      fallbackReason: usedEmbedding ? undefined : RAG_FALLBACK_REASON.EMBEDDING_UNAVAILABLE,
    }, logSink);
    return {
      usedEmbedding,
      hits,
      context: buildRagContext(hits),
    };
  } catch (error) {
    writeRagLog('WARN', RAG_LOG_EVENT.SEARCH_FALLBACK, {
      ...baseFields,
      reason: RAG_FALLBACK_REASON.REPOSITORY,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      durationMs: Date.now() - startedAt,
    }, logSink);
    return empty;
  }
}

/**
 * 为已发布题目建立向量缓存
 *
 * @param userId 家长用户 ID
 * @param limit 本次最多处理题数
 * @param dependencies 可注入依赖
 */
export async function indexRagEmbeddings(
  userId: string,
  limit: number,
  dependencies: RagServiceDependencies = {}
): Promise<RagIndexResult> {
  const config = dependencies.config ?? getRagConfig();
  const requestId = dependencies.requestId ?? createRagRequestId();
  const source = dependencies.source ?? 'rag-service';
  const logSink = dependencies.logSink;
  const baseFields = { requestId, source, model: config.embeddingModel };
  const startedAt = Date.now();
  const repository = dependencies.repository ?? prismaRagRepository;
  const provider = dependencies.provider ?? createOllamaEmbeddingProvider(config);
  const result: RagIndexResult = { scanned: 0, indexed: 0, skipped: 0, failed: 0 };

  try {
    const candidates = await repository.findIndexable(userId, limit, config.embeddingModel);
    result.scanned = candidates.length;
    const pending = candidates.filter((item) => {
      const current = item.embedding;
      // 内容变化或模型变化都必须重建向量，避免检索到过期语义
      return !current || current.length === 0 || item.storedContentHash !== item.contentHash;
    });
    if (pending.length === 0) {
      result.skipped = candidates.length;
      writeRagLog('INFO', RAG_LOG_EVENT.INDEX_COMPLETE, {
        ...baseFields, ...result, durationMs: Date.now() - startedAt,
      }, logSink);
      return result;
    }

    const vectors = await provider.embed(pending.map((item) => item.text));
    if (!vectors) {
      result.failed = pending.length;
      result.skipped = candidates.length - pending.length;
      writeRagLog('INFO', RAG_LOG_EVENT.INDEX_COMPLETE, {
        ...baseFields,
        ...result,
        durationMs: Date.now() - startedAt,
        fallbackReason: RAG_FALLBACK_REASON.EMBEDDING_UNAVAILABLE,
      }, logSink);
      return result;
    }

    for (const [index, item] of pending.entries()) {
      const vector = vectors[index];
      if (!vector || vector.length === 0) {
        result.failed += 1;
        continue;
      }
      await repository.upsertEmbedding({
        userId,
        questionId: item.questionId,
        provider: provider.name,
        model: provider.model,
        contentHash: item.contentHash,
        embedding: vector,
      });
      result.indexed += 1;
    }
    result.skipped = candidates.length - pending.length;
    writeRagLog('INFO', RAG_LOG_EVENT.INDEX_COMPLETE, {
      ...baseFields, ...result, durationMs: Date.now() - startedAt,
    }, logSink);
    return result;
  } catch (error) {
    writeRagLog('WARN', RAG_LOG_EVENT.INDEX_FAILED, {
      ...baseFields,
      ...result,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      durationMs: Date.now() - startedAt,
    }, logSink);
    result.failed += 1;
    return result;
  }
}
