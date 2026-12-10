/**
 * 开源题库数据契约
 *
 * 所有外部数据集先归一化为 NormalizedQuestion，再写入 Question。
 * 该层不依赖 Prisma，便于单元测试与不同数据源适配。
 */

/** 数据集来源注册信息 */
export interface DatasetSourceRegistration {
  /** 稳定标识，写入 Question.metadata.datasetId */
  id: string;
  /** 人类可读名称 */
  name: string;
  /** 数据集许可证 */
  license: string;
  /** 是否允许进入正式题库（NC/许可冲突数据为 false） */
  allowCommercial: boolean;
  /** 是否仅允许内部评测，禁止导入正式题库 */
  internalOnly: boolean;
  /** 来源页面 */
  sourceUrl: string;
  /** 版权或许可备注 */
  note: string;
}

/** 归一化题目 */
export interface NormalizedQuestion {
  /** 数据集内唯一键：datasetId + 原始 ID */
  sourceKey: string;
  /** 数据集标识 */
  datasetId: string;
  /** 原始数据 ID */
  originalId: string;
  /** Prisma QuestionType 值 */
  type: string;
  /** 题干（HTML 富文本字符串） */
  content: string;
  /** 答案（HTML 富文本字符串） */
  answer: string;
  /** 分步解析（HTML 富文本字符串） */
  analysis?: string;
  /** 1~5 难度 */
  difficulty: number;
  /** 原始知识点路径 */
  topicPaths: string[];
  /** 溯源元数据，写入 Question.metadata */
  metadata: Record<string, unknown>;
}

/** 数据集适配器 */
export interface DatasetAdapter {
  /** 数据集标识 */
  id: string;
  /** 单条原始记录归一化；无法识别时返回 null */
  parse(raw: unknown): NormalizedQuestion | null;
}

/** 写入 Question 的最小字段集 */
export interface QuestionRecordForCreate {
  userId: string;
  subjectId: string;
  type: string;
  content: string;
  answer: string;
  analysis?: string;
  difficulty: number;
  source: string;
  authStatus: string;
  status: string;
  metadata: Record<string, unknown>;
}

/** 题目仓储接口，屏蔽 Prisma 细节便于测试 */
export interface QuestionRepository {
  /** 查询指定用户下已存在的 sourceKey */
  findExistingSourceKeys(keys: string[], userId: string): Promise<Set<string>>;
  /** 批量写入，返回实际写入条数 */
  createMany(records: QuestionRecordForCreate[]): Promise<number>;
}

/** 单条导入错误 */
export interface ImportError {
  /** 原始记录在数组中的下标 */
  index: number;
  /** sourceKey（可为空） */
  sourceKey?: string;
  /** 错误说明 */
  message: string;
}

/** 导入结果 */
export interface ImportResult {
  /** 扫描的原始记录数 */
  scanned: number;
  /** 成功归一化的记录数 */
  normalized: number;
  /** 批内重复数 */
  duplicates: number;
  /** 数据库中已存在而跳过的数量 */
  existing: number;
  /** 超过 limit 未处理的记录数 */
  limited: number;
  /** 实际写入数 */
  imported: number;
  /** 写入批次数 */
  batches: number;
  /** 归一化或写入错误 */
  errors: ImportError[];
}
