/**
 * AI 分镜生成 API
 * POST /api/solution/generate
 *
 * 为孩子端动态讲解生成结构化分镜，失败时返回规则分镜兜底。
 */
import { NextRequest, NextResponse } from 'next/server';
import { getChildSession } from '@/lib/child-session';
import { buildScriptWithAI } from '@/lib/solution/ai-builder';
import { retrieveRagContext } from '@/lib/rag/service';
import type { AnalysisStep } from '@/lib/solution/analysis-generator';

/** 解析内容最大长度（字符） */
const MAX_ANALYSIS_LENGTH = 8000;

/**
 * 生成分镜脚本
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getChildSession();
    if (!session) {
      return NextResponse.json({ error: '请先登录' }, { status: 401 });
    }

    const body = await request.json();
    const { questionId, analysis, steps } = body as {
      questionId?: string;
      analysis?: string | Record<string, unknown>;
      steps?: AnalysisStep[];
    };

    if (!questionId || !analysis) {
      return NextResponse.json({ error: '缺少题目或解析内容' }, { status: 400 });
    }

    const normalizedAnalysis = typeof analysis === 'string'
      ? analysis.slice(0, MAX_ANALYSIS_LENGTH)
      : analysis;

    // 结构化步骤已足够时直接映射，不额外检索；否则用 RAG 补充校内口径
    let script;
    if (steps) {
      script = await buildScriptWithAI(questionId, normalizedAnalysis, session.child.id, steps);
    } else {
      const rag = await retrieveRagContext(session.parent.id, {
        query: typeof normalizedAnalysis === 'string' ? normalizedAnalysis : JSON.stringify(normalizedAnalysis),
      }, { source: 'solution-generate' });
      script = rag.context
        ? await buildScriptWithAI(questionId, normalizedAnalysis, session.child.id, undefined, rag.context)
        : await buildScriptWithAI(questionId, normalizedAnalysis, session.child.id);
    }
    if (!script) {
      return NextResponse.json({ error: '无法生成分镜' }, { status: 422 });
    }

    return NextResponse.json({ success: true, script });
  } catch (error) {
    console.error('[Solution Generate] 生成失败:', error);
    return NextResponse.json({ error: '生成分镜失败' }, { status: 500 });
  }
}
