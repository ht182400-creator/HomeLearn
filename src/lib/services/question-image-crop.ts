/**
 * 按题裁剪 OCR 页面图片，并把图片 HTML 写回题目内容。
 *
 * OCR 文本只作为辅助兜底，原题图形以页面截图为准，避免几何图、表格被识别成方框。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getLocalOcrPythonPath } from './local-ocr';
import type { OcrLine, OcrPage } from './local-ocr';
import type { QuestionBlock } from './question-identifier';

const execFileAsync = promisify(execFile);

/** 裁剪脚本路径 */
const CROP_SCRIPT = path.join(process.cwd(), 'scripts', 'crop_questions.py');
/** 裁剪进程默认超时（毫秒） */
const DEFAULT_CROP_TIMEOUT_MS = 120000;
/** 可由环境变量覆盖裁剪进程超时 */
const configuredCropTimeoutMs = Number(process.env.PADDLE_OCR_CROP_TIMEOUT_MS);
/** 裁剪进程实际超时（毫秒） */
const CROP_TIMEOUT_MS = Number.isFinite(configuredCropTimeoutMs) && configuredCropTimeoutMs > 0
  ? Math.floor(configuredCropTimeoutMs)
  : DEFAULT_CROP_TIMEOUT_MS;
/** 裁剪 stdout 最大缓冲区，每题图片转 Base64 后可能较大 */
const CROP_MAX_BUFFER_BYTES = 50 * 1024 * 1024;
/** 裁剪请求文件名 */
const CROP_REQUEST_FILE = 'crop_request.json';
/** 题号识别正则：支持 1. / (1) / ① / 第1题 / 一、 等格式 */
const QUESTION_NUMBER_REGEX = /^(?:第\s*)?(\d+)[.、．)）](?!\d)|^\((\d+)\)|^([①②③④⑤⑥⑦⑧⑨⑩])|^第\s*(\d+)\s*[题问]|^([一二三四五六七八九十]+)[、．.]/;
/** 单题最多附加图片数，避免题目内容超过数据库字段上限 */
const MAX_IMAGES_PER_QUESTION = 2;
/** 单张图片 Data URL 最大字符数，超过后跳过 */
const MAX_IMAGE_DATA_URL_LENGTH = 220000;
/** 题目内容最大字符数，与题库校验保持一致 */
const MAX_QUESTION_CONTENT_CHARS = 490000;
/** 裁剪区域纵向留白（像素），保留题号上下方图形 */
const CROP_PADDING_Y = 14;
/** 相邻题目裁剪边界回退像素，避免把下一题题号截进来 */
const CROP_BOUNDARY_GAP = 2;
/** 裁剪区域最小高度（像素），避免题干很短时截断图形 */
const MIN_CROP_HEIGHT = 96;
/** 图片 HTML 内联样式 */
const IMAGE_STYLE = 'max-width:100%;height:auto;display:block;margin:8px 0;border:1px solid #e5e7eb;border-radius:4px;';
/** 题目原图容器类名 */
const IMAGE_CONTAINER_CLASS = 'ocr-question-images';
/** OCR 文本折叠容器类名 */
const FALLBACK_CONTAINER_CLASS = 'ocr-question-fallback';
/** JPEG Data URL 校验正则 */
const JPEG_DATA_URL_REGEX = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
/** 中文数字映射 */
const CHINESE_DIGITS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
/** 中文数字章节标题正则 */
const CHINESE_SECTION_REGEX = /^[一二三四五六七八九十]+$/;
/** 章节标题最大文本长度，超过后按正式题目处理 */
const SECTION_HEADER_MAX_TEXT_LENGTH = 40;
/** 章节标题与下一题的最大纵向间距（像素） */
const SECTION_HEADER_MAX_GAP_Y = 160;
/** 圈号数字映射 */
const CIRCLED_DIGITS: Record<string, string> = {
  '①': '1', '②': '2', '③': '3', '④': '4', '⑤': '5',
  '⑥': '6', '⑦': '7', '⑧': '8', '⑨': '9', '⑩': '10',
};

