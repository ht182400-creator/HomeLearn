/**
 * 删除全部题目接口。
 *
 * 默认只删除当前登录账号的题目；管理员在 scope=all 时可删除全库。
 * 请求必须携带 confirmed=true，避免误调用造成批量删除。
 */
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { prisma } from '@/lib/db';
import { authOptions } from '@/lib/auth';
import { DeleteAllQuestionsSchema } from '@/lib/validators/question';
import { canViewAllQuestions, getUserRole } from '@/lib/services/question-admin';

/**
 * 删除当前视角下的全部题目
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: '请先登录' }, { status: 401 });
    }

    const body = await request.json();
    const { scope } = DeleteAllQuestionsSchema.parse(body);
    const role = await getUserRole(session.user.id);

    if (scope === 'all' && !canViewAllQuestions(role)) {
      return NextResponse.json({ error: '仅管理员可删除全库题目' }, { status: 403 });
    }

    const where = scope === 'all' ? {} : { userId: session.user.id };
    const affected = await prisma.question.count({ where });
    if (affected > 0) {
      await prisma.question.deleteMany({ where });
    }

    return NextResponse.json({ success: true, scope, affected });
  } catch (error: any) {
    console.error('删除全部题目失败:', error);
    if (error?.name === 'ZodError') {
      return NextResponse.json(
        { error: '删除全部参数错误，请重新确认后重试' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: '删除全部题目失败' }, { status: 500 });
  }
}
