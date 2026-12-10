/**
 * 题库批量操作接口
 *
 * 支持批量删除、批量发布与批量驳回；所有操作均按角色校验题目归属，
 * 审核类操作会逐题写入 QuestionVersion，保持与单题审核一致的留痕。
 */
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { prisma } from '@/lib/db';
import { authOptions } from '@/lib/auth';
import { BatchDeleteSchema, BatchReviewSchema } from '@/lib/validators/question';
import {
  buildReviewUpdate,
  canManageQuestion,
  getUserRole,
} from '@/lib/services/question-admin';

/**
 * 批量删除、发布或驳回题目
 *
 * @param request 包含 action、ids 与可选 rejectReason 的请求
 * @returns 操作结果或友好错误
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: '请先登录' }, { status: 401 });
    }

    const body = await request.json();
    const action = body?.action;
    let validated: ReturnType<typeof BatchDeleteSchema.parse> | ReturnType<typeof BatchReviewSchema.parse>;

    if (action === 'DELETE') {
      validated = BatchDeleteSchema.parse(body);
    } else if (action === 'APPROVE' || action === 'REJECT') {
      validated = BatchReviewSchema.parse(body);
    } else {
      return NextResponse.json({ error: '不支持的批量操作' }, { status: 400 });
    }

    // 去重后查询，避免重复 ID 导致数量校验误判
    const ids = Array.from(new Set(validated.ids));
    const questions = await prisma.question.findMany({
      where: { id: { in: ids } },
    });

    if (questions.length !== ids.length) {
      return NextResponse.json({ error: '部分题目不存在' }, { status: 404 });
    }

    const role = await getUserRole(session.user.id);
    const denied = questions.filter(
      (question) => !canManageQuestion(question.userId, session.user.id, role)
    );
    if (denied.length > 0) {
      return NextResponse.json({ error: '部分题目无权限操作' }, { status: 403 });
    }

    if (action === 'DELETE') {
      await prisma.question.deleteMany({ where: { id: { in: ids } } });
    } else {
      const rejectReason = 'rejectReason' in validated ? validated.rejectReason : undefined;
      await prisma.$transaction(async (tx) => {
        for (const question of questions) {
          const update = buildReviewUpdate(
            question,
            action,
            rejectReason,
            session.user.id as string
          );
          await tx.questionVersion.create({ data: update.versionData });
          await tx.question.update({
            where: { id: question.id },
            data: update.questionData,
          });
        }
      });
    }

    return NextResponse.json({
      success: true,
      action,
      affected: ids.length,
    });
  } catch (error: any) {
    console.error('批量操作题目失败:', error);
    if (error?.name === 'ZodError') {
      return NextResponse.json(
        { error: '批量操作参数错误', details: error.errors },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: '批量操作失败' }, { status: 500 });
  }
}
