/**
 * 数据库读写集成验证
 *
 * 案例库：tests/cases/db-import-integration.json（ID 与检查步骤一一对应）
 * 用法：TAL_SCQ5K_PATH=<TAL 中文训练集路径> npm run db:verify:import
 *
 * 覆盖：导入数量、题目字段、metadata、Ape210K 未写库、TAL 重跑幂等、AI 解析写入与版本留痕。
 */

import { readFile } from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import { loadEnvConfig } from '@next/env';
import prisma from '../src/lib/db';
import type { NormalizedQuestion } from '../src/lib/dataset/types';
import { generateAnalysis } from '../src/lib/solution/analysis-generator';
import { applyGeneratedAnalysis } from '../src/lib/solution/analysis-store';

loadEnvConfig(process.cwd());

/** 案例库相对路径 */
const CASE_FILE = path.join(process.cwd(), 'tests/cases/db-import-integration.json');
/** 导入命令的限额环境变量 */
const IMPORT_LIMIT = '200';
/** 导入命令的批次大小环境变量 */
const IMPORT_BATCH_SIZE = '50';
/** TAL 数据集 ID */
const DATASET_TAL = 'TAL_SCQ5K_CN';
/** 数据集 ID 的 metadata 路径 */
const DATASET_ID_PATH = ['datasetId'];
/** sourceKey 的 metadata 路径 */
const SOURCE_KEY_PATH = ['sourceKey'];
/** npm CLI 相对 node 可执行文件的路径 */
const NPM_CLI_RELATIVE_PATH = path.join('node_modules', 'npm', 'bin', 'npm-cli.js');

interface DbVerifyCase {
  id: string;
  description: string;
  input: {
    datasetId?: string;
    sourceKey?: string;
    minCount?: number;
    count?: number;
    rerun?: boolean;
    analysisApply?: boolean;
  };
  expected: Record<string, unknown>;
}

/**
 * 读取字符串期望值
 */
function expectString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * 读取数字期望值
 */
function expectNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/**
 * 读取布尔期望值
 */
function expectBoolean(value: unknown): boolean {
  return typeof value === 'boolean' ? value : false;
}

/**
 * 读取可空 Json 字段的文本表示
 */
function readText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

/**
 * 读取案例库
 */
async function loadCases(): Promise<DbVerifyCase[]> {
  const content = await readFile(CASE_FILE, 'utf8');
  return JSON.parse(content) as DbVerifyCase[];
}

/**
 * 按 datasetId 统计题目数
 */
async function countByDataset(datasetId: string): Promise<number> {
  return prisma.question.count({
    where: { metadata: { path: DATASET_ID_PATH, equals: datasetId } },
  });
}

/**
 * 校验单条题目的字段与 metadata
 */
async function verifyQuestionFields(testCase: DbVerifyCase): Promise<void> {
  const sourceKey = expectString(testCase.input.sourceKey);
  const record = await prisma.question.findFirst({
    where: { metadata: { path: SOURCE_KEY_PATH, equals: sourceKey } },
    select: {
      source: true,
      status: true,
      authStatus: true,
      type: true,
      content: true,
      answer: true,
      difficulty: true,
      metadata: true,
    },
  });

  if (!record) {
    throw new Error(`${testCase.id} 未通过：未找到 sourceKey=${sourceKey} 的题目`);
  }

  const metadata =
    record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
      ? (record.metadata as Record<string, unknown>)
      : {};
  const expected = testCase.expected;
  const checks: Array<[string, string, string]> = [
    ['source', String(record.source), expectString(expected.source)],
    ['status', String(record.status), expectString(expected.status)],
    ['authStatus', String(record.authStatus), expectString(expected.authStatus)],
    ['type', String(record.type), expectString(expected.type)],
    ['license', String(metadata.license ?? ''), expectString(expected.license)],
  ];

  for (const [field, actual, wanted] of checks) {
    if (actual !== wanted) {
      throw new Error(`${testCase.id} 未通过：${field} 期望 ${wanted}，实际 ${actual}`);
    }
  }

  if (expectString(expected.contentContains)) {
    if (!readText(record.content).includes(expectString(expected.contentContains))) {
      throw new Error(`${testCase.id} 未通过：content 缺少 ${expectString(expected.contentContains)}`);
    }
  }
  if (expectString(expected.answerContains)) {
    if (!readText(record.answer).includes(expectString(expected.answerContains))) {
      throw new Error(`${testCase.id} 未通过：answer 缺少 ${expectString(expected.answerContains)}`);
    }
  }
  for (const field of ['grade', 'reasoningStep', 'numDigits']) {
    if (expected[field] !== undefined && Number(metadata[field]) !== expectNumber(expected[field])) {
      throw new Error(`${testCase.id} 未通过：metadata.${field} 与期望不一致`);
    }
  }
}

/**
 * 校验导入数量
 */
async function verifyCount(testCase: DbVerifyCase): Promise<void> {
  const datasetId = expectString(testCase.input.datasetId);
  const actual = await countByDataset(datasetId);
  const minCount = testCase.input.minCount;
  const exactCount = testCase.input.count;

  if (minCount !== undefined && actual < minCount) {
    throw new Error(`${testCase.id} 未通过：${datasetId} 数量 ${actual} < ${minCount}`);
  }
  if (exactCount !== undefined && actual !== exactCount) {
    throw new Error(`${testCase.id} 未通过：${datasetId} 数量期望 ${exactCount}，实际 ${actual}`);
  }
}

