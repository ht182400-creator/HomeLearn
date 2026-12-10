/**
 * RAG 索引任务队列测试
 * 案例库：tests/cases/rag-index-job.json（ID 与测试代码一一对应）
 * 覆盖入队去重、原子领取、成功/重试/终态失败、超时回收、用户隔离与 worker 编排
 */
import { describe, expect, it, vi } from 'vitest';
import rawCases from './cases/rag-index-job.json';
import {
  claimNextRagIndexJob,
  completeRagIndexJob,
  enqueueRagIndexJob,
  failRagIndexJob,
  getRagIndexJob,
  recoverStaleRagIndexJobs,
  runRagIndexWorker,
  type RagIndexJobDependencies,
  type RagIndexJobRow,
} from '@/lib/rag/index-jobs';
import type { RagLogSink } from '@/lib/rag/logger';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

/** 单测固定当前时间 */
const BASE_NOW = new Date('2026-12-09T12:00:00.000Z');
/** worker 空轮询测试等待时长 */
const ZERO_DELAY_MS = 0;
/** 超时阈值在测试中的固定毫秒数 */
const STALE_TIMEOUT_MS = 5 * 60 * 1000;

const cases = rawCases as TestCase[];

/**
 * 将 JSON 案例中的任务行转换为运行时结构
 */
function toJob(input: Record<string, any> = {}): RagIndexJobRow {
  const now = new Date(input.now ?? BASE_NOW);
  const userId = input.userId ?? 'parent-1';
  return {
    id: input.id ?? 'job-1',
    userId,
    activeKey: input.activeKey ?? `rag-index:${userId}`,
    status: input.status ?? 'QUEUED',
    limit: input.limit ?? 50,
    attempts: input.attempts ?? 0,
    maxAttempts: input.maxAttempts ?? 3,
    scanned: input.scanned ?? 0,
    indexed: input.indexed ?? 0,
    skipped: input.skipped ?? 0,
    failed: input.failed ?? 0,
    lastError: input.lastError ?? null,
    runAt: new Date(input.runAt ?? now),
    lockedAt: input.lockedAt ? new Date(input.lockedAt) : null,
    lockedBy: input.lockedBy ?? null,
    startedAt: input.startedAt ? new Date(input.startedAt) : null,
    finishedAt: input.finishedAt ? new Date(input.finishedAt) : null,
    createdAt: new Date(input.createdAt ?? now),
    updatedAt: new Date(input.updatedAt ?? now),
  };
}

/**
 * 构造内存版 Prisma 客户端，支持事务领取与状态更新
 */
function makeFakeClient(initialJobs: RagIndexJobRow[], now: () => Date) {
  const jobs = [...initialJobs];
  const applyUpdate = (row: RagIndexJobRow, data: Record<string, any>) => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && 'increment' in value) {
        (row as any)[key] = (row as any)[key] + (value as { increment: number }).increment;
      } else {
        (row as any)[key] = value;
      }
    }
    row.updatedAt = now();
  };

  const ragIndexJob = {
    findUnique: vi.fn(async ({ where }: any) =>
      jobs.find((job) => job.activeKey === where.activeKey) ?? null),
    create: vi.fn(async ({ data }: any) => {
      const row = toJob({ ...data, id: `job-${jobs.length + 1}` });
      jobs.push(row);
      return row;
    }),
    findFirst: vi.fn(async ({ where }: any) =>
      jobs.find((job) => job.id === where.id && (!where.userId || job.userId === where.userId)) ?? null),
    findMany: vi.fn(async ({ where }: any) => jobs.filter((job) => {
      if (where.status && job.status !== where.status) return false;
      if (where.lockedAt?.lt && !(job.lockedAt && job.lockedAt < where.lockedAt.lt)) return false;
      return true;
    })),
    update: vi.fn(async ({ where, data }: any) => {
      const row = jobs.find((job) => job.id === where.id);
      if (!row) throw new Error('job not found');
      applyUpdate(row, data);
      return row;
    }),
  };

  const tx = {
    ragIndexJob,
    $queryRaw: vi.fn(async () => {
      const current = now();
      const staleBefore = new Date(current.getTime() - STALE_TIMEOUT_MS);
      const target = jobs.find((job) =>
        job.status === 'QUEUED'
        && job.runAt <= current
        && (!job.lockedAt || job.lockedAt < staleBefore));
      return target ? [{ id: target.id }] : [];
    }),
  };
  const client = {
    ragIndexJob,
    $transaction: vi.fn(async (callback: (value: typeof tx) => unknown) => callback(tx)),
  };
  return { client, jobs };
}

/**
 * 按案例构造依赖与日志 sink
 */
