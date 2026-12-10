import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/db';
import { signSessionToken } from '@/lib/session-token';

/** 孩子会话有效期：7 天（毫秒） */
const CHILD_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** 孩子会话有效期：7 天（秒，用于 Cookie） */
const CHILD_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export async function POST(request: NextRequest) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { success: false, error: '请输入用户名和密码' },
        { status: 400 }
      );
    }

    // 查找孩子账户
    const child = await prisma.childAccount.findUnique({
      where: { username },
      include: { user: true },
    });

    if (!child || !child.passwordHash) {
      return NextResponse.json(
        { success: false, error: '用户名或密码错误' },
        { status: 401 }
      );
    }

    // 验证密码
    const isValid = await bcrypt.compare(password, child.passwordHash);

    if (!isValid) {
      return NextResponse.json(
        { success: false, error: '用户名或密码错误' },
        { status: 401 }
      );
    }

    // 检查是否激活
    if (!child.isActive) {
      return NextResponse.json(
        { success: false, error: '账户已被禁用' },
        { status: 403 }
      );
    }

    // 创建带 HMAC 签名的会话令牌，防止伪造 childId
    const sessionToken = signSessionToken({
      childId: child.id,
      userId: child.userId,
      type: 'child',
      exp: Date.now() + CHILD_SESSION_MAX_AGE_MS,
    });

    const response = NextResponse.json({
      success: true,
      data: {
        child: {
          id: child.id,
          nickname: child.nickname,
          grade: child.grade,
          avatar: child.avatar,
        },
        parent: {
          id: child.user.id,
          name: child.user.username,
        },
      },
    });

    // 设置 cookie
    response.cookies.set('child_session', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: CHILD_SESSION_MAX_AGE_SECONDS,
      path: '/',
    });

    return response;
  } catch (error) {
    console.error('Child login error:', error);
    return NextResponse.json(
      { success: false, error: '登录失败' },
      { status: 500 }
    );
  }
}
