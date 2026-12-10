/**
 * 自动生成举一反三 - 错题入库时自动触发
 * POST /api/ai/similar/auto
 * 
 * 此接口设计为内部调用，在错题入库流程中触发
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateSimilarForQuestion } from "@/lib/services/similar-question-generator";

export async function POST(request: NextRequest) {
  try {
    // 验证内部调用（可以添加简单的密钥验证）
    const apiSecret = request.headers.get("x-api-secret");
    const expectedSecret = process.env.INTERNAL_API_SECRET || "homelearn-internal";
    
    if (apiSecret !== expectedSecret) {
      return NextResponse.json({ error: "无权限" }, { status: 401 });
    }

    const body = await request.json();
    const { wrongQuestionId } = body;

    if (!wrongQuestionId) {
      return NextResponse.json(
        { error: "缺少参数: wrongQuestionId" },
        { status: 400 }
      );
    }

    // 获取错题信息
    const wrongQuestion = await prisma.wrongQuestion.findFirst({
      where: { id: wrongQuestionId },
      include: {
        question: true,
        child: true,
      },
    });

    if (!wrongQuestion) {
      return NextResponse.json({ error: "错题不存在" }, { status: 404 });
    }

    // 异步生成（不阻塞响应）
    // 注意：在生产环境中，应该使用任务队列（如 BullMQ）来处理异步任务
    generateSimilarForQuestion(
      wrongQuestion.questionId,
      wrongQuestion.childId,
      wrongQuestion.child.userId
    ).catch(console.error);

    return NextResponse.json({
      success: true,
      message: "变式题生成任务已提交",
      data: {
        wrongQuestionId,
        questionId: wrongQuestion.questionId,
        childId: wrongQuestion.childId,
      },
    });

  } catch (error) {
    console.error("自动生成举一反三API错误:", error);
    return NextResponse.json(
      { error: "服务器内部错误" },
      { status: 500 }
    );
  }
}