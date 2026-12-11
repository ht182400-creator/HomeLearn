/**
 * 开源题库导入测试
 * 案例库：tests/cases/dataset-import.json（ID 与测试代码一一对应）
 * 覆盖适配器映射、许可拦截、去重、限额、分批写入、文件解析与失败收集
 */
import { describe, expect, it } from 'vitest';
import rawCases from './cases/dataset-import.json';
import { ape210kAdapter } from '@/lib/dataset/adapters/ape210k';
import { cmathAdapter } from '@/lib/dataset/adapters/cmath';
import { talScq5kCnAdapter } from '@/lib/dataset/adapters/tal-scq5k';
import { parseDatasetFile } from '@/lib/dataset/file-loader';
import { importDataset } from '@/lib/dataset/import-service';
import { assertImportAllowed } from '@/lib/dataset/registry';
import type {
  DatasetAdapter,
  NormalizedQuestion,
  QuestionRecordForCreate,
  QuestionRepository,
} from '@/lib/dataset/types';

interface TestCase {
  id: string;
  description: string;
  input: {
    record?: unknown;
    datasetSourceId?: string;
    rawRecords?: unknown[];
    userId?: string;
    limit?: number;
    batchSize?: number;
    existingKeys?: string[];
    createFails?: boolean;
    adapterThrows?: boolean;
    filePath?: string;
    content?: string;
  };
  expected: Record<string, unknown>;
}

const cases = rawCases as TestCase[];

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
 * 校验归一化题目的通用字段与元数据
 */
function expectNormalized(
  question: NormalizedQuestion,
  expected: Record<string, unknown>
): void {
  expect(question.sourceKey).toBe(expectString(expected.sourceKey) || question.sourceKey);
  expect(question.type).toBe(expectString(expected.type));
  expect(question.difficulty).toBe(expectNumber(expected.difficulty));
  expect(question.metadata.license).toBe(expectString(expected.license));
  if (expected.contentContains) {
    expect(question.content).toContain(expectString(expected.contentContains));
  }
  if (expected.answerContains) {
    expect(question.answer).toContain(expectString(expected.answerContains));
  }
  if (expected.analysisContains) {
    expect(question.analysis ?? '').toContain(expectString(expected.analysisContains));
  }
  if (expected.analysisAbsent) expect(question.analysis).toBeUndefined();
  if (expected.grade !== undefined) {
    expect(question.metadata.grade).toBe(expectNumber(expected.grade));
  }
  if (expected.reasoningStep !== undefined) {
    expect(question.metadata.reasoningStep).toBe(expectNumber(expected.reasoningStep));
  }
  if (expected.numDigits !== undefined) {
    expect(question.metadata.numDigits).toBe(expectNumber(expected.numDigits));
  }
}

/**
 * 构造测试用仓储
 */
function createFakeRepository(
  existingKeys: string[] = [],
  createFails = false
): QuestionRepository & { createdBatches: QuestionRecordForCreate[][]; lookupUserIds: string[] } {
  const createdBatches: QuestionRecordForCreate[][] = [];
  const lookupUserIds: string[] = [];
  return {
    createdBatches,
    lookupUserIds,
    async findExistingSourceKeys(_keys: string[], userId: string): Promise<Set<string>> {
      lookupUserIds.push(userId);
      return new Set(existingKeys);
    },
    async createMany(records: QuestionRecordForCreate[]): Promise<number> {
      if (createFails) throw new Error('db down');
      createdBatches.push(records);
      return records.length;
    },
  };
}

/**
 * 构造测试用适配器
 */
function createThrowingAdapter(): DatasetAdapter {
  return {
    id: 'TAL_SCQ5K_CN',
    parse(): never {
      throw 'adapter boom';
    },
  };
}

