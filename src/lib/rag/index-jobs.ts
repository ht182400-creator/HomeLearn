/**
 * RAG 向量索引任务队列
 *
 * 以数据库表持久化任务状态，支持原子领取、失败退避重试、超时回收与用户级去重。
 * 只记录可观测性字段，不把题干、答案或用户 ID 写入日志。
 */

import prisma from '@/lib/db';
import {
  DEFAULT_RAG_INDEX_MAX_ATTEMPTS,
  RAG_INDEX_JOB_ACTIVE_PREFIX,
  RAG_INDEX_JOB_STALE_TIMEOUT_MS,
  RAG_INDEX_RETRY_BASE_DELAY_MS,
  RAG_INDEX_WORKER_MAX_IDLE_POLLS,
  RAG_INDEX_WORKER_MAX_JOBS,
  RAG_INDEX_WORKER_POLL_MS,
} from './config';
import {
  createRagRequestId,
  RAG_FALLBACK_REASON,
  RAG_LOG_EVENT,
  writeRagLog,
  type RagLogSink,
} from './logger';
import { indexRagEmbeddings, type RagIndexResult } from './service';

/** 索引任务状态 */
export const RAG_INDEX_JOB_STATUS = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
} as const;

/** 索引任务状态类型 */
export type RagIndexJobStatus = (typeof RAG_INDEX_JOB_STATUS)[keyof typeof RAG_INDEX_JOB_STATUS];

