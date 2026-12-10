/**
 * 开源题包导入 API（阶段4）
 *
 * 复用阶段1的数据集解析、许可校验与导入服务，禁止直接复用 CLI 入口。
 * 仅家长登录后可将题包写入本人题库，导入题默认待审核。
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { ape210kAdapter } from '@/lib/dataset/adapters/ape210k';
import { cmathAdapter } from '@/lib/dataset/adapters/cmath';
import { talScq5kCnAdapter } from '@/lib/dataset/adapters/tal-scq5k';
import { parseDatasetFile } from '@/lib/dataset/file-loader';
import { importDataset } from '@/lib/dataset/import-service';
import { prismaQuestionRepository } from '@/lib/dataset/prisma-repository';
import type { DatasetAdapter } from '@/lib/dataset/types';

/** TAL 数据集 ID */
const DATASET_TAL = 'TAL_SCQ5K_CN';
/** CMATH 数据集 ID */
const DATASET_CMATH = 'CMATH';
/** Ape210K 数据集 ID */
const DATASET_APE210K = 'APE210K';
/** 单次导入默认上限 */
const DEFAULT_IMPORT_LIMIT = 200;
/** 单次导入最大上限 */
const MAX_IMPORT_LIMIT = 500;
/** 上传文本最大字符数 */
const MAX_IMPORT_CONTENT_LENGTH = 5 * 1024 * 1024;

/** 题包导入请求体 */
const DatasetImportSchema = z.object({
  datasetId: z.string().min(1, '请选择数据集'),
  subjectId: z.string().min(1, '请选择科目'),
  fileName: z.string().min(1, '缺少文件名'),
  content: z.string().min(1, '文件内容不能为空').max(MAX_IMPORT_CONTENT_LENGTH, '文件不能超过5MB'),
  limit: z.number().int().min(1).max(MAX_IMPORT_LIMIT).default(DEFAULT_IMPORT_LIMIT),
});

/** 数据集 ID 到适配器的映射 */
const DATASET_ADAPTERS: Record<string, DatasetAdapter> = {
  [DATASET_TAL]: talScq5kCnAdapter,
  [DATASET_CMATH]: cmathAdapter,
  [DATASET_APE210K]: ape210kAdapter,
};

/**
 * 按数据集 ID 获取适配器
 *
 * @param datasetId 数据集标识
 * @returns 数据集适配器
 */
function getAdapter(datasetId: string): DatasetAdapter {
  const adapter = DATASET_ADAPTERS[datasetId];
  if (!adapter) {
    throw new Error(`不支持的数据集: ${datasetId}`);
  }
  return adapter;
}

/**
 * POST /api/dataset/import - 导入开源题包
 *
 * @param request Next 请求，JSON 体含数据集、科目、文件名与文件内容
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: '请先登录' }, { status: 401 });
    }

    const body = DatasetImportSchema.parse(await request.json());

    const subject = await prisma.subject.findUnique({
      where: { id: body.subjectId },
      select: { id: true },
    });
    if (!subject) {
      return NextResponse.json({ error: '科目不存在' }, { status: 400 });
    }

    const rawRecords = parseDatasetFile(body.fileName, body.content);
    const adapter = getAdapter(body.datasetId);
    const result = await importDataset({
      datasetSourceId: body.datasetId,
      adapter,
      rawRecords,
      userId: session.user.id,
      subjectId: body.subjectId,
      repository: prismaQuestionRepository,
      limit: body.limit,
    });

    return NextResponse.json({ result });
  } catch (error: any) {
    console.error('Failed to import dataset:', error);
    if (error?.name === 'ZodError') {
      return NextResponse.json(
        { error: '导入参数错误', details: error.errors },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith('不支持的数据集:') || message.includes('禁止导入正式题库') || message.includes('数据集文件必须')) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: '题包导入失败' }, { status: 500 });
  }
}
