/**
 * API 缺陷修复回归测试
 * 案例库：tests/cases/api-defect-fixes.json（ID 与测试代码一一对应）
 * 覆盖敏感字段出站、关键词搜索、学科字典、年级与选项落库、练习详情字段
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import rawCases from './cases/api-defect-fixes.json';

/** 模拟数据库中已存在的密码哈希，用于验证不会出站 */
const SENSITIVE_HASH = '$2a$10$shouldNeverLeakValue';

/** 集中保存 mock，避免 vi.mock 提升导致变量未初始化 */
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getServerSession: vi.fn(),
  getChildSession: vi.fn(),
  getUserRole: vi.fn(),
  canViewAllQuestions: vi.fn(),
  canManageQuestion: vi.fn(),
  buildReviewUpdate: vi.fn(),
  prisma: {
    childAccount: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    question: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    tag: { upsert: vi.fn() },
    practiceTask: { findUnique: vi.fn() },
    subject: { findMany: vi.fn() },
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth, authOptions: {} }));
vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/child-session', () => ({ getChildSession: mocks.getChildSession }));
vi.mock('@/lib/db', () => ({ default: mocks.prisma, prisma: mocks.prisma }));
vi.mock('@/lib/prisma', () => ({ default: mocks.prisma, prisma: mocks.prisma }));
vi.mock('@/lib/services/question-admin', () => ({
  getUserRole: mocks.getUserRole,
  canViewAllQuestions: mocks.canViewAllQuestions,
  canManageQuestion: mocks.canManageQuestion,
  buildReviewUpdate: mocks.buildReviewUpdate,
}));

import { GET as getChildren, POST as postChild } from '@/app/api/children/route';
import { PUT as putChild } from '@/app/api/children/[id]/route';
import { GET as getQuestions, POST as postQuestion } from '@/app/api/questions/route';
import { PUT as putQuestion } from '@/app/api/questions/[id]/route';
import { GET as getSubjects } from '@/app/api/subjects/route';
import { GET as getPracticeTask } from '@/app/api/practice/tasks/[id]/route';

interface TestCase {
  id: string;
  description: string;
  input: {
    route:
      | 'children-get'
      | 'children-post'
      | 'children-put'
      | 'questions-get'
      | 'questions-post'
      | 'question-put'
      | 'subjects-get'
      | 'practice-task-get';
    authenticated?: boolean;
    includeStats?: boolean;
    keyword?: string;
    dbError?: string;
    body?: Record<string, unknown>;
  };
  expected: {
    status: number;
    arrayItemFields?: string[];
    hasFields?: string[];
    noSensitiveFields?: string[];
    stats?: Record<string, number>;
    selectNoHash?: boolean;
    findFirstSelectNoHash?: boolean;
    keywordContains?: string;
    subjectsArray?: boolean;
    subjectFields?: string[];
    noLeak?: string;
    error?: string;
    createData?: Record<string, unknown>;
    updateData?: Record<string, unknown>;
    absentCreateFields?: string[];
    absentUpdateFields?: string[];
    noCreate?: boolean;
    noUpdate?: boolean;
    practiceQuestionSelect?: Record<string, unknown>;
  };
}

const cases = rawCases as TestCase[];

/**
 * 构造包含敏感字段的数据库行，模拟 select 白名单之外的字段确实存在
 */
function makeChild(includeStats: boolean): Record<string, any> {
  const child: Record<string, any> = {
    id: 'child-1',
    nickname: '小明',
    grade: 'PRIMARY_1',
    avatar: null,
    username: 'child1',
    passwordHash: SENSITIVE_HASH,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  if (includeStats) {
    child.wrongQuestions = [
      { nextReview: new Date(Date.now() - 86400000) },
      { nextReview: new Date(Date.now() + 86400000) },
    ];
    child.practiceRecords = [
      { duration: 120, correctCount: 3 },
      { duration: 60, correctCount: 2 },
    ];
    child.speechResults = [{ id: 's1' }, { id: 's2' }, { id: 's3' }];
  }

  return child;
}

/**
 * 构造带真实选项的题目，用于练习任务详情透传断言
 */
function makeQuestionWithOptions(): Record<string, any> {
  return {
    id: 'q-1',
    type: 'SINGLE_CHOICE',
    content: '题目内容',
    difficulty: 3,
    answer: 'A',
    metadata: null,
    extra: { options: [{ key: 'A', text: '选项一' }] },
  };
}

/**
 * 构造练习任务详情，满足家长与孩子两种鉴权路径
 */
function makePracticeTask(): Record<string, any> {
  return {
    id: 'task-1',
    title: '练习任务',
    description: '描述',
    questionCount: 1,
    status: 'PENDING',
    allowSkip: false,
    requireConfirmation: false,
    dueDate: null,
    completedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    parentId: 'parent-1',
    childId: 'child-1',
    subjectId: 'subject-1',
    questionIds: ['q-1'],
    answers: null,
    child: { id: 'child-1', nickname: '小明', grade: 'PRIMARY_1' },
    subject: { id: 'subject-1', name: '数学', code: 'MATH' },
  };
}

/**
 * 按 Prisma select 结构裁剪测试数据，使 mock 行为贴近真实查询
 */
function pickSelected(value: any, select?: Record<string, any>): any {
  if (!select) return value;
  if (Array.isArray(value)) return value.map((item) => pickSelected(item, select));

  const result: Record<string, any> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (!enabled || !(key in value)) continue;
    if (typeof enabled === 'object') {
      result[key] = pickSelected(value[key], (enabled as Record<string, any>).select);
    } else {
      result[key] = value[key];
    }
  }
  return result;
}

