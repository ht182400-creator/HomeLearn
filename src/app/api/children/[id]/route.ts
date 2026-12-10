import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@/lib/db';

/**
 * 更新孩子账户。
 * 更新结果使用 select 白名单，响应体不返回密码哈希。
 */
export async function PUT(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }

    const { nickname, grade } = await request.json();

    // 验证所有权
    const child = await prisma.childAccount.findFirst({
      where: { id: params.id, userId: session.user.id },
      // 归属校验只需要主键，无需读取密码字段
      select: { id: true },
    });

    if (!child) {
      return NextResponse.json({ error: '账户不存在' }, { status: 404 });
    }

    const updated = await prisma.childAccount.update({
      where: { id: params.id },
      data: {
        nickname,
        grade: grade || null,
      },
      // 白名单：避免更新接口把 passwordHash 带回响应体
      select: {
        id: true,
        nickname: true,
        grade: true,
        avatar: true,
        username: true,
        createdAt: true,
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('更新孩子账户失败:', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}

/**
 * 删除孩子账户。
 * 仅返回删除结果，不出站任何账户敏感字段。
 */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }

    // 验证所有权
    const child = await prisma.childAccount.findFirst({
      where: { id: params.id, userId: session.user.id },
      select: { id: true },
    });

    if (!child) {
      return NextResponse.json({ error: '账户不存在' }, { status: 404 });
    }

    await prisma.childAccount.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ message: '删除成功' });
  } catch (error) {
    console.error('删除孩子账户失败:', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
