/**
 * PDF 解析与题目识别 API
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { extractTextFromPDF, cleanText } from '@/lib/services/pdf-parser'
import { identifyQuestionsFromText } from '@/lib/services/question-identifier'
import { isLocalOcrAvailable, recognizePdfWithLocalOcr } from '@/lib/services/local-ocr'
import type { OcrPage } from '@/lib/services/local-ocr'
import { attachQuestionImages } from '@/lib/services/question-image-crop'

/** 强制使用 Node.js 运行时，以便处理 Buffer 与服务端 fetch */
export const runtime = 'nodejs'

/** 默认单份 PDF 上限（MB），可由 NEXT_PUBLIC_PDF_MAX_UPLOAD_MB 覆盖 */
const DEFAULT_PDF_MAX_UPLOAD_MB = 50
/** 每 MB 对应字节数 */
const BYTES_PER_MB = 1024 * 1024
/** JSON 额外字段与编码开销预留（字节） */
const REQUEST_OVERHEAD_BYTES = 64 * 1024
/** 配置的最大上传字节数 */
const configuredMaxUploadMb = Number(process.env.NEXT_PUBLIC_PDF_MAX_UPLOAD_MB)
const PDF_MAX_UPLOAD_MB = Number.isFinite(configuredMaxUploadMb) && configuredMaxUploadMb > 0
  ? configuredMaxUploadMb
  : DEFAULT_PDF_MAX_UPLOAD_MB
const PDF_MAX_UPLOAD_BYTES = PDF_MAX_UPLOAD_MB * BYTES_PER_MB
/** Base64 请求体上限：原始体积约膨胀 4/3，再加字段开销 */
const PDF_MAX_REQUEST_BYTES = Math.ceil(PDF_MAX_UPLOAD_BYTES * 4 / 3) + REQUEST_OVERHEAD_BYTES
/** 判定“无有效文本”的最短长度 */
const MIN_VALID_TEXT_LENGTH = 10
/** OCR 临时工作目录前缀 */
const OCR_WORK_DIR_PREFIX = 'homlearn-pdf-parse-'
/** OCR 页面图片在临时工作目录中的子目录名，与 local-ocr.ts 保持一致 */
const OCR_OUTPUT_DIR_NAME = 'output'

// 请求体验证
const validateRequest = (body: any) => {
  const errors: string[] = []
  
  if (!body.pdfBase64 && !body.pdfUrl) {
    errors.push('请提供 PDF 文件（pdfBase64 或 pdfUrl）')
  }
  
  if (body.pdfBase64 && typeof body.pdfBase64 !== 'string') {
    errors.push('pdfBase64 必须是字符串')
  }
  
  // 验证科目
  if (body.subject) {
    const validSubjects = ['math', 'english', 'chinese', 'physics', 'chemistry', 'biology', 'history', 'geography', 'politics', 'other']
    if (!validSubjects.includes(body.subject)) {
      errors.push(`科目必须是以下之一: ${validSubjects.join(', ')}`)
    }
  }
  
  // 验证年级
  if (body.grade) {
    const validGrades = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '成人']
    if (!validGrades.includes(body.grade)) {
      errors.push(`年级必须是以下之一: ${validGrades.join(', ')}`)
    }
  }
  
  return {
    valid: errors.length === 0,
    errors,
  }
}

