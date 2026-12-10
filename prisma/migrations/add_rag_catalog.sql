-- HomeLearn 阶段5：教材版本、校内考点与 RAG 向量表
-- 说明：现有数据库未纳入 Prisma Migrate 管理，本脚本可重复执行。

CREATE TABLE IF NOT EXISTS "textbook_editions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publisher" TEXT,
    "edition" TEXT,
    "grade" "Grade",
    "code" TEXT NOT NULL,
    "description" TEXT,
    "metadata" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "textbook_editions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "textbook_editions_userId_code_key" UNIQUE ("userId", "code"),
    CONSTRAINT "textbook_editions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "textbook_editions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "school_key_points" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "editionId" TEXT,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "keywords" TEXT[],
    "metadata" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "school_key_points_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "school_key_points_userId_code_key" UNIQUE ("userId", "code"),
    CONSTRAINT "school_key_points_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "school_key_points_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "school_key_points_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "textbook_editions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "school_key_points_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "school_key_points"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "question_textbook_editions" (
    "questionId" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "chapter" TEXT,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    CONSTRAINT "question_textbook_editions_pkey" PRIMARY KEY ("questionId", "editionId"),
    CONSTRAINT "question_textbook_editions_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "question_textbook_editions_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "textbook_editions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "question_key_points" (
    "questionId" TEXT NOT NULL,
    "keyPointId" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    CONSTRAINT "question_key_points_pkey" PRIMARY KEY ("questionId", "keyPointId"),
    CONSTRAINT "question_key_points_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "question_key_points_keyPointId_fkey" FOREIGN KEY ("keyPointId") REFERENCES "school_key_points"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "question_embeddings" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "embedding" JSONB NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "question_embeddings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "question_embeddings_questionId_provider_model_key" UNIQUE ("questionId", "provider", "model"),
    CONSTRAINT "question_embeddings_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "textbook_editions_subjectId_idx" ON "textbook_editions"("subjectId");
CREATE INDEX IF NOT EXISTS "textbook_editions_grade_idx" ON "textbook_editions"("grade");
CREATE INDEX IF NOT EXISTS "school_key_points_subjectId_idx" ON "school_key_points"("subjectId");
CREATE INDEX IF NOT EXISTS "school_key_points_editionId_idx" ON "school_key_points"("editionId");
CREATE INDEX IF NOT EXISTS "school_key_points_parentId_idx" ON "school_key_points"("parentId");
CREATE INDEX IF NOT EXISTS "question_textbook_editions_editionId_idx" ON "question_textbook_editions"("editionId");
CREATE INDEX IF NOT EXISTS "question_key_points_keyPointId_idx" ON "question_key_points"("keyPointId");
CREATE INDEX IF NOT EXISTS "question_embeddings_questionId_idx" ON "question_embeddings"("questionId");