describe('开源题库导入', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const input = testCase.input;
      const expected = testCase.expected;

      switch (testCase.id) {
        case 'DATA-001':
        case 'DATA-004':
        case 'DATA-005':
        case 'DATA-006': {
          const question = talScq5kCnAdapter.parse(input.record);
          expect(question).not.toBeNull();
          const parsed = question!;
          expect(parsed.sourceKey).toBe(expectString(expected.sourceKey) || parsed.sourceKey);
          expect(parsed.type).toBe('SINGLE_CHOICE');
          expect(parsed.difficulty).toBe(expectNumber(expected.difficulty));
          expect(parsed.answer).toContain('正确答案');
          if (expected.hasAnalysis) expect(parsed.analysis).toBeTruthy();
          if (expected.hasOptions) expect(parsed.content).toContain('<ul>');
          if (expected.notContain) {
            expect(parsed.content).not.toContain(expectString(expected.notContain));
          }
          if (expected.contains) {
            expect(`${parsed.content}${parsed.analysis ?? ''}`).toContain(
              expectString(expected.contains)
            );
          }
          break;
        }

        case 'DATA-002':
        case 'DATA-003':
        case 'DATA-014': {
          expect(talScq5kCnAdapter.parse(input.record)).toBeNull();
          break;
        }

        case 'DATA-007': {
          const source = assertImportAllowed(expectString(input.datasetSourceId));
          expect(source.license).toBe(expectString(expected.license));
          expect(source.allowCommercial).toBe(true);
          expect(source.internalOnly).toBe(false);
          break;
        }

        case 'DATA-008':
        case 'DATA-009': {
          expect(() => assertImportAllowed(expectString(input.datasetSourceId))).toThrow(
            expectString(expected.error)
          );
          break;
        }

        case 'DATA-010': {
          const repository = createFakeRepository(input.existingKeys ?? []);
          const result = await importDataset({
            datasetSourceId: expectString(input.datasetSourceId),
            adapter: talScq5kCnAdapter,
            rawRecords: input.rawRecords ?? [],
            userId: 'user-test',
            subjectId: 'subject-test',
            repository,
            limit: input.limit,
            batchSize: input.batchSize,
          });

          expect(result.scanned).toBe(expectNumber(expected.scanned));
          expect(result.normalized).toBe(expectNumber(expected.normalized));
          expect(result.duplicates).toBe(expectNumber(expected.duplicates));
          expect(result.existing).toBe(expectNumber(expected.existing));
          expect(result.limited).toBe(expectNumber(expected.limited));
          expect(result.imported).toBe(expectNumber(expected.imported));
          expect(result.batches).toBe(expectNumber(expected.batches));
          expect(result.errors).toHaveLength(0);
          expect(repository.createdBatches[0][0].source).toBe('OPEN_DATASET');
          expect(repository.createdBatches[0][0].authStatus).toBe('PENDING');
          expect(repository.createdBatches[0][0].status).toBe('DRAFT');
          expect(repository.createdBatches[0][0].metadata.verifiedBy).toBe('auto');
          break;
        }

        case 'DATA-011': {
          const repository = createFakeRepository(input.existingKeys ?? [], true);
          const result = await importDataset({
            datasetSourceId: expectString(input.datasetSourceId),
            adapter: talScq5kCnAdapter,
            rawRecords: input.rawRecords ?? [],
            userId: 'user-test',
            subjectId: 'subject-test',
            repository,
          });

          expect(result.imported).toBe(expectNumber(expected.imported));
          expect(result.batches).toBe(expectNumber(expected.batches));
          expect(result.errors[0].message).toContain(expectString(expected.errorContains));
          break;
        }

        case 'DATA-012': {
          const repository = createFakeRepository();
          const result = await importDataset({
            datasetSourceId: expectString(input.datasetSourceId),
            adapter: createThrowingAdapter(),
            rawRecords: input.rawRecords ?? [],
            userId: 'user-test',
            subjectId: 'subject-test',
            repository,
          });

          expect(result.normalized).toBe(expectNumber(expected.normalized));
          expect(result.errors).toHaveLength(expectNumber(expected.errors));
          expect(result.errors[0].message).toContain(expectString(expected.errorContains));
          break;
        }

        case 'DATA-013': {
          const repository = createFakeRepository(input.existingKeys ?? []);
          const result = await importDataset({
            datasetSourceId: expectString(input.datasetSourceId),
            adapter: talScq5kCnAdapter,
            rawRecords: input.rawRecords ?? [],
            userId: 'user-test',
            subjectId: 'subject-test',
            repository,
          });

          expect(result.normalized).toBe(expectNumber(expected.normalized));
          expect(result.existing).toBe(expectNumber(expected.existing));
          expect(result.imported).toBe(expectNumber(expected.imported));
          expect(result.batches).toBe(expectNumber(expected.batches));
          expect(repository.createdBatches).toHaveLength(0);
          break;
        }

        case 'DATA-015': {
          await expect(
            importDataset({
              datasetSourceId: expectString(input.datasetSourceId),
              adapter: talScq5kCnAdapter,
              rawRecords: input.rawRecords ?? [],
              userId: 'user-test',
              subjectId: 'subject-test',
              repository: createFakeRepository(),
              batchSize: input.batchSize,
            })
          ).rejects.toThrow(expectString(expected.error));
          break;
        }

        case 'DATA-016':
        case 'DATA-017': {
          const question = ape210kAdapter.parse(input.record);
          expect(question).not.toBeNull();
          expectNormalized(question!, expected);
          break;
        }

        case 'DATA-018': {
          expect(ape210kAdapter.parse(input.record)).toBeNull();
          break;
        }

        case 'DATA-019': {
          // 授权已确认：Ape210K 应通过合规门禁并正常导入
          const repository = createFakeRepository();
          const result = await importDataset({
            datasetSourceId: expectString(input.datasetSourceId),
            adapter: ape210kAdapter,
            rawRecords: input.rawRecords ?? [],
            userId: 'user-test',
            subjectId: 'subject-test',
            repository,
          });
          expect(result.imported).toBe(expectNumber(expected.imported));
          expect(result.errors).toHaveLength(0);
          expect(repository.createdBatches[0][0].metadata.license).toBe(expectString(expected.license));
          break;
        }

        case 'DATA-020':
        case 'DATA-021': {
          const question = cmathAdapter.parse(input.record);
          expect(question).not.toBeNull();
          expectNormalized(question!, expected);
          break;
        }

        case 'DATA-022': {
          expect(cmathAdapter.parse(input.record)).toBeNull();
          break;
        }

        case 'DATA-023': {
          const repository = createFakeRepository();
          const result = await importDataset({
            datasetSourceId: expectString(input.datasetSourceId),
            adapter: cmathAdapter,
            rawRecords: input.rawRecords ?? [],
            userId: 'user-test',
            subjectId: 'subject-test',
            repository,
            limit: input.limit,
            batchSize: input.batchSize,
          });

          expect(result.scanned).toBe(expectNumber(expected.scanned));
          expect(result.normalized).toBe(expectNumber(expected.normalized));
          expect(result.imported).toBe(expectNumber(expected.imported));
          expect(result.batches).toBe(expectNumber(expected.batches));
          expect(result.errors).toHaveLength(0);
          const record = repository.createdBatches[0][0];
          expect(record.type).toBe(expectString(expected.type));
          expect(record.source).toBe('OPEN_DATASET');
          expect(record.authStatus).toBe('PENDING');
          expect(record.status).toBe('DRAFT');
          expect(record.metadata.license).toBe(expectString(expected.license));
          expect(record.metadata.verifiedBy).toBe('auto');
          break;
        }

        case 'DATA-024':
        case 'DATA-025':
        case 'DATA-026': {
          const records = parseDatasetFile(
            expectString(input.filePath),
            expectString(input.content)
          );
          expect(records).toHaveLength(expectNumber(expected.count));
          const first = records[0] as { id?: string };
          expect(first.id).toBe(expectString(expected.firstId));
          break;
        }

        case 'DATA-027': {
          expect(() =>
            parseDatasetFile(expectString(input.filePath), expectString(input.content))
          ).toThrow(expectString(expected.error));
          break;
        }

        case 'DATA-028': {
          const question = cmathAdapter.parse(input.record);
          expect(question).not.toBeNull();
          expectNormalized(question!, expected);
          break;
        }

        case 'DATA-029': {
          const repository = createFakeRepository();
          const result = await importDataset({
            datasetSourceId: 'TAL_SCQ5K_CN',
            adapter: talScq5kCnAdapter,
            rawRecords: input.rawRecords ?? [],
            userId: expectString(input.userId),
            subjectId: 'subject-test',
            repository,
          });

          expect(result.imported).toBe(expectNumber(expected.imported));
          expect(repository.lookupUserIds).toEqual([expectString(expected.lookupUserId)]);
          break;
        }

        default:
          throw new Error(`未实现的测试 ID: ${testCase.id}`);
      }
    });
  }
});
