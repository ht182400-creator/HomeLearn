/**
 * 题库管理 API 权限测试
 * 覆盖全库视角鉴权与批量操作的归属校验、版本留痕
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => {
  const prisma: any = {
    user: { findUnique: vi.fn() },
    question: {
      count: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
    },
    questionVersion: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<unknown>) => callback(prisma));
  return {
    session: { value: null as null | { user: { id: string } } },
    prisma,
  };
});

vi.mock('next-auth', () => ({
  getServerSession: () => Promise.resolve(mocks.session.value),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/db', () => ({ prisma: mocks.prisma }));

import { GET } from '@/app/api/questions/route';
import { POST } from '@/app/api/questions/batch/route';

/** 构造题库列表请求 */
function listRequest(query: string): NextRequest {
  return new NextRequest(`http://localhost:10001/api/questions?${query}`);
}

/** 构造批量操作请求 */
function batchRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:10001/api/questions/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** 构造最小题目对象 */
function makeQuestion(id: string, userId: string) {
  return {
    id,
    userId,
    version: 1,
    content: '题干',
    answer: '答案',
    analysis: null,
    metadata: null,
    authStatus: 'PENDING',
  };
}

describe('题库管理 API 权限', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.session.value = { user: { id: 'user-1' } };
    mocks.prisma.user.findUnique.mockResolvedValue({ role: 'PARENT' });
    mocks.prisma.question.count.mockResolvedValue(0);
    mocks.prisma.question.findMany.mockResolvedValue([]);
    mocks.prisma.question.deleteMany.mockResolvedValue({ count: 0 });
    mocks.prisma.question.update.mockImplementation(async ({ where }: any) => ({ id: where.id }));
    mocks.prisma.questionVersion.create.mockResolvedValue({});
  });

  it('QM-API-001 家长请求全库视角应返回 403', async () => {
    const response = await GET(listRequest('scope=all'));
    expect(response.status).toBe(403);
    expect(mocks.prisma.question.count).not.toHaveBeenCalled();
  });

  it('QM-API-002 管理员请求全库视角应返回 200 且不加用户过滤', async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
    const response = await GET(listRequest('scope=all&page=1&pageSize=20'));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.canViewAll).toBe(true);
    expect(data.scope).toBe('all');
    expect(mocks.prisma.question.count).toHaveBeenCalledWith({ where: expect.not.objectContaining({ userId: expect.anything() }) });
  });

  it('QM-API-003 家长批量删除他人题目应返回 403', async () => {
    mocks.prisma.question.findMany.mockResolvedValue([makeQuestion('q-1', 'user-2')]);
    const response = await POST(batchRequest({ action: 'DELETE', ids: ['q-1'] }));
    expect(response.status).toBe(403);
    expect(mocks.prisma.question.deleteMany).not.toHaveBeenCalled();
  });

  it('QM-API-004 创建者批量删除本人题目应成功', async () => {
    mocks.prisma.question.findMany.mockResolvedValue([makeQuestion('q-1', 'user-1')]);
    const response = await POST(batchRequest({ action: 'DELETE', ids: ['q-1'] }));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.affected).toBe(1);
    expect(mocks.prisma.question.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['q-1'] } } });
  });

  it('QM-API-005 管理员批量审核他人题目应写入版本留痕', async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
    mocks.prisma.question.findMany.mockResolvedValue([makeQuestion('q-1', 'user-2')]);
    const response = await POST(batchRequest({ action: 'APPROVE', ids: ['q-1'] }));
    expect(response.status).toBe(200);
    expect(mocks.prisma.questionVersion.create).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.question.update).toHaveBeenCalledTimes(1);
  });
});
