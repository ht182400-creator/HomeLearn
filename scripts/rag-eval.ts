/**
 * RAG 检索效果评测脚本
 *
 * 默认使用离线哈希向量评测排序与降级链路；传入 --ollama 时改用真实 Ollama embedding。
 * 输出 hit@5 / MRR@5 / 降级率，并写入 tests/logs 下的带时间戳 JSON 结果。
 */

import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { DEFAULT_RAG_TOP_K, getRagConfig } from '../src/lib/rag/config';
import {
  createOllamaEmbeddingProvider,
  probeOllamaAvailability,
  type EmbeddingProvider,
} from '../src/lib/rag/embedding';
import { computeRagMetrics, type RagEvalCaseResult } from '../src/lib/rag/metrics';
import { buildDocumentText, tokenizeForRag, type RagDocument } from '../src/lib/rag/retrieval';
import { retrieveRagContext } from '../src/lib/rag/service';
import type { RagQuestionRepository } from '../src/lib/rag/types';

/** 离线哈希向量维度 */
const HASH_EMBEDDING_DIM = 64;
/** 离线向量提供方名称 */
const HASH_PROVIDER_NAME = 'offline-hash';
/** 离线向量模型名 */
const HASH_MODEL_NAME = 'offline-hash-v1';
/** hit@K 门禁 */
const HIT_AT_K_GATE = 0.85;
/** MRR@K 门禁 */
const MRR_AT_K_GATE = 0.7;
/** 降级率门禁 */
const FALLBACK_RATE_GATE = 0.2;

/** 评测语料条目 */
interface EvalCorpusItem extends Omit<RagDocument, 'questionId'> {
  /** 语料题目 ID */
  id: string;
  /** 学科 ID */
  subjectId: string;
  /** 年级枚举 */
  grade: string;
  /** 教材版本 ID 列表 */
  editionIds: string[];
  /** 校内考点 ID 列表 */
  keyPointIds: string[];
}

/** 评测查询 */
interface EvalQuery {
  /** 案例 ID */
  id: string;
  /** 查询文本 */
  query: string;
  /** 期望命中的题目 ID */
  expectedIds: string[];
  /** 学科筛选 */
  subjectId?: string;
  /** 年级筛选 */
  grade?: string;
  /** 教材版本筛选 */
  editionId?: string;
  /** 校内考点筛选 */
  keyPointId?: string;
  /** 返回条数 */
  topK?: number;
  /** 是否强制走关键词降级 */
  embeddingDisabled?: boolean;
}

/** 评测案例库结构 */
interface EvalData {
  /** 候选题目 */
  corpus: EvalCorpusItem[];
  /** 查询列表 */
  queries: EvalQuery[];
}

/**
 * 计算稳定哈希，用于离线可复现向量
 */
