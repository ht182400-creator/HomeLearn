/**
 * RAG 检索纯逻辑
 *
 * 负责文本归一、关键词分词、余弦相似度、混合评分与 prompt 上下文构造。
 * 不依赖数据库或网络，便于完整覆盖边界与异常场景。
 */

import {
  DEFAULT_RAG_MIN_SCORE,
  MAX_CANDIDATE_TEXT_CHARS,
  MAX_RAG_CONTEXT_CHARS,
} from './config';

/** 可检索题目文档 */
export interface RagDocument {
  /** 题目 ID */
  questionId: string;
  /** 题干纯文本 */
  content: string;
  /** 答案纯文本 */
  answer: string;
  /** 解析纯文本；可为空 */
  analysis?: string;
  /** 教材版本名称列表 */
  editionNames?: string[];
  /** 校内考点名称列表 */
  keyPointNames?: string[];
  /** 考点关键词提示；用于同义词召回 */
  keywordHints?: string[];
  /** 已知向量；可为空 */
  embedding?: number[] | null;
}

/** 检索查询条件 */
export interface RagQuery {
  /** 用户查询文本 */
  query: string;
  /** 学科 ID；可选 */
  subjectId?: string;
  /** 年级；可选 */
  grade?: string;
  /** 教材版本 ID；可选 */
  editionId?: string;
  /** 校内考点 ID；可选 */
  keyPointId?: string;
  /** 期望复用的 embedding 模型；用于排除旧模型向量 */
  embeddingModel?: string;
  /** 返回条数 */
  topK?: number;
  /** 最低分阈值 */
  minScore?: number;
}

/** 单条命中结果 */
export interface RagHit {
  /** 题目 ID */
  questionId: string;
  /** 综合得分 */
  score: number;
  /** 语义得分；无向量时为 0 */
  semanticScore: number;
  /** 关键词得分 */
  keywordScore: number;
  /** 用于生成上下文的文本 */
  text: string;
  /** 教材版本名称 */
  editionNames: string[];
  /** 校内考点名称 */
  keyPointNames: string[];
}

/** 检索结果 */
export interface RagResult {
  /** 是否实际使用向量召回 */
  usedEmbedding: boolean;
  /** 命中列表 */
  hits: RagHit[];
  /** 可注入 prompt 的上下文 */
  context: string;
}

/** 英文停用词，避免噪声进入关键词评分 */
const ENGLISH_STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'what', 'why', 'how', 'is', 'are', 'of', 'to', 'in', 'a']);

/**
 * HTML 转纯文本并压缩空白
 */
export function toRagPlainText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|ol|ul)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 构造候选文档可检索文本
 */
export function buildDocumentText(doc: RagDocument): string {
  const parts = [
    doc.content,
    doc.answer ? `答案：${doc.answer}` : '',
    doc.analysis ? `解析：${doc.analysis}` : '',
    ...(doc.editionNames ?? []).map((name) => `教材：${name}`),
    ...(doc.keyPointNames ?? []).map((name) => `考点：${name}`),
    ...(doc.keywordHints ?? []).map((keyword) => `关键词：${keyword}`),
  ].filter(Boolean);
  return parts.join('\n').slice(0, MAX_CANDIDATE_TEXT_CHARS);
}

/**
 * 中英文混合分词：英文单词 + 中文单字/二元组
 */
export function tokenizeForRag(input: string): string[] {
  const normalized = toRagPlainText(input).toLowerCase();
  const tokens = new Set<string>();
  const words = normalized.match(/[a-z0-9_]+|[\u4e00-\u9fa5]+/g) ?? [];
  for (const word of words) {
    if (/^[a-z0-9_]+$/.test(word)) {
      if (word.length > 1 && !ENGLISH_STOP_WORDS.has(word)) tokens.add(word);
      continue;
    }
    for (let i = 0; i < word.length; i += 1) {
      tokens.add(word[i]);
      if (i + 1 < word.length) tokens.add(word.slice(i, i + 2));
    }
  }
  return Array.from(tokens);
}

/**
 * 余弦相似度；零向量或维度不一致返回 0
 */
export function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length === 0 || right.length === 0 || left.length !== right.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < left.length; i += 1) {
    const a = Number(left[i]);
    const b = Number(right[i]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

/**
 * 关键词交并比得分
 */
export function keywordOverlapScore(queryTokens: string[], docTokens: string[]): number {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0;
  const docSet = new Set(docTokens);
  let matched = 0;
  for (const token of queryTokens) {
    if (docSet.has(token)) matched += 1;
  }
  return matched / Math.sqrt(queryTokens.length * docSet.size);
}

/**
 * 混合召回：有向量时语义权重 0.7、关键词 0.3；否则只用关键词
 */
export function rankRagDocuments(
  query: RagQuery,
  documents: RagDocument[],
  queryEmbedding?: number[] | null
): RagHit[] {
  const queryTokens = tokenizeForRag(query.query);
  const usedEmbedding = Array.isArray(queryEmbedding) && queryEmbedding.length > 0;
  const minScore = query.minScore ?? DEFAULT_RAG_MIN_SCORE;

  const hits = documents.map((doc): RagHit => {
    const text = buildDocumentText(doc);
    const lexical = keywordOverlapScore(queryTokens, tokenizeForRag(text));
    const semantic = usedEmbedding ? Math.max(0, cosineSimilarity(queryEmbedding!, doc.embedding ?? [])) : 0;
    const score = usedEmbedding ? semantic * 0.7 + lexical * 0.3 : lexical;
    return {
      questionId: doc.questionId,
      score: Number.isFinite(score) ? score : 0,
      semanticScore: semantic,
      keywordScore: lexical,
      text,
      editionNames: doc.editionNames ?? [],
      keyPointNames: doc.keyPointNames ?? [],
    };
  });

  return hits
    .filter((hit) => hit.score >= minScore && hit.text.length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, query.topK ?? 5));
}

/**
 * 构造可注入 prompt 的 RAG 上下文
 */
export function buildRagContext(hits: RagHit[], maxChars = MAX_RAG_CONTEXT_CHARS): string {
  if (hits.length === 0) return '';
  const lines: string[] = ['【校内题库参考】以下资料仅供解题参考，若与题面冲突以题面为准：'];
  for (const [index, hit] of hits.entries()) {
    const labels = [
      ...hit.editionNames.map((name) => `教材：${name}`),
      ...hit.keyPointNames.map((name) => `考点：${name}`),
    ].join('；');
    const header = `${index + 1}. ${labels || '相关题目'}（相关度 ${hit.score.toFixed(3)}）`;
    const line = `${header}\n${hit.text}`;
    if (lines.join('\n').length + line.length > maxChars) break;
    lines.push(line);
  }
  return lines.length > 1 ? lines.join('\n') : '';
}