/**
 * 构造 GET /api/children 请求
 */
function childrenRequest(includeStats: boolean): NextRequest {
  return new NextRequest(`http://localhost:10001/api/children?includeStats=${includeStats}`);
}

/**
 * 构造 JSON 请求
 */
function jsonRequest(path: string, body: Record<string, unknown>, method = 'POST'): NextRequest {
  return new NextRequest(`http://localhost:10001${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * 按案例配置各层 mock
 */
function configureMocks(testCase: TestCase): void {
  const input = testCase.input;
  const session = input.authenticated === false ? null : { user: { id: 'parent-1' } };
  mocks.auth.mockResolvedValue(session);
  mocks.getServerSession.mockResolvedValue(session);
  mocks.getChildSession.mockResolvedValue({ child: { id: 'child-1' } });
  mocks.getUserRole.mockResolvedValue('PARENT');
  mocks.canViewAllQuestions.mockReturnValue(false);
  mocks.canManageQuestion.mockReturnValue(true);
  mocks.buildReviewUpdate.mockImplementation((question: any) => ({
    versionData: {},
    questionData: { id: question?.id },
  }));

  mocks.prisma.childAccount.findMany.mockImplementation(async (args: any) => [
    pickSelected(makeChild(input.includeStats === true), args?.select),
  ]);
  mocks.prisma.childAccount.findFirst.mockImplementation(async (args: any) =>
    pickSelected(makeChild(false), args?.select)
  );
  mocks.prisma.childAccount.findUnique.mockResolvedValue(null);
  mocks.prisma.childAccount.create.mockImplementation(async (args: any) =>
    pickSelected(makeChild(false), args?.select)
  );
  mocks.prisma.childAccount.update.mockImplementation(async (args: any) =>
    pickSelected(makeChild(false), args?.select)
  );
  mocks.prisma.childAccount.delete.mockResolvedValue({ count: 1 });

  mocks.prisma.question.count.mockResolvedValue(0);
  mocks.prisma.question.findMany.mockResolvedValue([]);
  mocks.prisma.question.findUnique.mockResolvedValue({ id: 'q-1', userId: 'parent-1' });
  mocks.prisma.question.create.mockImplementation(async ({ data }: any) => ({ id: 'q-1', ...data }));
  mocks.prisma.question.update.mockImplementation(async ({ data }: any) => ({ id: 'q-1', ...data }));
  mocks.prisma.tag.upsert.mockImplementation(async ({ create }: any) => ({ id: `tag-${create.name}` }));
  if (input.dbError && input.route === 'questions-get') {
    mocks.prisma.question.count.mockRejectedValue(new Error(input.dbError));
  }
  if (input.route === 'practice-task-get') {
    mocks.prisma.practiceTask.findUnique.mockResolvedValue(makePracticeTask());
    mocks.prisma.question.findMany.mockImplementation(async (args: any) => [
      pickSelected(makeQuestionWithOptions(), args?.select),
    ]);
  }

  mocks.prisma.subject.findMany.mockResolvedValue([
    { id: 'subject-1', name: '数学', code: 'MATH' },
  ]);
  if (input.dbError && input.route === 'subjects-get') {
    mocks.prisma.subject.findMany.mockRejectedValue(new Error(input.dbError));
  }
}

/**
 * 按案例路由调用对应 Route Handler
 */
async function invokeRoute(testCase: TestCase) {
  const input = testCase.input;
  switch (input.route) {
    case 'children-get':
      return getChildren(childrenRequest(input.includeStats === true));
    case 'children-post':
      return postChild(jsonRequest('/api/children', input.body ?? {}));
    case 'children-put':
      return putChild(jsonRequest('/api/children/child-1', input.body ?? {}, 'PUT'), {
        params: { id: 'child-1' },
      });
    case 'questions-get':
      return getQuestions(new NextRequest(
        `http://localhost:10001/api/questions?page=1&pageSize=20&keyword=${encodeURIComponent(input.keyword ?? '')}`
      ));
    case 'questions-post':
      return postQuestion(jsonRequest('/api/questions', input.body ?? {}));
    case 'question-put':
      return putQuestion(jsonRequest('/api/questions/q-1', input.body ?? {}, 'PUT'), {
        params: { id: 'q-1' },
      });
    case 'subjects-get':
      return getSubjects();
    case 'practice-task-get':
      return getPracticeTask(new NextRequest('http://localhost:10001/api/practice/tasks/task-1'), {
        params: Promise.resolve({ id: 'task-1' }),
      });
    default:
      throw new Error(`未知路由: ${input.route}`);
  }
}

