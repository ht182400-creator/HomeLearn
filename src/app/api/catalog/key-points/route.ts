/**
 * /api/catalog/key-points - 校内考点维护
 *
 * GET 列出当前用户考点；POST 新增考点，编码按用户唯一。
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/db";
import { CreateSchoolKeyPointSchema } from "@/lib/validators/rag";

/**
 * 列出校内考点
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }
    const editionId = request.nextUrl.searchParams.get("editionId") || undefined;
    const keyPoints = await prisma.schoolKeyPoint.findMany({
      where: {
        userId: session.user.id,
        ...(editionId ? { editionId } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        edition: { select: { id: true, name: true } },
      },
      orderBy: [{ level: "asc" }, { createdAt: "desc" }],
    });
    return NextResponse.json({ keyPoints });
  } catch (error) {
    console.error("[Catalog] 查询考点失败:", error);
    return NextResponse.json({ error: "查询考点失败" }, { status: 500 });
  }
}

/**
 * 新增校内考点
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }
    const parsed = CreateSchoolKeyPointSchema.parse(await request.json());
    const subject = await prisma.subject.findUnique({ where: { id: parsed.subjectId } });
    if (!subject) {
      return NextResponse.json({ error: "学科不存在" }, { status: 400 });
    }
    if (parsed.editionId) {
      const edition = await prisma.textbookEdition.findFirst({
        where: { id: parsed.editionId, userId: session.user.id },
      });
      if (!edition) {
        return NextResponse.json({ error: "教材版本不存在或无权使用" }, { status: 400 });
      }
    }
    if (parsed.parentId) {
      const parent = await prisma.schoolKeyPoint.findFirst({
        where: { id: parsed.parentId, userId: session.user.id },
      });
      if (!parent) {
        return NextResponse.json({ error: "父级考点不存在或无权使用" }, { status: 400 });
      }
    }
    const keyPoint = await prisma.schoolKeyPoint.create({
      data: {
        ...parsed,
        userId: session.user.id,
      },
    });
    return NextResponse.json({ keyPoint }, { status: 201 });
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json({ error: "考点参数错误", details: error.errors }, { status: 400 });
    }
    if (error?.code === "P2002") {
      return NextResponse.json({ error: "该考点编码已存在" }, { status: 409 });
    }
    console.error("[Catalog] 新增考点失败:", error);
    return NextResponse.json({ error: "新增考点失败" }, { status: 500 });
  }
}