/** OCR 行按题分组后的裁剪区域 */
interface QuestionLineGroup {
  /** 裁剪结果映射键 */
  key: string;
  /** 页码 */
  pageNumber: number;
  /** 归一化题号 */
  number: string;
  /** 原始题号，用于区分中文章节标题 */
  rawNumber: string;
  /** 裁剪矩形 [x1, y1, x2, y2] */
  rect: [number, number, number, number];
  /** 分组内 OCR 文本，用于调试与日志 */
  text: string;
}

/** 题目对应的裁剪引用 */
interface QuestionCropRef {
  key: string;
  pageNumber: number;
}

/** Python 裁剪脚本返回的单张图片 */
interface CroppedImage {
  key: string;
  pageNumber: number;
  rect: [number, number, number, number];
  dataUrl: string;
  width: number;
  height: number;
}

/** Python 裁剪脚本 stdout JSON */
interface CropScriptResult {
  ok: boolean;
  error?: string;
  images?: CroppedImage[];
}

/** 附加图片后的返回结果 */
export interface QuestionImageResult {
  questions: QuestionBlock[];
  imageCount: number;
  warning?: string;
}

/**
 * 把中文数字或圈号数字归一化为阿拉伯数字，便于跨题号格式匹配。
 */
function toArabicNumber(value: string): string {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  if (CIRCLED_DIGITS[trimmed]) return CIRCLED_DIGITS[trimmed];

  if (/^[一二三四五六七八九十]+$/.test(trimmed)) {
    if (trimmed === '十') return '10';
    const tenIndex = trimmed.indexOf('十');
    if (tenIndex === 0) {
      const ones = CHINESE_DIGITS[trimmed.slice(1)] ?? 0;
      return String(10 + ones);
    }
    if (tenIndex > 0) {
      const tens = CHINESE_DIGITS[trimmed.slice(0, tenIndex)] ?? 0;
      const ones = CHINESE_DIGITS[trimmed.slice(tenIndex + 1)] ?? 0;
      return String(tens * 10 + ones);
    }
    return String(CHINESE_DIGITS[trimmed] ?? trimmed);
  }

  return trimmed;
}

/**
 * 归一化题号，去掉“第/题/括号/标点”等装饰字符。
 */
export function normalizeQuestionNumber(value: string | null | undefined): string {
  if (!value) return '';
  const cleaned = value.trim()
    .replace(/^[（(]/, '')
    .replace(/[）)]$/, '')
    .replace(/^第\s*/, '')
    .replace(/\s*题$/, '');
  return toArabicNumber(cleaned);
}

/**
 * 从 OCR 文本行开头提取原始题号，非题号行返回空字符串。
 */
function detectRawQuestionNumber(text: string): string {
  const match = QUESTION_NUMBER_REGEX.exec(text.trim());
  if (!match) return '';
  return match[1] || match[2] || match[3] || match[4] || match[5] || '';
}

/**
 * 从 OCR 文本行开头提取归一化题号，非题号行返回空字符串。
 */
export function detectQuestionNumber(text: string): string {
  return normalizeQuestionNumber(detectRawQuestionNumber(text));
}

/**
 * 按页面纵坐标与横坐标排序 OCR 行，尽量还原阅读顺序。
 */
function sortLinesByReadingOrder(lines: OcrLine[]): OcrLine[] {
  return lines
    .filter((line) => line?.text?.trim() && Array.isArray(line.box))
    .sort((left, right) => {
      const leftBox = left.box as [number, number, number, number];
      const rightBox = right.box as [number, number, number, number];
      return leftBox[1] - rightBox[1] || leftBox[0] - rightBox[0];
    });
}

/** 按题号分组后尚未计算裁剪边界的中间结构 */
interface RawQuestionLineGroup {
  page: OcrPage;
  groupIndex: number;
  rawNumber: string;
  lines: OcrLine[];
}

