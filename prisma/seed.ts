/**
 * 开源题库 seed 入口
 *
 * 用法：
 *   npm run db:import:tal -- <数据集文件路径>
 *   npm run db:import -- --dataset CMATH <数据集文件路径>
 *   npm run db:import -- --dataset APE210K <数据集文件路径>（仅内部评测，正式导入会被许可校验拒绝）
 * 或设置 IMPORT_DATASET_ID + DATASET_PATH 环境变量后执行 npm run db:import。
 *
 * 支持 JSON 数组或 JSONL 文件；默认数据集为 TAL-SCQ5K-CN，保持旧命令兼容。
 */

import { readFile } from 'fs/promises';
import { loadEnvConfig } from '@next/env';
import prisma from '../src/lib/db';
import { ape210kAdapter } from '../src/lib/dataset/adapters/ape210k';
import { cmathAdapter } from '../src/lib/dataset/adapters/cmath';
import { talScq5kCnAdapter } from '../src/lib/dataset/adapters/tal-scq5k';
import { parseDatasetFile } from '../src/lib/dataset/file-loader';
import { importDataset } from '../src/lib/dataset/import-service';
import { prismaQuestionRepository } from '../src/lib/dataset/prisma-repository';
import type { DatasetAdapter } from '../src/lib/dataset/types';

loadEnvConfig(process.cwd());

/** 默认导入上限 */
const DEFAULT_IMPORT_LIMIT = 200;
/** 默认批次大小 */
const DEFAULT_BATCH_SIZE = 50;
/** 数学学科代码 */
const MATH_SUBJECT_CODE = 'MATH';
/** TAL 数据集 ID */
const DATASET_TAL = 'TAL_SCQ5K_CN';
/** Ape210K 数据集 ID */
const DATASET_APE210K = 'APE210K';
/** CMATH 数据集 ID */
const DATASET_CMATH = 'CMATH';
/** 默认数据集 ID */
const DEFAULT_DATASET_ID = DATASET_TAL;
/** 命令行数据集参数名 */
const DATASET_ARG = 'dataset';
/** 数据集环境变量名 */
const DATASET_ENV = 'IMPORT_DATASET_ID';
/** 通用路径环境变量名 */
const PATH_ENV = 'DATASET_PATH';
/** TAL 兼容路径环境变量名 */
const TAL_PATH_ENV = 'TAL_SCQ5K_PATH';
/** 最多打印的错误条数 */
const MAX_LOG_ERRORS = 10;

/** 数据集 ID 到适配器的映射 */
const DATASET_ADAPTERS: Record<string, DatasetAdapter> = {
  [DATASET_TAL]: talScq5kCnAdapter,
  [DATASET_APE210K]: ape210kAdapter,
  [DATASET_CMATH]: cmathAdapter,
};

/**
 * 从环境变量读取正整数
 */
function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * 读取命令行具名参数
 */
function readArg(args: string[], name: string): string | undefined {
  const flag = `--${name}`;
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

/**
 * 解析数据集 ID 与文件路径，兼容旧版 TAL 调用方式
 */
function readCliOptions(args: string[]): { datasetId: string; filePath?: string } {
  const datasetId = readArg(args, DATASET_ARG) || process.env[DATASET_ENV] || DEFAULT_DATASET_ID;
  const dataFlag = `--${DATASET_ARG}`;
  const positional = args.filter(
    (arg, index) => !arg.startsWith('--') && args[index - 1] !== dataFlag
  );
  const legacyPath = datasetId === DATASET_TAL ? process.env[TAL_PATH_ENV] : undefined;
  return {
    datasetId,
    filePath: positional[0] || process.env[PATH_ENV] || legacyPath,
  };
}

/**
 * 按数据集 ID 获取适配器
 */
function resolveAdapter(datasetId: string): DatasetAdapter {
  const adapter = DATASET_ADAPTERS[datasetId];
  if (!adapter) {
    throw new Error(`未知数据集来源: ${datasetId}`);
  }
  return adapter;
}

/**
 * 读取 JSON 或 JSONL 数据集文件
 */
async function loadRecords(filePath: string): Promise<unknown[]> {
  const content = await readFile(filePath, 'utf8');
  return parseDatasetFile(filePath, content);
}

/**
 * 主流程
 */
async function main(): Promise<void> {
  const { datasetId, filePath } = readCliOptions(process.argv.slice(2));
  if (!filePath) {
    throw new Error(`请提供数据集文件路径，或设置 ${PATH_ENV} 环境变量`);
  }

  const adapter = resolveAdapter(datasetId);
  const subject = await prisma.subject.findUnique({ where: { code: MATH_SUBJECT_CODE } });
  if (!subject) {
    throw new Error(`未找到学科代码 ${MATH_SUBJECT_CODE}，请先在数据库中创建数学学科`);
  }

  const email = process.env.SEED_USER_EMAIL;
  const user = email
    ? await prisma.user.findUnique({ where: { email } })
    : await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!user) {
    throw new Error('未找到归属用户，请设置 SEED_USER_EMAIL 或先创建一个用户');
  }

  const rawRecords = await loadRecords(filePath);
  const result = await importDataset({
    datasetSourceId: datasetId,
    adapter,
    rawRecords,
    userId: user.id,
    subjectId: subject.id,
    repository: prismaQuestionRepository,
    batchSize: readPositiveInt('IMPORT_BATCH_SIZE', DEFAULT_BATCH_SIZE),
    limit: readPositiveInt('IMPORT_LIMIT', DEFAULT_IMPORT_LIMIT),
  });

  console.info(
    `[dataset-import] dataset=${datasetId} scanned=${result.scanned} normalized=${result.normalized} imported=${result.imported} duplicates=${result.duplicates} existing=${result.existing} errors=${result.errors.length}`
  );
  for (const error of result.errors.slice(0, MAX_LOG_ERRORS)) {
    console.warn(`[dataset-import] index=${error.index} ${error.message}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error('[dataset-import] 导入失败:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
