/**
 * Prisma 题目仓储
 *
 * 只负责把归一化记录写入 Question，导入业务逻辑留在 import-service。
 */

import { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import type { QuestionRecordForCreate, QuestionRepository } from './types';

/** 查询已存在 sourceKey 的分批大小 */
const LOOKUP_CHUNK_SIZE = 200;
/** metadata 中存放 sourceKey 的路径 */
const SOURCE_KEY_PATH = 'sourceKey';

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

/** Prisma 实现的题目仓储 */
export const prismaQuestionRepository: QuestionRepository = {
  /**
   * 查询数据库中已存在的 sourceKey
   */
  async findExistingSourceKeys(keys: string[], userId: string): Promise<Set<string>> {
    const existing = new Set<string>();
    if (keys.length === 0) return existing;

    for (const group of chunk(keys, LOOKUP_CHUNK_SIZE)) {
      const rows = await prisma.question.findMany({
        where: {
          userId,
          OR: group.map((key) => ({
            metadata: { path: [SOURCE_KEY_PATH], equals: key },
          })),
        },
        select: { metadata: true },
      });

      for (const row of rows) {
        const metadata = row.metadata;
        if (
          metadata &&
          typeof metadata === 'object' &&
          !Array.isArray(metadata) &&
          typeof (metadata as Record<string, unknown>)[SOURCE_KEY_PATH] === 'string'
        ) {
          existing.add((metadata as Record<string, string>)[SOURCE_KEY_PATH]);
        }
      }
    }

    return existing;
  },

  /**
   * 批量写入题目
   */
  async createMany(records: QuestionRecordForCreate[]): Promise<number> {
    if (records.length === 0) return 0;
    const result = await prisma.question.createMany({
      data: records as Prisma.QuestionCreateManyInput[],
    });
    return result.count;
  },
};
