/**
 * RAG 检索效果指标
 *
 * 仅处理评测脚本产出的结构化结果，不依赖数据库或网络，便于单元测试。
 */

/** 单条评测结果 */
export interface RagEvalCaseResult {
  /** 案例 ID */
  id: string;
  /** 期望命中的题目 ID 列表 */
  expectedIds: string[];
  /** 实际召回的题目 ID 列表，按相关性降序 */
  retrievedIds: string[];
  /** 是否实际使用了向量召回 */
  usedEmbedding: boolean;
}

/** 汇总指标 */
export interface RagEvalMetrics {
  /** 参与统计的案例数 */
  total: number;
  /** 至少命中一个期望题目的案例数 */
  hits: number;
  /** hit@K */
  hitAtK: number;
  /** MRR@K */
  mrrAtK: number;
  /** 降级为关键词召回的案例数 */
  fallbackCount: number;
  /** 降级率 */
  fallbackRate: number;
  /** 逐案例明细 */
  details: Array<RagEvalCaseResult & { rank: number; reciprocalRank: number; hit: boolean }>;
}

/**
 * 计算 hit@K / MRR@K / 降级率
 */
export function computeRagMetrics(results: RagEvalCaseResult[]): RagEvalMetrics {
  const details = results.map((result) => {
    let rank = -1;
    for (const expectedId of result.expectedIds) {
      const index = result.retrievedIds.indexOf(expectedId);
      if (index >= 0 && (rank < 0 || index < rank)) rank = index;
    }
    const hit = rank >= 0;
    return {
      ...result,
      rank: hit ? rank + 1 : 0,
      reciprocalRank: hit ? 1 / (rank + 1) : 0,
      hit,
    };
  });

  const total = details.length;
  if (total === 0) {
    return { total: 0, hits: 0, hitAtK: 0, mrrAtK: 0, fallbackCount: 0, fallbackRate: 0, details };
  }

  const hits = details.filter((item) => item.hit).length;
  const reciprocalSum = details.reduce((sum, item) => sum + item.reciprocalRank, 0);
  const fallbackCount = details.filter((item) => !item.usedEmbedding).length;

  return {
    total,
    hits,
    hitAtK: hits / total,
    mrrAtK: reciprocalSum / total,
    fallbackCount,
    fallbackRate: fallbackCount / total,
    details,
  };
}
