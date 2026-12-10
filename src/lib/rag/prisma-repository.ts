/**
 * RAG Prisma 仓储
 *
 * 只负责读取题目/教材/考点数据与写入向量缓存，不包含评分逻辑。
 */

import { createHash } from 'crypto';
import prisma from '@/lib/db';
import {
  MAX_RAG_CANDIDATES,
  DEFAULT_EMBEDDING_PROVIDER,
} from './config';
import { buildDocumentText, toRagPlainText } from './retrieval';
import type {
  RagIndexableQuestion,
  RagQuestionRepository,
} from './types';

/** 从 Json 字段安全读取向量数组 */
function readVector(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const numbers = value.map((item) => Number(item));
  return numbers.length > 0 && numbers.every(Number.isFinite) ? numbers : null;
}

/** 生成题目内容哈希 */
export function hashQuestionText(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * 汇总题目绑定考点的关键词，去空去重后作为同义召回提示
 *
 * @param keyPoints 题目关联的校内考点行
 * @returns 可用于检索和索引的关键词列表
 */
function collectKeywordHints(
  keyPoints: Array<{ keyPoint: { keywords?: string[] | null } }>
): string[] {
  const hints = new Set<string>();
  for (const item of keyPoints) {
    for (const keyword of item.keyPoint.keywords ?? []) {
      // 空关键词会生成无意义的“关键词：”行，必须在进入文本前剔除
      const normalized = keyword.trim();
      if (normalized) hints.add(normalized);
    }
  }
  return Array.from(hints);
}

/** Prisma 实现的 RAG 仓储 */
export const prismaRagRepository: RagQuestionRepository = {
  /**
   * 查询召回候选：优先已发布且审核通过的题目，最多 100 条
   */
  async findCandidates(query) {
    const rows = await prisma.question.findMany({
      where: {
        userId: query.userId,
        ...(query.subjectId ? { subjectId: query.subjectId } : {}),
        ...(query.grade ? { grade: query.grade as never } : {}),
        ...(query.editionId
          ? { textbookEditions: { some: { editionId: query.editionId } } }
          : {}),
        ...(query.keyPointId
          ? { keyPoints: { some: { keyPointId: query.keyPointId } } }
          : {}),
        status: 'PUBLISHED',
        authStatus: 'APPROVED',
      },
      include: {
        embeddings: {
          where: {
            provider: DEFAULT_EMBEDDING_PROVIDER,
            ...(query.embeddingModel ? { model: query.embeddingModel } : {}),
          },
          take: 1,
        },
        textbookEditions: { include: { edition: { select: { name: true } } } },
        keyPoints: { include: { keyPoint: { select: { name: true, keywords: true } } } },
      },
      orderBy: { updatedAt: 'desc' },
      take: MAX_RAG_CANDIDATES,
    });

    return rows.map((row) => {
      const content = toRagPlainText(row.content);
      const answer = toRagPlainText(row.answer);
      const analysis = toRagPlainText(row.analysis);
      const editionNames = row.textbookEditions.map((item) => item.edition.name);
      const keyPointNames = row.keyPoints.map((item) => item.keyPoint.name);
      // 考点关键词进入 RagDocument，rankRagDocuments 构造文本时会作为同义提示参与召回
      const keywordHints = collectKeywordHints(row.keyPoints);
      return {
        questionId: row.id,
        content,
        answer,
        analysis,
        editionNames,
        keyPointNames,
        keywordHints,
        embedding: readVector(row.embeddings[0]?.embedding),
      };
    });
  },

  /**
   * 查询待索引题目；内容哈希未变化时跳过
   */
  async findIndexable(userId, limit, embeddingModel) {
    const rows = await prisma.question.findMany({
      where: { userId, status: 'PUBLISHED', authStatus: 'APPROVED' },
      include: {
        embeddings: {
          where: {
            provider: DEFAULT_EMBEDDING_PROVIDER,
            ...(embeddingModel ? { model: embeddingModel } : {}),
          },
          take: 1,
        },
        textbookEditions: { include: { edition: { select: { name: true } } } },
        keyPoints: { include: { keyPoint: { select: { name: true, keywords: true } } } },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });

    return rows.map((row): RagIndexableQuestion => {
      const content = toRagPlainText(row.content);
      const answer = toRagPlainText(row.answer);
      const analysis = toRagPlainText(row.analysis);
      const editionNames = row.textbookEditions.map((item) => item.edition.name);
      const keyPointNames = row.keyPoints.map((item) => item.keyPoint.name);
      const keywordHints = collectKeywordHints(row.keyPoints);
      // 复用检索端同一函数，确保向量文本与召回文本完全一致；关键词变更会触发哈希失效
      const text = buildDocumentText({
        questionId: row.id,
        content,
        answer,
        analysis,
        editionNames,
        keyPointNames,
        keywordHints,
      });
      return {
        questionId: row.id,
        contentHash: hashQuestionText(text),
        storedContentHash: row.embeddings[0]?.contentHash ?? null,
        text,
        embedding: readVector(row.embeddings[0]?.embedding),
      };
    });
  },

  /**
   * 写入或更新向量缓存
   */
  async upsertEmbedding(input) {
    await prisma.questionEmbedding.upsert({
      where: {
        questionId_provider_model: {
          questionId: input.questionId,
          provider: input.provider,
          model: input.model,
        },
      },
      create: {
        questionId: input.questionId,
        provider: input.provider,
        model: input.model,
        contentHash: input.contentHash,
        embedding: input.embedding as never,
        dimensions: input.embedding.length,
      },
      update: {
        contentHash: input.contentHash,
        embedding: input.embedding as never,
        dimensions: input.embedding.length,
      },
    });
  },
};
