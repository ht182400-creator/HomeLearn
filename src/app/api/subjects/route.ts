import { NextResponse } from 'next/server';
import prisma from '@/lib/db';

/**
 * GET /api/subjects - 获取学科字典列表。
 * 与 /api/questions/subjects 保持相同契约：学科是公共数据，无需登录；
 * 成功时返回 { subjects: [...] }。
 */
export async function GET() {
  try {
    const subjects = await prisma.subject.findMany({
      orderBy: { order: 'asc' },
    });

    return NextResponse.json({ subjects });
  } catch (error) {
    console.error('获取学科列表失败:', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
