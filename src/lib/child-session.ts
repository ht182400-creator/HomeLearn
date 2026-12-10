import { cookies } from 'next/headers';
import prisma from '@/lib/db';
import { verifySessionToken } from './session-token';

export interface ChildSession {
  childId: string;
  userId: string;
  type: 'child';
  exp: number;
}

export async function getChildSession() {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('child_session');

  if (!sessionCookie) {
    return null;
  }

  try {
    // 验证 HMAC 签名并检查有效期；伪造或过期令牌直接拒绝
    const session = verifySessionToken<ChildSession>(sessionCookie.value);
    if (!session) {
      return null;
    }

    // 获取孩子信息
    const child = await prisma.childAccount.findUnique({
      where: { id: session.childId },
      include: { user: true },
    });

    if (!child || !child.isActive) {
      return null;
    }

    return {
      child: {
        id: child.id,
        nickname: child.nickname,
        grade: child.grade,
        avatar: child.avatar,
        username: child.username,
      },
      parent: {
        id: child.user.id,
        name: child.user.username,
      },
    };
  } catch {
    return null;
  }
}

export async function requireChildSession() {
  const session = await getChildSession();
  
  if (!session) {
    throw new Error('NOT_AUTHENTICATED');
  }
  
  return session;
}
