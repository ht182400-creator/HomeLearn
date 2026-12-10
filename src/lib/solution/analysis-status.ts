/**
 * 学生端解析状态派生
 *
 * 兼容阶段1的 metadata.verifiedBy 与阶段3的 metadata.verified_by，
 * 统一输出给学生端 API 与页面，避免各处重复解析 JSON。
 */

/** 解析可信度 */
export type AnalysisVerifiedBy = 'none' | 'auto' | 'teacher';

/** 解析状态输出 */
export interface AnalysisStatus {
  /** 可信度标识 */
  verifiedBy: AnalysisVerifiedBy;
  /** 是否需要人工复核 */
  needsReview: boolean;
  /** 当前审核状态 */
  authStatus: string;
  /** 解析来源 */
  analysisSource: string | null;
  /** 学生可见标签 */
  label: string;
  /** 是否已有解析 */
  hasAnalysis: boolean;
  /** 是否由 AI 生成且未经教师确认 */
  isAiGenerated: boolean;
}

/** 输入题目字段 */
interface AnalysisStatusInput {
  /** Question.analysis */
  analysis: unknown;
  /** Question.metadata */
  metadata: unknown;
  /** Question.authStatus */
  authStatus: string;
}

/**
 * 判断是否存在可用解析
 */
function hasAnalysisContent(analysis: unknown): boolean {
  if (analysis === null || analysis === undefined) return false;
  if (typeof analysis === 'string') return analysis.trim().length > 0;
  if (typeof analysis === 'object') return Object.keys(analysis as Record<string, unknown>).length > 0;
  return true;
}

/**
 * 从 metadata 中读取字符串字段，兼容两种键名
 */
function readMetadataString(metadata: unknown, keys: string[]): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const record = metadata as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return null;
}

/**
 * 派生学生端解析状态
 *
 * @param input 题目解析、元数据与审核状态
 */
export function getAnalysisStatus(input: AnalysisStatusInput): AnalysisStatus {
  const hasAnalysis = hasAnalysisContent(input.analysis);
  const rawVerifiedBy = readMetadataString(input.metadata, ['verified_by', 'verifiedBy']);
  const verifiedBy: AnalysisVerifiedBy =
    rawVerifiedBy === 'teacher' || rawVerifiedBy === 'auto' || rawVerifiedBy === 'none'
      ? rawVerifiedBy
      : 'none';
  const metadataNeedsReview = Boolean(
    input.metadata &&
    typeof input.metadata === 'object' &&
    !Array.isArray(input.metadata) &&
    (input.metadata as Record<string, unknown>).analysisNeedsReview === true
  );
  const needsReview = metadataNeedsReview || (hasAnalysis && verifiedBy === 'none');
  const analysisSource = readMetadataString(input.metadata, ['analysisSource']);

  let label = '暂无解析';
  if (hasAnalysis) {
    if (verifiedBy === 'teacher' && input.authStatus === 'APPROVED') {
      label = '教师已审核';
    } else if (verifiedBy === 'auto') {
      label = '自动校验通过';
    } else {
      label = 'AI 生成，待老师确认';
    }
  }

  return {
    verifiedBy,
    needsReview,
    authStatus: input.authStatus,
    analysisSource,
    label,
    hasAnalysis,
    isAiGenerated: hasAnalysis && verifiedBy !== 'teacher',
  };
}
