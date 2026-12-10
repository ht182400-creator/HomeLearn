/**
 * /api/catalog/textbook-editions - 教材版本维护
 *
 * GET 列出当前用户教材版本；POST 新增版本，编码按用户唯一。
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/db";
import { CreateTextbookEditionSchema } from "@/lib/validators/rag";

/**
 * 列出教材版本
 */
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }
    const editions = await prisma.textbookEdition.findMany({
      where: { userId: session.user.id },
      include: { subject: { select: { id: true, name: true, code: true } } },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ editions });
  } catch (error) {
    console.error("[Catalog] 查询教材版本失败:", error);
    return NextResponse.json({ error: "查询教材版本失败" }, { status: 500 });
  }
}

/**
 * 新增教材版本
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }
    const parsed = CreateTextbookEditionSchema.parse(await request.json());
    const subject = await prisma.subject.findUnique({ where: { id: parsed.subjectId } });
    if (!subject) {
      return NextResponse.json({ error: "学科不存在" }, { status: 400 });
    }
    const edition = await prisma.textbookEdition.create({
      data: {
        ...parsed,
        userId: session.user.id,
      },
    });
    return NextResponse.json({ edition }, { status: 201 });
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json({ error: "教材版本参数错误", details: error.errors }, { status: 400 });
    }
    if (error?.code === "P2002") {
      return NextResponse.json({ error: "该教材编码已存在" }, { status: 409 });
    }
    console.error("[Catalog] 新增教材版本失败:", error);
    return NextResponse.json({ error: "新增教材版本失败" }, { status: 500 });
  }
}
