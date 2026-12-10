/**
 * PDF 文本提取服务 - 使用 pdfjs-dist
 */
import path from 'node:path'

/**
 * 安装 PDF.js 在 Node 环境需要的轻量画布 API 占位。
 * 仅覆盖文字提取链路，不引入 canvas 原生依赖，也不支持页面渲染。
 */
function installPdfJsNodePolyfills(): void {
  const scope = globalThis as any

  if (!scope.DOMMatrix) {
    class MinimalDomMatrix {
      a = 1
      b = 0
      c = 0
      d = 1
      e = 0
      f = 0

      /** 支持 PDF.js 传入的 6/16 位变换矩阵 */
      constructor(values?: number[] | string) {
        if (!Array.isArray(values)) return
        const matrix = values.length === 16
          ? [values[0], values[1], values[4], values[5], values[12], values[13]]
          : values
        if (matrix.length >= 6) {
          [this.a, this.b, this.c, this.d, this.e, this.f] = matrix.slice(0, 6).map(Number)
        }
      }

      /** 平移当前矩阵 */
      translate(tx = 0, ty = 0): this {
        this.e += this.a * tx + this.c * ty
        this.f += this.b * tx + this.d * ty
        return this
      }

      /** 缩放当前矩阵 */
      scale(sx = 1, sy = sx, ox = 0, oy = 0): this {
        this.a *= sx
        this.b *= sx
        this.c *= sy
        this.d *= sy
        this.e += ox - sx * ox
        this.f += oy - sy * oy
        return this
      }

      /** 与另一个矩阵相乘 */
      multiply(other: MinimalDomMatrix | number[]): this {
        const matrix = other instanceof MinimalDomMatrix ? other : new MinimalDomMatrix(other)
        const a = this.a * matrix.a + this.c * matrix.b
        const b = this.b * matrix.a + this.d * matrix.b
        const c = this.a * matrix.c + this.c * matrix.d
        const d = this.b * matrix.c + this.d * matrix.d
        const e = this.a * matrix.e + this.c * matrix.f + this.e
        const f = this.b * matrix.e + this.d * matrix.f + this.f
        Object.assign(this, { a, b, c, d, e, f })
        return this
      }

      /** 返回逆矩阵，奇异矩阵按单位矩阵处理 */
      inverse(): MinimalDomMatrix {
        const determinant = this.a * this.d - this.b * this.c || 1
        return new MinimalDomMatrix([
          this.d / determinant,
          -this.b / determinant,
          -this.c / determinant,
          this.a / determinant,
          (this.c * this.f - this.d * this.e) / determinant,
          (this.b * this.e - this.a * this.f) / determinant,
        ])
      }

      /** 变换坐标点 */
      transformPoint(point: { x: number; y: number }): { x: number; y: number } {
        return {
          x: this.a * point.x + this.c * point.y + this.e,
          y: this.b * point.x + this.d * point.y + this.f,
        }
      }
    }
    scope.DOMMatrix = MinimalDomMatrix
  }

  if (!scope.Path2D) {
    class MinimalPath2D {
      /** 渲染路径占位方法，文字提取链路不会调用 */
      addPath(): void {}
      closePath(): void {}
      moveTo(): void {}
      lineTo(): void {}
      bezierCurveTo(): void {}
      quadraticCurveTo(): void {}
      arc(): void {}
      arcTo(): void {}
      ellipse(): void {}
      rect(): void {}
      roundRect(): void {}
    }
    scope.Path2D = MinimalPath2D
  }
}

installPdfJsNodePolyfills()

const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js')

/** pdfjs-dist CMaps 资源目录名 */
const CMAP_RESOURCE_DIR = 'cmaps'
/** pdfjs-dist 标准字体资源目录名 */
const STANDARD_FONT_RESOURCE_DIR = 'standard_fonts'

export interface PDFParseResult {
  text: string
  pageCount: number
}

/** PDF.js getDocument 所需的初始化参数 */
export interface PdfJsDocumentOptions {
  data: Uint8Array
  cMapUrl: string
  cMapPacked: boolean
  standardFontDataUrl: string
  useSystemFonts: boolean
}

/**
 * 解析 pdfjs-dist 内置资源目录并补上结尾分隔符
 */
function resolvePdfJsResourceDir(resourceDir: string): string {
  try {
    const pdfjsEntry = require.resolve('pdfjs-dist')
    const resourcePath = path.resolve(path.dirname(pdfjsEntry), '..', resourceDir)
    return resourcePath.endsWith(path.sep) || resourcePath.endsWith('/')
      ? resourcePath
      : `${resourcePath}${path.sep}`
  } catch (error) {
    console.error('解析 pdfjs-dist 资源目录失败:', error)
    throw new Error('PDF 解析依赖未就绪，请确认已安装 pdfjs-dist')
  }
}

/**
 * 构造 PDF.js 文档初始化参数，显式注入 CMap 与标准字体资源
 */
export function buildPdfDocumentOptions(buffer: Buffer): PdfJsDocumentOptions {
  return {
    data: new Uint8Array(buffer),
    cMapUrl: resolvePdfJsResourceDir(CMAP_RESOURCE_DIR),
    cMapPacked: true,
    standardFontDataUrl: resolvePdfJsResourceDir(STANDARD_FONT_RESOURCE_DIR),
    useSystemFonts: true,
  }
}

/**
 * 从 PDF Buffer 提取文本
 */
export async function extractTextFromPDF(buffer: Buffer): Promise<PDFParseResult> {
  // 加载 PDF
  const loadingTask = pdfjsLib.getDocument(buildPdfDocumentOptions(buffer))
  
  const pdf = await loadingTask.promise
  const pageCount = pdf.numPages
  const textParts: string[] = []
  
  // 提取每一页的文本
  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    
    // 提取文本
    const pageText = content.items
      .map((item: any) => item.str || '')
      .join(' ')
    
    textParts.push(pageText)
  }
  
  return {
    text: textParts.join('\n\n'),
    pageCount,
  }
}

/**
 * 清理提取的文本，保留换行以支撑题目分割
 */
export function cleanText(text: string): string {
  return text
    // 统一换行符，OCR 与 PDF 文本层都按行保留结构
    .replace(/\r\n?/g, '\n')
    // 压缩行内空格与制表符，不触碰换行
    .replace(/[ \t]+/g, ' ')
    // 去掉行尾空格，避免残留排版空白
    .replace(/[ \t]+\n/g, '\n')
    // 去掉汉字之间由 OCR 排版产生的空格
    .replace(/([\u4e00-\u9fa5])[ \t]+([\u4e00-\u9fa5])/g, '$1$2')
    // 移除除换行外的控制字符
    .replace(/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/g, '')
    // 限制连续空行，避免分割器把空行当作段落边界
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