/**
 * 按案例断言响应与底层查询条件
 */
async function assertCase(testCase: TestCase, response: Response): Promise<void> {
  const expected = testCase.expected;
  const data = await response.json();
  const serialized = JSON.stringify(data);

  expect(response.status).toBe(expected.status);
  if (expected.error) {
    expect(data.error).toBe(expected.error);
  }

  for (const field of expected.noSensitiveFields ?? []) {
    expect(data).not.toHaveProperty(field);
    expect(serialized).not.toContain(`"${field}"`);
  }
  if ((expected.noSensitiveFields ?? []).length > 0) {
    expect(serialized).not.toContain(SENSITIVE_HASH);
  }
  for (const field of expected.arrayItemFields ?? []) {
    expect(Array.isArray(data)).toBe(true);
    expect(data[0]).toHaveProperty(field);
  }
  for (const field of expected.hasFields ?? []) {
    expect(data).toHaveProperty(field);
  }
  if (expected.stats) {
    expect(data[0].stats).toEqual(expected.stats);
  }

  if (expected.selectNoHash) {
    let args: any;
    switch (testCase.input.route) {
      case 'children-get':
        args = mocks.prisma.childAccount.findMany.mock.calls[0]?.[0];
        break;
      case 'children-post':
        args = mocks.prisma.childAccount.create.mock.calls[0]?.[0];
        break;
      case 'children-put':
        args = mocks.prisma.childAccount.update.mock.calls[0]?.[0];
        break;
    }
    expect(args?.select).toBeDefined();
    expect(args.select).not.toHaveProperty('passwordHash');
  }
  if (expected.findFirstSelectNoHash) {
    const args = mocks.prisma.childAccount.findFirst.mock.calls[0]?.[0];
    expect(args?.select).not.toHaveProperty('passwordHash');
  }

  if (expected.keywordContains) {
    const where = mocks.prisma.question.count.mock.calls[0]?.[0]?.where;
    expect(JSON.stringify(where)).not.toContain('"tags"');
    expect(where.AND).toEqual([
      {
        OR: [
          { content: { contains: expected.keywordContains, mode: 'insensitive' } },
          {
            questionTags: {
              some: {
                tag: { name: { contains: expected.keywordContains, mode: 'insensitive' } },
              },
            },
          },
        ],
      },
    ]);
  }

  if (expected.subjectsArray) {
    expect(Array.isArray(data.subjects)).toBe(true);
  }
  for (const field of expected.subjectFields ?? []) {
    expect(data.subjects[0]).toHaveProperty(field);
  }
  if (expected.noLeak) {
    expect(serialized).not.toContain(expected.noLeak);
  }

  if (expected.noCreate) {
    expect(mocks.prisma.question.create).not.toHaveBeenCalled();
  }
  if (expected.noUpdate) {
    expect(mocks.prisma.question.update).not.toHaveBeenCalled();
  }
  if (expected.createData) {
    expect(mocks.prisma.question.create).toHaveBeenCalled();
    const dataArg = mocks.prisma.question.create.mock.calls[0]?.[0]?.data ?? {};
    for (const [field, value] of Object.entries(expected.createData)) {
      expect(dataArg[field]).toEqual(value);
    }
  }
  for (const field of expected.absentCreateFields ?? []) {
    const dataArg = mocks.prisma.question.create.mock.calls[0]?.[0]?.data ?? {};
    expect(dataArg).not.toHaveProperty(field);
  }
  if (expected.updateData) {
    expect(mocks.prisma.question.update).toHaveBeenCalled();
    const dataArg = mocks.prisma.question.update.mock.calls[0]?.[0]?.data ?? {};
    for (const [field, value] of Object.entries(expected.updateData)) {
      expect(dataArg[field]).toEqual(value);
    }
  }
  for (const field of expected.absentUpdateFields ?? []) {
    const dataArg = mocks.prisma.question.update.mock.calls[0]?.[0]?.data ?? {};
    expect(dataArg).not.toHaveProperty(field);
  }
  if (expected.practiceQuestionSelect) {
    const args = mocks.prisma.question.findMany.mock.calls[0]?.[0];
    expect(args?.select).toMatchObject(expected.practiceQuestionSelect);
    if (expected.practiceQuestionSelect.extra === true) {
      expect(data.questions[0]).toHaveProperty('extra');
    }
  }
}

describe('API 缺陷修复回归测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      configureMocks(testCase);
      const response = await invokeRoute(testCase);
      await assertCase(testCase, response);
    });
  }
});
