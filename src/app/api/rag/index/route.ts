/**
 * /api/rag/index - 创建与查询向量索引任务
 *
 * POST 只负责入队并触发进程内 worker，立即返回任务 ID；
 * GET 按 taskId 返回当前用户的任务状态，供前端轮询。
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  enqueueRagIndexJob,
  getRagIndexJob,
  scheduleRagIndexWorker,
} from "@/lib/rag/index-jobs";
import { RagIndexSchema } from "@/lib/validators/rag";

/**
 * 创建索引任务
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = RagIndexSchema.parse(body);
    const task = await enqueueRagIndexJob(session.user.id, parsed.limit);
    // 常驻进程内异步执行；部署到无常驻进程平台时需外部 worker 定期驱动
    scheduleRagIndexWorker();
    return NextResponse.json(task, { status: 202 });
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json({ error: "索引参数错误", details: error.errors }, { status: 400 });
    }
    console.error("[RAG Index] 创建索引任务失败:", error);
    return NextResponse.json({ error: "索引任务创建失败，请稍后重试" }, { status: 500 });
  }
}

/**
 * 查询索引任务状态
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const taskId = new URL(request.url).searchParams.get("taskId")?.trim();
    if (!taskId) {
      return NextResponse.json({ error: "缺少任务 ID" }, { status: 400 });
    }

    const task = await getRagIndexJob(session.user.id, taskId);
    if (!task) {
      return NextResponse.json({ error: "任务不存在或无权访问" }, { status: 404 });
    }
    return NextResponse.json(task);
  } catch (error) {
    console.error("[RAG Index] 查询索引任务失败:", error);
    return NextResponse.json({ error: "查询任务失败，请稍后重试" }, { status: 500 });
  }
}
