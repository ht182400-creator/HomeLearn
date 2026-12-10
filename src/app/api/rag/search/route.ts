/**
 * POST /api/rag/search - 校内题库 RAG 检索
 *
 * 登录家长只能检索自己名下的已发布、已审核题目。
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { retrieveRagContext } from "@/lib/rag/service";
import { RagSearchSchema } from "@/lib/validators/rag";

/**
 * 执行 RAG 检索
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const parsed = RagSearchSchema.parse(await request.json());
    const result = await retrieveRagContext(session.user.id, parsed, {
      source: 'rag-search',
    });
    return NextResponse.json(result);
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json({ error: "检索参数错误", details: error.errors }, { status: 400 });
    }
    console.error("[RAG Search] 检索失败:", error);
    return NextResponse.json({ error: "检索失败，请稍后重试" }, { status: 500 });
  }
}