/**
 * 重跑 TAL 导入，验证幂等去重
 */
function verifyRerun(testCase: DbVerifyCase): void {
  const dataPath = process.env.TAL_SCQ5K_PATH;
  if (!dataPath) {
    throw new Error(`${testCase.id} 未通过：请先设置 TAL_SCQ5K_PATH`);
  }

  const npmCliPath = path.join(path.dirname(process.execPath), NPM_CLI_RELATIVE_PATH);
  const result = spawnSync(
    process.execPath,
    [npmCliPath, 'run', 'db:import', '--', '--dataset', DATASET_TAL, dataPath],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        IMPORT_LIMIT,
        IMPORT_BATCH_SIZE,
      },
    }
  );
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.status !== 0) {
    const detail = result.error?.message ?? output.trim();
    throw new Error(`${testCase.id} 未通过：重跑导入失败，status=${result.status} ${detail}`);
  }

  const imported = Number(output.match(/imported=(\d+)/)?.[1] ?? -1);
  const existing = Number(output.match(/existing=(\d+)/)?.[1] ?? -1);
  if (imported !== expectNumber(testCase.expected.imported)) {
    throw new Error(`${testCase.id} 未通过：imported 期望 ${expectNumber(testCase.expected.imported)}，实际 ${imported}`);
  }
  if (existing !== expectNumber(testCase.expected.existing)) {
    throw new Error(`${testCase.id} 未通过：existing 期望 ${expectNumber(testCase.expected.existing)}，实际 ${existing}`);
  }
}

/**
 * 生成解析并写入真实数据库，验证版本留痕与 metadata
 */
async function verifyAnalysisWrite(testCase: DbVerifyCase): Promise<void> {
  const sourceKey = expectString(testCase.input.sourceKey);
  const question = await prisma.question.findFirst({
    where: { metadata: { path: SOURCE_KEY_PATH, equals: sourceKey } },
    select: { id: true, type: true, content: true, answer: true },
  });
  if (!question) {
    throw new Error(`${testCase.id} 未通过：未找到 sourceKey=${sourceKey} 的题目`);
  }

  const normalized: NormalizedQuestion = {
    sourceKey,
    datasetId: sourceKey.split(':')[0],
    originalId: sourceKey.split(':')[1] ?? sourceKey,
    type: String(question.type),
    content: readText(question.content),
    answer: readText(question.answer),
    difficulty: 3,
    topicPaths: [],
    metadata: {},
  };
  const generated = await generateAnalysis(normalized, {
    gateway: {
      async chat() {
        return {
          content: JSON.stringify({
            steps: [
              { title: '读题', content: '读取题目条件。' },
              { title: '计算', content: '按步骤计算。' },
            ],
            finalAnswer: 'B',
            confidence: 0.95,
            needsReview: false,
          }),
        };
      },
    },
    userId: 'db-verify',
  });
  if (generated.source !== 'ai' || generated.verification !== 'auto') {
    throw new Error(`${testCase.id} 未通过：解析生成或确定性校验未成功`);
  }

  const result = await applyGeneratedAnalysis(question.id, generated, {
    force: true,
    userId: 'db-verify',
  });
  if (!result.applied) {
    throw new Error(`${testCase.id} 未通过：解析未写入数据库`);
  }

  const updated = await prisma.question.findUnique({
    where: { id: question.id },
    select: { version: true, analysis: true, metadata: true },
  });
  const metadata = updated?.metadata && typeof updated.metadata === 'object' && !Array.isArray(updated.metadata)
    ? (updated.metadata as Record<string, unknown>)
    : {};
  if (!readText(updated?.analysis)) {
    throw new Error(`${testCase.id} 未通过：Question.analysis 为空`);
  }
  if (updated?.version !== result.version) {
    throw new Error(`${testCase.id} 未通过：Question.version 与版本记录不一致`);
  }
  if (metadata.verified_by !== expectString(testCase.expected.verifiedBy)) {
    throw new Error(`${testCase.id} 未通过：verified_by 不符合期望`);
  }
  if (metadata.analysisNeedsReview !== expectBoolean(testCase.expected.needsReview)) {
    throw new Error(`${testCase.id} 未通过：analysisNeedsReview 不符合期望`);
  }
}

/**
 * 主流程
 */
async function main(): Promise<void> {
  const cases = await loadCases();

  for (const testCase of cases) {
    if (testCase.input.analysisApply) {
      await verifyAnalysisWrite(testCase);
    } else if (testCase.input.rerun) {
      verifyRerun(testCase);
    } else if (testCase.input.sourceKey) {
      await verifyQuestionFields(testCase);
    } else {
      await verifyCount(testCase);
    }
    console.info(`[db-verify] ${testCase.id} ${testCase.description} result=PASS`);
  }
  console.info(`[db-verify] summary total=${cases.length} passed=${cases.length} failed=0`);
}

main()
  .catch((error: unknown) => {
    console.error('[db-verify] 验证失败:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
