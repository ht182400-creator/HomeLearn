/**
 * AI 解析写入与版本留痕
 *
 * 将 GeneratedAnalysis 写入 Question.analysis，并在同一次事务中写入 QuestionVersion。
 * 默认不覆盖已有解析；只有显式 force 才允许重新生成。
 */

import { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import type { GeneratedAnalysis } from './analysis-generator';

/** AI 解析变更原因 */
const CHANGE_REASON = 'AI_ANALYSIS_GENERATED';

/** 题目解析写入所需快照 */
export interface QuestionAnalysisSnapshot {
  /** 题目 ID */
  id: string;
  /** 当前版本号 */
  version: number;
  /** 当前题干 */
  content: unknown;
  /** 当前答案 */
  answer: unknown;
  /** 当前解析 */
  analysis: unknown;
  /** 当前 metadata */
  metadata: unknown;
  /** 当前审核状态 */
  authStatus: string;
}

/** 写入参数 */
export interface AnalysisSaveInput {
  /** 题目 ID */
  questionId: string;
  /** 新版本号 */
  version: number;
  /** 解析 HTML */
  analysis: string;
  /** 合并后的 metadata */
  metadata: Record<string, unknown>;
  /** 是否需要人工复核 */
  needsReview: boolean;
  /** 变更原因 */
  changeReason: string;
  /** 创建人 ID */
  createdBy?: string;
  /** 题干快照 */
  content: unknown;
  /** 答案快照 */
  answer: unknown;
}

/** 可注入的仓储接口，便于集成测试 */
export interface AnalysisStoreRepository {
  /** 查询题目解析快照 */
  findById(questionId: string): Promise<QuestionAnalysisSnapshot | null>;
  /** 原子写入题目与版本 */
  save(input: AnalysisSaveInput): Promise<void>;
}

/** 写入结果 */
export interface ApplyAnalysisResult {
  /** 是否写入 */
  applied: boolean;
  /** 未写入原因 */
  reason?: 'QUESTION_NOT_FOUND' | 'EXISTING_ANALYSIS';
  /** 新版本号 */
  version?: number;
}

/** 写入选项 */
export interface ApplyAnalysisOptions {
  /** 自定义仓储，默认使用 Prisma */
  repository?: AnalysisStoreRepository;
  /** 是否覆盖已有解析 */
  force?: boolean;
  /** 创建人 ID */
  userId?: string;
}

/** Prisma 仓储实现 */
const prismaAnalysisRepository: AnalysisStoreRepository = {
  /**
   * 查询题目解析快照
   */
  async findById(questionId: string): Promise<QuestionAnalysisSnapshot | null> {
    const question = await prisma.question.findUnique({
      where: { id: questionId },
      select: {
        id: true,
        version: true,
        content: true,
        answer: true,
        analysis: true,
        metadata: true,
        authStatus: true,
      },
    });
    return question as unknown as QuestionAnalysisSnapshot | null;
  },

  /**
   * 原子写入题目与版本
   */
  async save(input: AnalysisSaveInput): Promise<void> {
    const updateData: Prisma.QuestionUpdateInput = {
      analysis: input.analysis,
      version: input.version,
      metadata: input.metadata as Prisma.InputJsonValue,
    };
    if (input.needsReview) updateData.authStatus = 'PENDING';

    await prisma.$transaction([
      prisma.question.update({
        where: { id: input.questionId },
        data: updateData,
      }),
      prisma.questionVersion.create({
        data: {
          questionId: input.questionId,
          version: input.version,
          content: input.content as Prisma.InputJsonValue,
          answer: input.answer as Prisma.InputJsonValue,
          analysis: input.analysis,
          changeReason: input.changeReason,
          createdBy: input.createdBy ?? null,
          extra: {
            analysisSource: 'AI',
          } as Prisma.InputJsonValue,
        },
      }),
    ]);
  },
};

/**
 * 判断题目是否已有解析
 */
function hasAnalysis(analysis: unknown): boolean {
  if (analysis === null || analysis === undefined) return false;
  if (typeof analysis === 'string') return analysis.trim().length > 0;
  return true;
}

/**
 * 合并解析校验元数据，保留导入溯源字段
 */
function mergeMetadata(
  existing: unknown,
  generated: GeneratedAnalysis
): Record<string, unknown> {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? { ...(existing as Record<string, unknown>) }
    : {};
  return {
    ...base,
    analysisConfidence: generated.confidence,
    analysisNeedsReview: generated.needsReview,
    analysisVerification: generated.verification,
    analysisSource: generated.source,
    analysisGeneratedAt: generated.generatedAt,
    verified_by: generated.verifiedBy,
  };
}

/**
 * 应用生成的解析并写入版本
 *
 * @param questionId 数据库题目 ID
 * @param generated 生成结果
 * @param options 写入选项
 */
export async function applyGeneratedAnalysis(
  questionId: string,
  generated: GeneratedAnalysis,
  options: ApplyAnalysisOptions = {}
): Promise<ApplyAnalysisResult> {
  try {
    const repository = options.repository ?? prismaAnalysisRepository;
    const question = await repository.findById(questionId);
    if (!question) return { applied: false, reason: 'QUESTION_NOT_FOUND' };
    if (hasAnalysis(question.analysis) && !options.force) {
      return { applied: false, reason: 'EXISTING_ANALYSIS' };
    }

    const version = question.version + 1;
    await repository.save({
      questionId,
      version,
      analysis: generated.analysisHtml,
      metadata: mergeMetadata(question.metadata, generated),
      needsReview: generated.needsReview,
      changeReason: CHANGE_REASON,
      createdBy: options.userId,
      content: question.content,
      answer: question.answer,
    });

    return { applied: true, version };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`AI 解析写入失败: ${message}`);
  }
}
