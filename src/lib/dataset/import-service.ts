/**
 * 数据集导入服务
 *
 * 负责许可校验、归一化、批内去重、数据库去重和分批写入。
 * 不直接依赖 Prisma，便于用假仓储做单元测试。
 */

import { assertImportAllowed } from './registry';
import type {
  DatasetAdapter,
  ImportError,
  ImportResult,
  NormalizedQuestion,
  QuestionRecordForCreate,
  QuestionRepository,
} from './types';

/** 默认写入批次大小 */
const DEFAULT_BATCH_SIZE = 50;
/** 默认导入上限 */
const DEFAULT_IMPORT_LIMIT = 200;
/** 最多保留的错误条数 */
const MAX_ERRORS = 50;
/** Question 来源值：开源数据集 */
const SOURCE_OPEN_DATASET = 'OPEN_DATASET';
/** Question 审核状态：待审核 */
const AUTH_STATUS_PENDING = 'PENDING';
/** Question 状态：草稿 */
const QUESTION_STATUS_DRAFT = 'DRAFT';

/** 导入选项 */
export interface ImportOptions {
  /** 数据集来源 ID */
  datasetSourceId: string;
  /** 数据集适配器 */
  adapter: DatasetAdapter;
  /** 原始记录数组 */
  rawRecords: unknown[];
  /** 题目归属用户 */
  userId: string;
  /** 题目归属学科 */
  subjectId: string;
  /** 仓储实现 */
  repository: QuestionRepository;
  /** 单批写入条数 */
  batchSize?: number;
  /** 本次最多导入条数 */
  limit?: number;
}

/**
 * 安全读取错误信息
 */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 数组分块
 */
function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

/**
 * 导入数据集
 */
export async function importDataset(options: ImportOptions): Promise<ImportResult> {
  const source = assertImportAllowed(options.datasetSourceId);
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const limit = Math.max(0, Math.floor(options.limit ?? DEFAULT_IMPORT_LIMIT));

  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new Error('batchSize 必须是正整数');
  }
  if (!Array.isArray(options.rawRecords)) {
    throw new Error('rawRecords 必须是数组');
  }

  const result: ImportResult = {
    scanned: options.rawRecords.length,
    normalized: 0,
    duplicates: 0,
    existing: 0,
    limited: 0,
    imported: 0,
    batches: 0,
    errors: [],
  };

  const seen = new Set<string>();
  const candidates: NormalizedQuestion[] = [];

  options.rawRecords.forEach((raw, index) => {
    if (index >= limit) {
      result.limited += 1;
      return;
    }

    try {
      const question = options.adapter.parse(raw);
      if (!question) {
        if (result.errors.length < MAX_ERRORS) {
          result.errors.push({ index, message: '记录缺少必要字段，已跳过' });
        }
        return;
      }

      if (seen.has(question.sourceKey)) {
        result.duplicates += 1;
        return;
      }
      seen.add(question.sourceKey);
      candidates.push(question);
      result.normalized += 1;
    } catch (error) {
      if (result.errors.length < MAX_ERRORS) {
        result.errors.push({ index, message: toErrorMessage(error) });
      }
    }
  });

  if (candidates.length === 0) return result;

  const existingKeys = await options.repository.findExistingSourceKeys(
    candidates.map((item) => item.sourceKey),
    options.userId
  );
  const freshCandidates = candidates.filter((item) => !existingKeys.has(item.sourceKey));
  result.existing = candidates.length - freshCandidates.length;

  if (freshCandidates.length === 0) return result;

  const importedAt = new Date().toISOString();
  const records: QuestionRecordForCreate[] = freshCandidates.map((item) => ({
    userId: options.userId,
    subjectId: options.subjectId,
    type: item.type,
    content: item.content,
    answer: item.answer,
    ...(item.analysis ? { analysis: item.analysis } : {}),
    difficulty: item.difficulty,
    source: SOURCE_OPEN_DATASET,
    authStatus: AUTH_STATUS_PENDING,
    status: QUESTION_STATUS_DRAFT,
    metadata: {
      ...item.metadata,
      datasetId: source.id,
      sourceKey: item.sourceKey,
      license: source.license,
      sourceUrl: source.sourceUrl,
      verifiedBy: 'auto',
      importedAt,
    },
  }));

  for (const batch of chunk(records, batchSize)) {
    result.batches += 1;
    try {
      result.imported += await options.repository.createMany(batch);
    } catch (error) {
      if (result.errors.length < MAX_ERRORS) {
        result.errors.push({ index: result.batches - 1, message: `批量写入失败: ${toErrorMessage(error)}` });
      }
    }
  }

  return result;
}