function makeContext(testCase: TestCase) {
  const now = () => new Date(testCase.input.now ?? BASE_NOW);
  const { client, jobs } = makeFakeClient(
    (testCase.input.jobs ?? []).map((job: Record<string, any>) => toJob(job)),
    now
  );
  const logSink: RagLogSink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const result = testCase.input.result ?? { scanned: 0, indexed: 0, skipped: 0, failed: 0 };
  const runIndex = vi.fn(async () => result);
  if (testCase.input.runThrows) {
    runIndex.mockRejectedValueOnce(new TypeError('offline'));
  }
  const deps: RagIndexJobDependencies = {
    client: client as any,
    runIndex: runIndex as any,
    now,
    workerId: testCase.input.workerId ?? 'worker-1',
    logSink,
    requestId: 'req-1',
  };
  return { deps, jobs, runIndex, logSink };
}

/**
 * 断言日期字段
 */
function expectDate(actual: Date | null | undefined, expected: string | null): void {
  expect(actual?.toISOString() ?? null).toBe(expected);
}

describe('RAG 索引任务队列', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { deps, jobs, runIndex } = makeContext(testCase);
      const expected = testCase.expected;

      switch (testCase.id) {
        case 'IDX-JOB-001': {
          const task = await enqueueRagIndexJob(testCase.input.userId, testCase.input.limit, deps);
          expect(task.status).toBe(expected.status);
          expect(task.limit).toBe(expected.limit);
          expect(task.attempts).toBe(expected.attempts);
          expect(jobs).toHaveLength(expected.jobCount);
          break;
        }
        case 'IDX-JOB-002': {
          const task = await enqueueRagIndexJob(testCase.input.userId, testCase.input.limit, deps);
          expect(task.taskId).toBe(expected.taskId);
          expect(jobs).toHaveLength(expected.jobCount);
          break;
        }
        case 'IDX-JOB-003': {
          const job = await claimNextRagIndexJob(testCase.input.workerId, deps);
          expect(job?.status).toBe(expected.status);
          expect(job?.attempts).toBe(expected.attempts);
          expect(job?.lockedBy).toBe(expected.lockedBy);
          break;
        }
        case 'IDX-JOB-004': {
          await completeRagIndexJob('job-1', testCase.input.result, deps);
          expect(jobs[0].status).toBe(expected.status);
          expect(jobs[0].indexed).toBe(expected.indexed);
          expect(jobs[0].activeKey).toBe(expected.activeKey);
          expectDate(jobs[0].finishedAt, expected.finishedAt);
          break;
        }
        case 'IDX-JOB-005': {
          await failRagIndexJob(jobs[0], new TypeError('offline'), deps);
          expect(jobs[0].status).toBe(expected.status);
          expectDate(jobs[0].runAt, expected.runAt);
          expect(jobs[0].lastError).toBe(expected.lastError);
          expect(jobs[0].lockedAt).toBe(expected.lockedAt);
          break;
        }
        case 'IDX-JOB-006': {
          await failRagIndexJob(jobs[0], new TypeError('offline'), deps);
          expect(jobs[0].status).toBe(expected.status);
          expect(jobs[0].activeKey).toBe(expected.activeKey);
          expectDate(jobs[0].finishedAt, expected.finishedAt);
          break;
        }
        case 'IDX-JOB-007': {
          const recovered = await recoverStaleRagIndexJobs(deps);
          expect(recovered).toBe(expected.recovered);
          expect(jobs[0].status).toBe(expected.status);
          expect(jobs[0].lockedAt).toBe(expected.lockedAt);
          break;
        }
        case 'IDX-JOB-008': {
          const task = await getRagIndexJob(testCase.input.userId, testCase.input.taskId, deps);
          expect(task).toBe(expected.task);
          break;
        }
        case 'IDX-JOB-009':
        case 'IDX-JOB-010': {
          const processed = await runRagIndexWorker({
            ...deps,
            maxJobs: 1,
            maxIdlePolls: 1,
            pollMs: ZERO_DELAY_MS,
          });
          expect(processed).toBe(expected.processed);
          expect(jobs[0].status).toBe(expected.status);
          expect(jobs[0].attempts).toBe(expected.attempts ?? jobs[0].attempts);
          expect(jobs[0].indexed).toBe(expected.indexed ?? jobs[0].indexed);
          expect(jobs[0].lastError).toBe(expected.lastError ?? jobs[0].lastError);
          expect(runIndex).toHaveBeenCalledTimes(expected.workerCalls ?? 1);
          break;
        }
        default:
          throw new Error(`未处理的测试案例：${testCase.id}`);
      }
    });
  }
});