/**
 * 取一组 OCR 行中最靠上的 y 坐标，作为下一题的起始边界。
 */
function getGroupStartY(lines: OcrLine[]): number {
  const ys = lines
    .filter((line) => Array.isArray(line.box))
    .map((line) => (line.box as [number, number, number, number])[1]);
  return ys.length > 0 ? Math.min(...ys) : 0;
}

/**
 * 取一组 OCR 行中最靠下的 y 坐标，作为页面高度缺失时的兜底。
 */
function getGroupBottomY(lines: OcrLine[]): number {
  const ys = lines
    .filter((line) => Array.isArray(line.box))
    .map((line) => (line.box as [number, number, number, number])[3]);
  return ys.length > 0 ? Math.max(...ys) : 0;
}

/**
 * 根据一组 OCR 行和下一题边界生成整页宽度的裁剪矩形。
 *
 * 底边优先取下一题题号行的上边界，因此无文字的图形、选项框也会包含在截图内。
 */
function createLineGroup(
  page: OcrPage,
  groupIndex: number,
  rawNumber: string,
  lines: OcrLine[],
  boundaryY: number
): QuestionLineGroup {
  const boxes = lines
    .filter((line) => Array.isArray(line.box))
    .map((line) => line.box as [number, number, number, number]);
  const minY = Math.min(...boxes.map((box) => box[1]));
  const maxY = Math.max(...boxes.map((box) => box[3]));
  const pageWidth = page.width > 0 ? page.width : Math.max(...boxes.map((box) => box[2]));
  const pageHeight = page.height > 0 ? page.height : Math.max(...boxes.map((box) => box[3]));

  let y1 = Math.max(0, Math.floor(minY - CROP_PADDING_Y));
  const ownBottom = Math.min(pageHeight, Math.floor(maxY + CROP_PADDING_Y));
  // 延伸到下一题前；最后一题延伸到页面底部，避免截掉题后的图形与选项
  let y2 = Math.max(ownBottom, Math.min(pageHeight, Math.floor(boundaryY - CROP_BOUNDARY_GAP)));
  if (y2 - y1 < MIN_CROP_HEIGHT) {
    // 高度不足时只向上扩展，绝不越过下一题边界
    y1 = Math.max(0, Math.min(y1, y2 - MIN_CROP_HEIGHT));
  }

  return {
    key: `${page.pageNumber}-${groupIndex}`,
    pageNumber: page.pageNumber,
    number: normalizeQuestionNumber(rawNumber),
    rawNumber,
    rect: [0, y1, pageWidth, Math.max(y1 + 1, y2)],
    text: lines.map((line) => line.text).join('\n'),
  };
}

/**
 * 按题号把每页 OCR 行分组，并生成对应的裁剪请求数据。
 */
export function buildQuestionLineGroups(pages: OcrPage[]): QuestionLineGroup[] {
  const rawGroups: RawQuestionLineGroup[] = [];
  const sortedPages = [...pages].sort((left, right) => left.pageNumber - right.pageNumber);

  for (const page of sortedPages) {
    const lines = sortLinesByReadingOrder(page.lines);
    let groupIndex = 0;
    let currentNumber = '';
    let currentLines: OcrLine[] = [];

    const flush = () => {
      if (!currentNumber || currentLines.length === 0) return;
      rawGroups.push({ page, groupIndex, rawNumber: currentNumber, lines: currentLines });
      groupIndex += 1;
      currentNumber = '';
      currentLines = [];
    };

    for (const line of lines) {
      const rawNumber = detectRawQuestionNumber(line.text);
      if (rawNumber) {
        flush();
        currentNumber = rawNumber;
        currentLines = [line];
      } else if (currentNumber) {
        currentLines.push(line);
      }
    }
    flush();
  }

  const groups = rawGroups.map((raw, index) => {
    const next = rawGroups[index + 1];
    const boundaryY = next && next.page.pageNumber === raw.page.pageNumber
      ? getGroupStartY(next.lines)
      : (raw.page.height > 0 ? raw.page.height : getGroupBottomY(raw.lines));
    return createLineGroup(raw.page, raw.groupIndex, raw.rawNumber, raw.lines, boundaryY);
  });

  // 中文章节标题（如“一、选择题”）后紧跟正式题号时不作为题目裁剪
  return groups.filter((group, index) => {
    if (!CHINESE_SECTION_REGEX.test(group.rawNumber)) return true;
    if (group.text.replace(/\s/g, '').length > SECTION_HEADER_MAX_TEXT_LENGTH) return true;
    const next = groups[index + 1];
    if (!next || next.pageNumber !== group.pageNumber) return true;
    return next.rect[1] - group.rect[3] > SECTION_HEADER_MAX_GAP_Y;
  });
}

