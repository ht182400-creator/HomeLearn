/**
 * 删除全部题目 API 测试
 * 案例库：tests/cases/question-delete-all.json（ID 与测试代码一一对应）
 * 覆盖用户隔离、管理员全库、显式确认、未登录与空库边界。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import rawCases from './cases/question-delete-all.json';

interface TestCase {
  id: string;
  description: string;
  input: {
    authenticated: boolean;
    role: 'PARENT' | 'ADMIN';
    body: Record<string, unknown>;
    count: number;
  };
  expected: {
    status: number;
    affected?: number;
    scope?: string;
    whereUserId?: string;
    whereAll?: boolean;
    deleteCalled?: boolean;
    countCalled?: boolean;
  };
}

const cases = rawCases as TestCase[];

const mocks = vi.hoisted(() => ({
  session: { value: null as null | { user: { id: string } } },
  role: 'PARENT' as 'PARENT' | 'ADMIN',
  count: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock('next-auth', () => ({
  getServerSession: () => Promise.resolve(mocks.session.value),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/db', () => ({
  prisma: {
    user: { findUnique: () => Promise.resolve({ role: mocks.role }) },
    question: {
      count: (...args: unknown[]) => mocks.count(...args),
      deleteMany: (...args: unknown[]) => mocks.deleteMany(...args),
    },
  },
}));

import { POST } from '@/app/api/questions/delete-all/route';

/**
 * 构造删除全部请求。
 */
function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:10001/api/questions/delete-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('删除全部题目 API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.session.value = null;
    mocks.role = 'PARENT';
    mocks.count.mockResolvedValue(0);
    mocks.deleteMany.mockResolvedValue({ count: 0 });
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;
      mocks.session.value = input.authenticated ? { user: { id: 'user-1' } } : null;
      mocks.role = input.role;
      mocks.count.mockResolvedValue(input.count);

      const response = await POST(makeRequest(input.body));
      expect(response.status).toBe(expected.status);

      const data = await response.json();
      if (expected.affected !== undefined) expect(data.affected).toBe(expected.affected);
      if (expected.scope !== undefined) expect(data.scope).toBe(expected.scope);

      expect(mocks.count.mock.calls.length > 0).toBe(expected.countCalled ?? false);
      expect(mocks.deleteMany.mock.calls.length > 0).toBe(expected.deleteCalled ?? false);

      if (expected.whereUserId) {
        expect(mocks.count).toHaveBeenCalledWith({ where: { userId: expected.whereUserId } });
        expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: expected.whereUserId } });
      }
      if (expected.whereAll) {
        expect(mocks.count).toHaveBeenCalledWith({ where: {} });
        expect(mocks.deleteMany).toHaveBeenCalledWith({ where: {} });
      }
    });
  }
});
