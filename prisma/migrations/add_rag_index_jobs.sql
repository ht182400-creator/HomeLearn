-- HomeLearn 阶段5：RAG 向量索引异步任务表
-- 说明：现有数据库未纳入 Prisma Migrate 管理，本脚本可重复执行。

CREATE TABLE IF NOT EXISTS "rag_index_jobs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "activeKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "limit" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "scanned" INTEGER NOT NULL DEFAULT 0,
    "indexed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "rag_index_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rag_index_jobs_activeKey_key" UNIQUE ("activeKey"),
    CONSTRAINT "rag_index_jobs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "rag_index_jobs_userId_createdAt_idx" ON "rag_index_jobs"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "rag_index_jobs_status_runAt_idx" ON "rag_index_jobs"("status", "runAt");