/**
 * 把 OCR 行分组映射到题目索引，优先按题号匹配，题号缺失时按文档顺序兜底。
 */
export function mapGroupsToQuestions(
  groups: QuestionLineGroup[],
  questions: QuestionBlock[]
): Map<number, QuestionCropRef[]> {
  const result = new Map<number, QuestionCropRef[]>();
  if (groups.length === 0 || questions.length === 0) return result;

  const numbers = questions.map((question) => normalizeQuestionNumber(question.number));
  const hasNumber = numbers.some(Boolean);

  const append = (questionIndex: number, group: QuestionLineGroup) => {
    const refs = result.get(questionIndex) ?? [];
    if (refs.length >= MAX_IMAGES_PER_QUESTION) return;
    refs.push({ key: group.key, pageNumber: group.pageNumber });
    result.set(questionIndex, refs);
  };

  if (!hasNumber) {
    groups.slice(0, questions.length).forEach((group, index) => append(index, group));
    return result;
  }

  let cursor = 0;
  for (const group of groups) {
    let matched = -1;
    for (let index = cursor; index < questions.length; index += 1) {
      if (numbers[index] && numbers[index] === group.number) {
        matched = index;
        break;
      }
      // 题目没有题号时，按当前游标顺序兜底，避免整张试卷漏图
      if (!numbers[index] && index === cursor) {
        matched = index;
        break;
      }
    }
    if (matched >= 0) {
      append(matched, group);
      cursor = matched + 1;
    }
  }

  return result;
}

/**
 * 构造 Python 裁剪脚本请求，只传页面图片信息与需要的题号区域。
 */
export function buildCropRequest(
  pages: OcrPage[],
  refs: QuestionCropRef[],
  groups?: QuestionLineGroup[]
): { pages: { pageNumber: number; imageFile: string }[]; crops: (QuestionCropRef & { rect: [number, number, number, number] })[] } {
  const lineGroups = groups ?? buildQuestionLineGroups(pages);
  const groupMap = new Map(lineGroups.map((group) => [group.key, group]));
  const crops = refs
    .map((ref) => {
      const group = groupMap.get(ref.key);
      return group ? { ...ref, rect: group.rect } : null;
    })
    .filter((crop): crop is QuestionCropRef & { rect: [number, number, number, number] } => crop !== null);

  return {
    pages: pages.map((page) => ({ pageNumber: page.pageNumber, imageFile: page.imageFile })),
    crops,
  };
}

/**
 * 调用本地 Python 脚本按题裁剪页面图片。
 *
 * @param request 裁剪请求
 * @param ocrOutputDir OCR 页面图片所在目录
 */
