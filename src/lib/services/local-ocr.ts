/**
 * 本地 OCR 服务：调用项目虚拟环境中的 PaddleOCR（PP-OCRv5 移动端模型）识别扫描版 PDF。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** 虚拟环境 Python 相对路径 */
const VENV_PYTHON_RELATIVE = path.join(
  '.venv-ocr',
  process.platform === 'win32' ? path.join('Scripts', 'python.exe') : path.join('bin', 'python')
);
/** Python 解释器路径，可由 PADDLE_OCR_PYTHON 覆盖 */
const PADDLE_OCR_PYTHON = process.env.PADDLE_OCR_PYTHON || path.join(process.cwd(), VENV_PYTHON_RELATIVE);
/** Python OCR 入口脚本 */
const PADDLE_OCR_SCRIPT = path.join(process.cwd(), 'scripts', 'ocr_pdf.py');
/** 单次 OCR 默认超时（毫秒），扫描件按页识别，默认预留 15 分钟 */
const DEFAULT_PADDLE_OCR_TIMEOUT_MS = 900000;
/** 可由环境变量覆盖单次 OCR 超时，便于大页数 PDF 调整 */
const configuredOcrTimeoutMs = Number(process.env.PADDLE_OCR_TIMEOUT_MS);
/** 单次 OCR 实际超时（毫秒） */
const PADDLE_OCR_TIMEOUT_MS = Number.isFinite(configuredOcrTimeoutMs) && configuredOcrTimeoutMs > 0
  ? Math.floor(configuredOcrTimeoutMs)
  : DEFAULT_PADDLE_OCR_TIMEOUT_MS;
/** Python stdout 最大缓冲区，避免 Markdown 文本过大被截断 */
const PADDLE_OCR_MAX_BUFFER_BYTES = 20 * 1024 * 1024;
/** 临时目录前缀 */
const TEMP_DIR_PREFIX = 'homlearn-ocr-';

/** OCR 识别到的单行文本及页面坐标 */
export interface OcrLine {
  text: string;
  box: [number, number, number, number] | null;
}

/** OCR 识别到的页面结构 */
export interface OcrPage {
  pageNumber: number;
  imageFile: string;
  width: number;
  height: number;
  lines: OcrLine[];
}

/** Python OCR stdout JSON 结构 */
interface LocalOcrResult {
  ok: boolean;
  error?: string;
  pageCount?: number;
  text?: string;
  pages?: OcrPage[];
}

/** OCR 调用可选项 */
export interface LocalOcrOptions {
  /** 外部提供的工作目录；页面图片写入其 output 子目录，提供后由调用方负责清理 */
  outputDir?: string;
}

/** OCR 识别结果 */
export interface LocalOcrOutput {
  text: string;
  pageCount: number;
  pages: OcrPage[];
}

/**
 * 本地 OCR 业务异常，携带可直接展示给用户的中文信息
 */
export class LocalOcrError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LocalOcrError';
  }
}

/**
 * 获取本地 Python 解释器路径，供裁剪脚本复用
 */
export function getLocalOcrPythonPath(): string {
  return PADDLE_OCR_PYTHON;
}

/**
 * 检查本地 OCR 的可执行文件与脚本是否齐全
 */
export async function isLocalOcrAvailable(): Promise<boolean> {
  try {
    await fs.access(PADDLE_OCR_PYTHON);
    await fs.access(PADDLE_OCR_SCRIPT);
    return true;
  } catch {
    return false;
  }
}

/**
 * 用本地 PaddleOCR 识别扫描版 PDF
 *
 * @param pdfBuffer PDF 文件字节
 * @param options 可传入外部输出目录，便于调用方继续裁剪页面图片
 */
export async function recognizePdfWithLocalOcr(
  pdfBuffer: Buffer,
  options: LocalOcrOptions = {}
): Promise<LocalOcrOutput> {
  const ownsTempDir = !options.outputDir;
  const tempDir = options.outputDir ?? await fs.mkdtemp(path.join(os.tmpdir(), TEMP_DIR_PREFIX));
  try {
    if (!await isLocalOcrAvailable()) {
      throw new LocalOcrError('本地 PaddleOCR 未就绪，请先在项目目录安装 .venv-ocr 环境');
    }

    const pdfPath = path.join(tempDir, 'input.pdf');
    const outputDir = path.join(tempDir, 'output');
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(pdfPath, pdfBuffer);

    const { stdout } = await execFileAsync(
      PADDLE_OCR_PYTHON,
      [PADDLE_OCR_SCRIPT, '--pdf', pdfPath, '--output-dir', outputDir],
      {
        timeout: PADDLE_OCR_TIMEOUT_MS,
        maxBuffer: PADDLE_OCR_MAX_BUFFER_BYTES,
        windowsHide: true,
      }
    );

    let parsed: LocalOcrResult;
    try {
      parsed = JSON.parse(stdout.trim()) as LocalOcrResult;
    } catch {
      throw new LocalOcrError('本地 OCR 返回格式异常，无法解析识别结果');
    }

    if (!parsed.ok || !parsed.text) {
      throw new LocalOcrError(parsed.error || '本地 OCR 未识别到有效文本');
    }

    return {
      text: parsed.text,
      pageCount: parsed.pageCount ?? 0,
      pages: parsed.pages ?? [],
    };
  } catch (error) {
    if (error instanceof LocalOcrError) throw error;
    console.error('本地 OCR 调用异常:', error);
    throw new LocalOcrError('本地 OCR 调用异常，请检查 PaddleOCR 环境后重试');
  } finally {
    // 外部传入目录时由调用方清理；自创建目录在此清理
    if (ownsTempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
