/**
 * RAG 仓储类型
 *
 * 抽象数据库访问，核心检索逻辑可在测试中替换假仓储。
 */

import type { RagDocument, RagQuery } from './retrieval';

/** 待索引题目 */
export interface RagIndexableQuestion {
  /** 题目 ID */
  questionId: string;
  /** 当前内容哈希 */
  contentHash: string;
  /** 已缓存向量对应的内容哈希；无缓存时为 null */
  storedContentHash: string | null;
  /** 待向量化文本 */
  text: string;
  /** 已有向量；无则为 null */
  embedding: number[] | null;
}

/** RAG 题目仓储 */
export interface RagQuestionRepository {
  /** 查询召回候选 */
  findCandidates(query: RagQuery & { userId: string }): Promise<RagDocument[]>;
  /**
   * 查询待索引题目
   *
   * @param userId 家长用户 ID
   * @param limit 最大扫描题数
   * @param embeddingModel 仅复用该模型的向量缓存
   */
  findIndexable(
    userId: string,
    limit: number,
    embeddingModel?: string
  ): Promise<RagIndexableQuestion[]>;
  /** 写入或更新向量 */
  upsertEmbedding(input: {
    userId: string;
    questionId: string;
    provider: string;
    model: string;
    contentHash: string;
    embedding: number[];
  }): Promise<void>;
}

/** 教材版本创建输入 */
export interface TextbookEditionCreateInput {
  name: string;
  publisher?: string;
  edition?: string;
  grade?: string;
  code: string;
  description?: string;
  subjectId: string;
}

/** 校内考点创建输入 */
export interface SchoolKeyPointCreateInput {
  name: string;
  code: string;
  subjectId: string;
  editionId?: string;
  parentId?: string;
  description?: string;
  keywords?: string[];
  level?: number;
}

/** 题目目录绑定输入 */
export interface CatalogBindInput {
  questionId: string;
  editionIds: string[];
  keyPointIds: string[];
}