async function cropQuestionImages(
  request: ReturnType<typeof buildCropRequest>,
  ocrOutputDir: string
): Promise<Map<string, CroppedImage>> {
  const requestPath = path.join(ocrOutputDir, CROP_REQUEST_FILE);
  await fs.writeFile(requestPath, JSON.stringify(request), 'utf8');

  const { stdout } = await execFileAsync(
    getLocalOcrPythonPath(),
    [CROP_SCRIPT, '--request', requestPath, '--output-dir', ocrOutputDir],
    {
      timeout: CROP_TIMEOUT_MS,
      maxBuffer: CROP_MAX_BUFFER_BYTES,
      windowsHide: true,
    }
  );

  let parsed: CropScriptResult;
  try {
    parsed = JSON.parse(stdout.trim()) as CropScriptResult;
  } catch {
    throw new Error('图片裁剪脚本返回格式异常');
  }
  if (!parsed.ok) {
    throw new Error(parsed.error || '图片裁剪失败');
  }

  return new Map(
    (parsed.images ?? [])
      .filter((image) => image?.key && JPEG_DATA_URL_REGEX.test(image.dataUrl ?? ''))
      .map((image) => [image.key, image])
  );
}

/**
 * 转义 OCR 文本，避免识别内容中的尖括号破坏题库 HTML。
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 把图片 HTML 与 OCR 文本兜底合并为题目内容。
 */
export function buildQuestionContentWithImage(text: string, dataUrls: string[]): string {
  const validUrls = dataUrls
    .filter((url) => JPEG_DATA_URL_REGEX.test(url) && url.length <= MAX_IMAGE_DATA_URL_LENGTH)
    .slice(0, MAX_IMAGES_PER_QUESTION);
  if (validUrls.length === 0) return text;

  const images = validUrls
    .map((url) => `<img src="${url}" alt="题目原图" style="${IMAGE_STYLE}" />`)
    .join('');
  const html = `<div class="${IMAGE_CONTAINER_CLASS}">${images}</div>`
    + `<details class="${FALLBACK_CONTAINER_CLASS}"><summary>识别文字（辅助）</summary>`
    + `<pre style="white-space:pre-wrap;">${escapeHtml(text)}</pre></details>`;

  // 内容过长会导致题库接口校验失败，此时退回 OCR 文本，保证导入链路不中断
  return html.length <= MAX_QUESTION_CONTENT_CHARS ? html : text;
}

/**
 * 为 OCR 题目附加页面裁剪图片；失败时保留原 OCR 文本并返回告警。
 *
 * @param questions 已识别题目
 * @param pages OCR 页面结构
 * @param ocrOutputDir OCR 页面图片目录
 */
export async function attachQuestionImages(
  questions: QuestionBlock[],
  pages: OcrPage[],
  ocrOutputDir: string
): Promise<QuestionImageResult> {
  if (questions.length === 0 || pages.length === 0) {
    return { questions, imageCount: 0 };
  }

  try {
    const groups = buildQuestionLineGroups(pages);
    if (groups.length === 0) {
      return { questions, imageCount: 0 };
    }

    const refsByQuestion = mapGroupsToQuestions(groups, questions);
    if (refsByQuestion.size === 0) {
      return { questions, imageCount: 0, warning: '题号未匹配到页面区域，已保留 OCR 文字' };
    }

    const refs = Array.from(refsByQuestion.values()).flat();
    const request = buildCropRequest(pages, refs, groups);
    const images = await cropQuestionImages(request, ocrOutputDir);

    let imageCount = 0;
    const nextQuestions = questions.map((question, index) => {
      const refsForQuestion = refsByQuestion.get(index) ?? [];
      const dataUrls = refsForQuestion
        .map((ref) => images.get(ref.key)?.dataUrl ?? '')
        .filter(Boolean);
      if (dataUrls.length === 0) return question;

      const content = buildQuestionContentWithImage(question.content, dataUrls);
      if (content === question.content) return question;
      imageCount += dataUrls.length;
      return { ...question, content };
    });

    return { questions: nextQuestions, imageCount };
  } catch (error) {
    console.error('按题裁剪图片失败，已保留 OCR 文本:', error);
    return {
      questions,
      imageCount: 0,
      warning: '按题裁剪图片失败，已保留 OCR 识别文字',
    };
  }
}