export async function POST(request: NextRequest) {
  // OCR 工作目录保留到图片裁剪结束，之后统一清理
  let ocrWorkDir: string | null = null

  try {
    // 先按声明长度拦截超大请求，避免整段读入内存
    const declaredLength = Number(request.headers.get('content-length') || 0)
    if (declaredLength > PDF_MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { error: `PDF 文件不能超过 ${PDF_MAX_UPLOAD_MB}MB` },
        { status: 413 }
      )
    }

    const body = await request.json()
    
    // 验证请求
    const validation = validateRequest(body)
    if (!validation.valid) {
      return NextResponse.json(
        { error: '验证失败', details: validation.errors },
        { status: 400 }
      )
    }
    
    const { pdfBase64, subject, grade, autoDetect = true } = body
    
    // 1. 解析 PDF
    let buffer: Buffer
    if (pdfBase64) {
      // 从 Base64 解码
      const base64Data = pdfBase64.replace(/^data:.*?;base64,/, '')
      buffer = Buffer.from(base64Data, 'base64')
    } else {
      // 从 URL 下载（未来扩展）
      return NextResponse.json(
        { error: 'PDF URL 下载暂不支持，请使用 Base64 上传' },
        { status: 400 }
      )
    }
    
    // 解码后再次校验实际文件大小，防止绕过 Content-Length
    if (buffer.length > PDF_MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `PDF 文件不能超过 ${PDF_MAX_UPLOAD_MB}MB` },
        { status: 413 }
      )
    }

    // 2. 提取文本；文本层为空时走本地 PaddleOCR 兜底
    const parsed = await extractTextFromPDF(buffer)
    let cleanedText = cleanText(parsed.text)
    let ocrUsed = false
    let ocrPageCount = 0
    let ocrPages: OcrPage[] = []

    if (!cleanedText || cleanedText.length < MIN_VALID_TEXT_LENGTH) {
      if (!await isLocalOcrAvailable()) {
        return NextResponse.json(
          { error: '该 PDF 为扫描件，文本层为空；本地 PaddleOCR 尚未就绪，请先安装 .venv-ocr 环境' },
          { status: 400 }
        )
      }

      ocrWorkDir = await fs.mkdtemp(path.join(os.tmpdir(), OCR_WORK_DIR_PREFIX))
      const ocrResult = await recognizePdfWithLocalOcr(buffer, { outputDir: ocrWorkDir })
      cleanedText = cleanText(ocrResult.text)
      ocrPageCount = ocrResult.pageCount
      ocrPages = ocrResult.pages
      ocrUsed = true

      if (!cleanedText || cleanedText.length < MIN_VALID_TEXT_LENGTH) {
        return NextResponse.json(
          { error: '本地 PaddleOCR 未识别到有效文本，请确认 PDF 图片清晰' },
          { status: 400 }
        )
      }
    }
    
    // 3. AI 题目识别
    let identified = await identifyQuestionsFromText(cleanedText, {
      subject,
      grade,
      autoDetect,
    })

    // 4. OCR 路径按题裁剪页面图片；失败时保留 OCR 文本，不影响导入
    let imageCount = 0
    let imageWarning: string | undefined
    if (ocrUsed && ocrWorkDir) {
      const imageResult = await attachQuestionImages(
        identified.questions,
        ocrPages,
        path.join(ocrWorkDir, OCR_OUTPUT_DIR_NAME)
      )
      identified = { ...identified, questions: imageResult.questions }
      imageCount = imageResult.imageCount
      imageWarning = imageResult.warning
    }

    // 5. 返回结果
    return NextResponse.json({
      success: true,
      file: {
        totalPages: parsed.pageCount,
        fileSize: buffer.length,
      },
      ocr: {
        used: ocrUsed,
        pageCount: ocrUsed ? ocrPageCount : 0,
        imageCount,
        warning: imageWarning,
      },
      analysis: {
        subject: identified.subject,
        subjectLabel: identified.subjectLabel,
        grade: identified.grade || grade || '',
        questionCount: identified.questions.length,
        confidence: identified.questions.length > 0 
          ? identified.questions.reduce((sum, q) => sum + q.confidence, 0) / identified.questions.length 
          : 0,
      },
      questions: identified.questions,
      rawText: identified.rawText,
      hasApiKey: identified.hasApiKey,
    })
    
  } catch (error: any) {
    console.error('PDF 解析 API 错误:', error)
    return NextResponse.json(
      { error: error.message || 'PDF 解析失败，请稍后重试' },
      { status: 500 }
    )
  } finally {
    // 页面图片与裁剪请求只用于本次解析，结束后立即清理
    if (ocrWorkDir) {
      await fs.rm(ocrWorkDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

// GET 请求返回 API 说明
export async function GET() {
  return NextResponse.json({
    name: 'PDF 解析与题目识别 API',
    version: '1.0',
    description: '解析 PDF 文件并使用 AI 识别题目结构',
    endpoints: {
      'POST /api/pdf-parse': {
        description: '解析 PDF 并识别题目',
        body: {
          pdfBase64: 'string (可选) - PDF 文件的 Base64 编码',
          pdfUrl: 'string (可选) - PDF 文件 URL（暂不支持）',
          subject: 'string (可选) - 科目代码',
          grade: 'string (可选) - 年级',
          autoDetect: 'boolean (可选, 默认 true) - 是否自动识别年级/科目',
        },
        responses: {
          success: '解析成功，返回识别结果',
          error: '解析失败',
        },
      },
    },
  })
}