/** 任务表最小行结构，便于测试注入假数据 */
export interface RagIndexJobRow {
  id: string;
  userId: string;
  activeKey: string | null;
  status: string;
  limit: number;
  attempts: number;
  maxAttempts: number;
  scanned: number;
  indexed: number;
  skipped: number;
  failed: number;
  lastError: string | null;
  runAt: Date;
  lockedAt: Date | null;
  lockedBy: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 对外返回的任务视图 */
export interface RagIndexJobView {
  taskId: string;
  status: RagIndexJobStatus;
  limit: number;
  attempts: number;
  maxAttempts: number;
  scanned: number;
  indexed: number;
  skipped: number;
  failed: number;
  lastError: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

/** 可注入依赖，便于单元测试替换数据库与索引执行器 */
export interface RagIndexJobDependencies {
  client?: typeof prisma;
  runIndex?: typeof indexRagEmbeddings;
  now?: () => Date;
  workerId?: string;
  logSink?: RagLogSink;
  requestId?: string;
}

/** Worker 运行参数 */
export interface RagIndexWorkerOptions extends RagIndexJobDependencies {
  maxJobs?: number;
  maxIdlePolls?: number;
  pollMs?: number;
}

/** 结构化日志公共字段 */
interface JobLogFields {
  [key: string]: unknown;
  requestId: string;
  jobId?: string;
  status?: string;
  limit?: number;
  attempts?: number;
  durationMs?: number;
  errorName?: string;
  reason?: string;
  scanned?: number;
  indexed?: number;
  skipped?: number;
  failed?: number;
}

/** 默认 Prisma 客户端 */
function getClient(deps: RagIndexJobDependencies): typeof prisma {
  return deps.client ?? prisma;
}

/** 生成请求关联 ID */
function getRequestId(deps: RagIndexJobDependencies): string {
  return deps.requestId ?? createRagRequestId();
}

/** 构造用户级活动任务键；仅用于数据库唯一约束，不进入日志 */
export function buildRagIndexActiveKey(userId: string): string {
  return `${RAG_INDEX_JOB_ACTIVE_PREFIX}:${userId}`;
}

/** 将任务行转换为对外视图 */
export function toRagIndexJobView(row: RagIndexJobRow): RagIndexJobView {
  return {
    taskId: row.id,
    status: row.status as RagIndexJobStatus,
    limit: row.limit,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    scanned: row.scanned,
    indexed: row.indexed,
    skipped: row.skipped,
    failed: row.failed,
    lastError: row.lastError,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
  };
}

/** 从异常中提取安全错误名，避免正文进入日志或数据库 */
function safeErrorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

/** 等待指定毫秒数 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 提交索引任务；同一用户已有活动任务时直接返回原任务
 *
 * @param userId 家长用户 ID
 * @param limit 本次最多扫描题数
 * @param deps 可注入依赖
 */
export async function enqueueRagIndexJob(
  userId: string,
  limit: number,
  deps: RagIndexJobDependencies = {}
): Promise<RagIndexJobView> {
  const client = getClient(deps);
  const requestId = getRequestId(deps);
  const startedAt = (deps.now ?? (() => new Date()))().getTime();
  const activeKey = buildRagIndexActiveKey(userId);

  try {
    const existing = await client.ragIndexJob.findUnique({ where: { activeKey } });
    if (existing) return toRagIndexJobView(existing as RagIndexJobRow);

    let created: RagIndexJobRow;
    try {
      created = await client.ragIndexJob.create({
        data: {
          userId,
          activeKey,
          status: RAG_INDEX_JOB_STATUS.QUEUED,
          limit,
          runAt: deps.now?.() ?? new Date(),
        },
      }) as RagIndexJobRow;
    } catch (error) {
      // 并发提交时唯一键冲突属于可恢复场景，回查已存在任务即可
      const conflicted = await client.ragIndexJob.findUnique({ where: { activeKey } });
      if (conflicted) return toRagIndexJobView(conflicted as RagIndexJobRow);
      throw error;
    }

    const fields: JobLogFields = {
      requestId,
      jobId: created.id,
      status: created.status,
      limit,
      durationMs: (deps.now ?? (() => new Date()))().getTime() - startedAt,
    };
    writeRagLog('INFO', RAG_LOG_EVENT.INDEX_JOB_ENQUEUED, fields, deps.logSink);
    return toRagIndexJobView(created);
  } catch (error) {
    writeRagLog('ERROR', RAG_LOG_EVENT.INDEX_JOB_FAILED, {
      requestId,
      reason: 'enqueue_failed',
      errorName: safeErrorName(error),
      durationMs: (deps.now ?? (() => new Date()))().getTime() - startedAt,
    }, deps.logSink);
    throw error;
  }
}

/**
 * 原子领取一个到期任务
 *
 * @param workerId 当前 worker 标识
 * @param deps 可注入依赖
 */
export async function claimNextRagIndexJob(
  workerId: string,
  deps: RagIndexJobDependencies = {}
): Promise<RagIndexJobRow | null> {
  const client = getClient(deps);
  const now = deps.now?.() ?? new Date();
  const staleBefore = new Date(now.getTime() - RAG_INDEX_JOB_STALE_TIMEOUT_MS);

  return client.$transaction(async (tx) => {
    // 行锁 + SKIP LOCKED 保证并发 worker 不会领取同一任务
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "rag_index_jobs"
      WHERE "status" = ${RAG_INDEX_JOB_STATUS.QUEUED}
        AND "runAt" <= ${now}
        AND ("lockedAt" IS NULL OR "lockedAt" < ${staleBefore})
      ORDER BY "runAt" ASC, "createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
    const target = rows[0];
    if (!target) return null;

    return await tx.ragIndexJob.update({
      where: { id: target.id },
      data: {
        status: RAG_INDEX_JOB_STATUS.RUNNING,
        attempts: { increment: 1 },
        lockedAt: now,
        lockedBy: workerId,
        startedAt: now,
      },
    }) as RagIndexJobRow;
  });
}

/**
 * 标记任务成功并释放活动任务键
 *
 * @param jobId 任务 ID
 * @param result 索引执行结果
 * @param deps 可注入依赖
 */
export async function completeRagIndexJob(
  jobId: string,
  result: RagIndexResult,
  deps: RagIndexJobDependencies = {}
): Promise<void> {
  const client = getClient(deps);
  const now = deps.now?.() ?? new Date();
  await client.ragIndexJob.update({
    where: { id: jobId },
    data: {
      status: RAG_INDEX_JOB_STATUS.SUCCEEDED,
      ...result,
      lastError: null,
      activeKey: null,
      lockedAt: null,
      lockedBy: null,
      finishedAt: now,
    },
  });
  writeRagLog('INFO', RAG_LOG_EVENT.INDEX_JOB_COMPLETED, {
    requestId: getRequestId(deps),
    jobId,
    status: RAG_INDEX_JOB_STATUS.SUCCEEDED,
    ...result,
  }, deps.logSink);
}

/**
 * 失败后按指数退避重排任务，达到上限则终态失败
 *
 * @param job 已领取的任务行
 * @param error 执行异常
 * @param deps 可注入依赖
 */
export async function failRagIndexJob(
  job: RagIndexJobRow,
  error: unknown,
  deps: RagIndexJobDependencies = {}
): Promise<void> {
  const client = getClient(deps);
  const now = deps.now?.() ?? new Date();
  const errorName = safeErrorName(error);
  const isTerminal = job.attempts >= job.maxAttempts;
  const backoffMs = RAG_INDEX_RETRY_BASE_DELAY_MS * (2 ** Math.max(0, job.attempts - 1));

  await client.ragIndexJob.update({
    where: { id: job.id },
    data: isTerminal
      ? {
          status: RAG_INDEX_JOB_STATUS.FAILED,
          lastError: errorName,
          activeKey: null,
          lockedAt: null,
          lockedBy: null,
          finishedAt: now,
        }
      : {
          status: RAG_INDEX_JOB_STATUS.QUEUED,
          lastError: errorName,
          runAt: new Date(now.getTime() + backoffMs),
          lockedAt: null,
          lockedBy: null,
          startedAt: null,
        },
  });

  writeRagLog('WARN', isTerminal ? RAG_LOG_EVENT.INDEX_JOB_FAILED : RAG_LOG_EVENT.INDEX_JOB_RETRIED, {
    requestId: getRequestId(deps),
    jobId: job.id,
    status: isTerminal ? RAG_INDEX_JOB_STATUS.FAILED : RAG_INDEX_JOB_STATUS.QUEUED,
    attempts: job.attempts,
    errorName,
    reason: isTerminal ? 'max_attempts_reached' : RAG_FALLBACK_REASON.INDEX_JOB_RETRY,
  }, deps.logSink);
}

/**
 * 回收超时仍未结束的任务，避免 worker 崩溃后永久占用 activeKey
 *
 * @param deps 可注入依赖
 * @returns 回收任务数
 */
export async function recoverStaleRagIndexJobs(
  deps: RagIndexJobDependencies = {}
): Promise<number> {
  const client = getClient(deps);
  const now = deps.now?.() ?? new Date();
  const staleBefore = new Date(now.getTime() - RAG_INDEX_JOB_STALE_TIMEOUT_MS);
  const staleJobs = await client.ragIndexJob.findMany({
    where: {
      status: RAG_INDEX_JOB_STATUS.RUNNING,
      lockedAt: { lt: staleBefore },
    },
  }) as RagIndexJobRow[];

  for (const job of staleJobs) {
    const isTerminal = job.attempts >= job.maxAttempts;
    await client.ragIndexJob.update({
      where: { id: job.id },
      data: isTerminal
        ? {
            status: RAG_INDEX_JOB_STATUS.FAILED,
            lastError: 'stale_timeout',
            activeKey: null,
            lockedAt: null,
            lockedBy: null,
            finishedAt: now,
          }
        : {
            status: RAG_INDEX_JOB_STATUS.QUEUED,
            runAt: now,
            lockedAt: null,
            lockedBy: null,
            startedAt: null,
          },
    });
    writeRagLog('WARN', RAG_LOG_EVENT.INDEX_JOB_STALE_RECOVERED, {
      requestId: getRequestId(deps),
      jobId: job.id,
      status: isTerminal ? RAG_INDEX_JOB_STATUS.FAILED : RAG_INDEX_JOB_STATUS.QUEUED,
      attempts: job.attempts,
      reason: 'stale_timeout',
    }, deps.logSink);
  }
  return staleJobs.length;
}

/**
 * 查询当前用户的任务状态
 *
 * @param userId 家长用户 ID
 * @param taskId 任务 ID
 * @param deps 可注入依赖
 */
export async function getRagIndexJob(
  userId: string,
  taskId: string,
  deps: RagIndexJobDependencies = {}
): Promise<RagIndexJobView | null> {
  const row = await getClient(deps).ragIndexJob.findFirst({
    where: { id: taskId, userId },
  });
  return row ? toRagIndexJobView(row as RagIndexJobRow) : null;
}

/**
 * 执行单个已领取任务
 *
 * @param job 任务行
 * @param deps 可注入依赖
 */
export async function executeRagIndexJob(
  job: RagIndexJobRow,
  deps: RagIndexJobDependencies = {}
): Promise<void> {
  const runIndex = deps.runIndex ?? indexRagEmbeddings;
  const result = await runIndex(job.userId, job.limit, {
    source: 'rag-index-worker',
    requestId: getRequestId(deps),
  });
  await completeRagIndexJob(job.id, result, deps);
}

/**
 * 运行一轮任务 worker：先回收超时任务，再领取并执行到期任务
 *
 * @param options worker 参数与可注入依赖
 * @returns 本轮处理任务数
 */
export async function runRagIndexWorker(
  options: RagIndexWorkerOptions = {}
): Promise<number> {
  const deps: RagIndexJobDependencies = {
    client: options.client,
    runIndex: options.runIndex,
    now: options.now,
    workerId: options.workerId,
    logSink: options.logSink,
    requestId: options.requestId,
  };
  const workerId = options.workerId ?? `worker-${process.pid}`;
  const maxJobs = options.maxJobs ?? RAG_INDEX_WORKER_MAX_JOBS;
  const maxIdlePolls = options.maxIdlePolls ?? RAG_INDEX_WORKER_MAX_IDLE_POLLS;
  const pollMs = options.pollMs ?? RAG_INDEX_WORKER_POLL_MS;

  await recoverStaleRagIndexJobs(deps);
  let processed = 0;
  let idlePolls = 0;

  while (processed < maxJobs && idlePolls < maxIdlePolls) {
    const job = await claimNextRagIndexJob(workerId, deps);
    if (!job) {
      idlePolls += 1;
      if (idlePolls < maxIdlePolls) await delay(pollMs);
      continue;
    }
    idlePolls = 0;
    writeRagLog('INFO', RAG_LOG_EVENT.INDEX_JOB_CLAIMED, {
      requestId: getRequestId(deps),
      jobId: job.id,
      status: job.status,
      attempts: job.attempts,
    }, deps.logSink);
    try {
      await executeRagIndexJob(job, deps);
    } catch (error) {
      await failRagIndexJob(job, error, deps);
    }
    processed += 1;
  }
  return processed;
}

/** 当前进程是否已有 worker 在运行，避免重复调度 */
let workerActive = false;

/**
 * 在常驻 Node 进程中触发一轮后台 worker；失败只记录日志，不阻断请求
 *
 * @param options worker 参数与可注入依赖
 */
export function scheduleRagIndexWorker(
  options: RagIndexWorkerOptions = {}
): void {
  if (workerActive) return;
  workerActive = true;
  void runRagIndexWorker(options)
    .catch((error) => {
      writeRagLog('ERROR', RAG_LOG_EVENT.INDEX_JOB_FAILED, {
        requestId: getRequestId(options),
        reason: 'worker_failed',
        errorName: safeErrorName(error),
      }, options.logSink);
    })
    .finally(() => {
      workerActive = false;
    });
}
