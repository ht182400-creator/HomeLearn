/**
 * 学生端按需生成解析 API（阶段4）
 *
 * 仅当题目没有解析时调用阶段3生成器；默认不覆盖已有解析。
 * 生成结果写入 Question.analysis 与 QuestionVersion，并返回学生可见状态标识。
 */

import { NextRequest, NextResponse } from 'next/server';
import { getChildSession } from '@/lib/child-session';
import prisma from '@/lib/prisma';
import { generateAnalysis } from '@/lib/solution/analysis-generator';
import { applyGeneratedAnalysis } from '@/lib/solution/analysis-store';
import { getAnalysisStatus } from '@/lib/solution/analysis-status';
import { retrieveRagContext } from '@/lib/rag/service';
import type { NormalizedQuestion } from '@/lib/dataset/types';

/** 手动题默认数据集 ID */
const MANUAL_DATASET_ID = 'MANUAL';
/** 手动题 sourceKey 前缀 */
const MANUAL_SOURCE_PREFIX = 'QUESTION';
/** 既有解析冲突提示 */
const EXISTING_ANALYSIS_MESSAGE = '题目已有解析，无需重新生成';

/**
 * 安全读取题目 Json 字段文本
 */
function readText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const text = (value as Record<string, unknown>).text;
    if (typeof text === 'string') return text;
  }
  return value === null || value === undefined ? '' : JSON.stringify(value);
}

/**
 * 安全读取题目 metadata 对象
 */
function readMetadata(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

/**
 * POST /api/student/questions/[id]/analysis - 为无解析错题生成解析
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getChildSession();
    if (!session) {
      return NextResponse.json({ error: '请先登录' }, { status: 401 });
    }

    const { id } = await params;
    const wrongQuestion = await prisma.wrongQuestion.findFirst({
      where: { id, childId: session.child.id },
      include: { question: true },
    });
    if (!wrongQuestion) {
      return NextResponse.json({ error: '错题记录不存在' }, { status: 404 });
    }

    const question = wrongQuestion.question;
    if (readText(question.analysis).length > 0) {
      return NextResponse.json({ error: EXISTING_ANALYSIS_MESSAGE }, { status: 409 });
    }

    const metadata = readMetadata(question.metadata);
    const sourceKey = typeof metadata.sourceKey === 'string'
      ? metadata.sourceKey
      : `${MANUAL_SOURCE_PREFIX}:${question.id}`;
    const datasetId = typeof metadata.datasetId === 'string'
      ? metadata.datasetId
      : MANUAL_DATASET_ID;

    const normalized: NormalizedQuestion = {
      sourceKey,
      datasetId,
      originalId: question.id,
      type: question.type,
      content: readText(question.content),
      answer: readText(question.answer),
      difficulty: question.difficulty,
      topicPaths: [],
      metadata,
    };

    // RAG 只做辅助上下文；检索失败已在 service 内降级，不阻断解析生成
    const rag = await retrieveRagContext(session.parent.id, {
      query: `${normalized.content} ${normalized.answer}`,
      subjectId: question.subjectId,
      grade: question.grade ?? undefined,
    }, { source: 'student-analysis' });

    const generated = await generateAnalysis(normalized, {
      userId: session.parent.id,
      ragContext: rag.context,
    });
    const applied = await applyGeneratedAnalysis(question.id, generated, {
      userId: session.parent.id,
    });
    if (!applied.applied) {
      return NextResponse.json({ error: EXISTING_ANALYSIS_MESSAGE }, { status: 409 });
    }

    const updated = await prisma.question.findUnique({
      where: { id: question.id },
      select: { analysis: true, metadata: true, authStatus: true },
    });

    return NextResponse.json({
      analysis: generated.analysisHtml,
      needsReview: generated.needsReview,
      verifiedBy: generated.verifiedBy,
      version: applied.version,
      analysisStatus: getAnalysisStatus({
        analysis: updated?.analysis ?? generated.analysisHtml,
        metadata: updated?.metadata ?? metadata,
        authStatus: updated?.authStatus ?? question.authStatus,
      }),
    });
  } catch (error) {
    console.error('生成学生解析失败:', error);
    return NextResponse.json({ error: '解析生成失败，请稍后重试' }, { status: 500 });
  }
}