function hashToken(token: string): number {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * 生成离线哈希向量；仅用于评测排序链路，不表示真实语义质量
 */
export function createHashEmbedding(text: string): number[] {
  const vector = new Array<number>(HASH_EMBEDDING_DIM).fill(0);
  for (const token of tokenizeForRag(text)) {
    const hash = hashToken(token);
    vector[hash % HASH_EMBEDDING_DIM] += 1;
    vector[(hash >>> 11) % HASH_EMBEDDING_DIM] += 0.5;
  }
  return vector;
}

/**
 * 将语料条目转换为检索文档
 */
function toRagDocument(item: EvalCorpusItem): RagDocument {
  return {
    questionId: item.id,
    content: item.content,
    answer: item.answer,
    analysis: item.analysis,
    editionNames: item.editionNames,
    keyPointNames: item.keyPointNames,
    keywordHints: item.keywordHints,
    embedding: item.embedding,
  };
}

/**
 * 创建离线哈希向量提供方
 */
function createHashProvider(disableEmbedding = false): EmbeddingProvider {
  return {
    name: HASH_PROVIDER_NAME,
    model: HASH_MODEL_NAME,
    embed: async (inputs) => disableEmbedding ? null : inputs.map(createHashEmbedding),
  };
}

/**
 * 按评测案例构造假仓储，过滤逻辑与真实仓储保持一致
 */
function createEvalRepository(corpus: EvalCorpusItem[]): RagQuestionRepository {
  return {
    findCandidates: async (query) => corpus
      .filter((item) => !query.subjectId || item.subjectId === query.subjectId)
      .filter((item) => !query.grade || item.grade === query.grade)
      .filter((item) => !query.editionId || item.editionIds.includes(query.editionId))
      .filter((item) => !query.keyPointId || item.keyPointIds.includes(query.keyPointId))
      .map(toRagDocument),
    findIndexable: async () => [],
    upsertEmbedding: async () => undefined,
  };
}

/**
 * 执行评测并输出汇总
 */
async function main(): Promise<void> {
  const casePath = path.resolve('tests/cases/rag-eval.json');
  const evalData = JSON.parse(readFileSync(casePath, 'utf8')) as EvalData;
  let useOllama = process.argv.includes('--ollama');
  const baseConfig = getRagConfig();
  if (useOllama && !(await probeOllamaAvailability(baseConfig))) {
    console.warn('[RAG-EVAL] Ollama 服务不可用，已降级为离线哈希向量');
    useOllama = false;
  }
  const offlineConfig = {
    ...baseConfig,
    enabled: true,
    provider: HASH_PROVIDER_NAME,
    embeddingModel: HASH_MODEL_NAME,
  };

  let activeProvider: EmbeddingProvider = useOllama
    ? createOllamaEmbeddingProvider(baseConfig)
    : createHashProvider();
  let corpus = evalData.corpus;
  const corpusTexts = corpus.map((item) => buildDocumentText(toRagDocument(item)));
  const vectors = await activeProvider.embed(corpusTexts);

  if (!vectors) {
    console.warn('[RAG-EVAL] 真实 embedding 不可用，已降级为离线哈希向量');
    useOllama = false;
    activeProvider = createHashProvider();
    corpus = corpus.map((item) => ({
      ...item,
      embedding: createHashEmbedding(buildDocumentText(toRagDocument(item))),
    }));
  } else {
    corpus = corpus.map((item, index) => ({ ...item, embedding: vectors[index] }));
  }

  const config = vectors && useOllama ? baseConfig : offlineConfig;
  const repository = createEvalRepository(corpus);
  const results: RagEvalCaseResult[] = [];

  for (const evalQuery of evalData.queries) {
    const queryProvider = evalQuery.embeddingDisabled
      ? createHashProvider(true)
      : activeProvider;
    const result = await retrieveRagContext('eval-user', {
      query: evalQuery.query,
      subjectId: evalQuery.subjectId,
      grade: evalQuery.grade,
      editionId: evalQuery.editionId,
      keyPointId: evalQuery.keyPointId,
      topK: evalQuery.topK ?? DEFAULT_RAG_TOP_K,
    }, { config, provider: queryProvider, repository });

    results.push({
      id: evalQuery.id,
      expectedIds: evalQuery.expectedIds,
      retrievedIds: result.hits.map((hit) => hit.questionId),
      usedEmbedding: result.usedEmbedding,
    });
  }

  const metrics = computeRagMetrics(results);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const logPath = path.resolve('tests/logs', `rag-eval_${timestamp}.json`);
  writeFileSync(logPath, JSON.stringify({
    mode: vectors && useOllama ? 'ollama' : 'offline-hash',
    gates: { hitAtK: HIT_AT_K_GATE, mrrAtK: MRR_AT_K_GATE, fallbackRate: FALLBACK_RATE_GATE },
    metrics,
  }, null, 2), 'utf8');

  console.log(JSON.stringify({
    mode: vectors && useOllama ? 'ollama' : 'offline-hash',
    total: metrics.total,
    hits: metrics.hits,
    hitAtK: Number(metrics.hitAtK.toFixed(4)),
    mrrAtK: Number(metrics.mrrAtK.toFixed(4)),
    fallbackRate: Number(metrics.fallbackRate.toFixed(4)),
    logPath: path.relative(process.cwd(), logPath).replace(/\\/g, '/'),
  }, null, 2));

  const passed = metrics.hitAtK >= HIT_AT_K_GATE
    && metrics.mrrAtK >= MRR_AT_K_GATE
    && metrics.fallbackRate <= FALLBACK_RATE_GATE;
  if (!passed) process.exitCode = 1;
}

void main();
