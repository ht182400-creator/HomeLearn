-- 为 QuestionSource 枚举增加开源数据集来源
-- 对应 prisma/schema.prisma 中的 OPEN_DATASET
ALTER TYPE "QuestionSource" ADD VALUE IF NOT EXISTS 'OPEN_DATASET';
