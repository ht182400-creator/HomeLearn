/**
 * POST /api/catalog/bind - 绑定题目到教材版本与校内考点
 *
 * 覆盖式更新绑定关系；绑定变化后删除旧向量，等待重新索引。
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/db";
import { BindCatalogSchema } from "@/lib/validators/rag";

/**
 * 更新题目目录绑定
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }
    const parsed = BindCatalogSchema.parse(await request.json());

    const question = await prisma.question.findFirst({
      where: { id: parsed.questionId, userId: session.user.id },
      select: { id: true },
    });
    if (!question) {
      return NextResponse.json({ error: "题目不存在或无权操作" }, { status: 404 });
    }

    const [editions, keyPoints] = await Promise.all([
      parsed.editionIds.length > 0
        ? prisma.textbookEdition.findMany({
            where: { id: { in: parsed.editionIds }, userId: session.user.id },
            select: { id: true },
          })
        : Promise.resolve([]),
      parsed.keyPointIds.length > 0
        ? prisma.schoolKeyPoint.findMany({
            where: { id: { in: parsed.keyPointIds }, userId: session.user.id },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);
    if (editions.length !== parsed.editionIds.length || keyPoints.length !== parsed.keyPointIds.length) {
      return NextResponse.json({ error: "教材版本或考点不存在或无权使用" }, { status: 400 });
    }

    await prisma.$transaction([
      prisma.questionTextbookEdition.deleteMany({ where: { questionId: question.id } }),
      prisma.questionKeyPoint.deleteMany({ where: { questionId: question.id } }),
      prisma.questionEmbedding.deleteMany({ where: { questionId: question.id } }),
      ...(editions.length > 0
        ? [prisma.questionTextbookEdition.createMany({
            data: editions.map((item) => ({ questionId: question.id, editionId: item.id })),
          })]
        : []),
      ...(keyPoints.length > 0
        ? [prisma.questionKeyPoint.createMany({
            data: keyPoints.map((item) => ({ questionId: question.id, keyPointId: item.id })),
          })]
        : []),
    ]);

    return NextResponse.json({ success: true, editionCount: editions.length, keyPointCount: keyPoints.length });
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json({ error: "绑定参数错误", details: error.errors }, { status: 400 });
    }
    console.error("[Catalog] 绑定失败:", error);
    return NextResponse.json({ error: "绑定失败，请稍后重试" }, { status: 500 });
  }
}
