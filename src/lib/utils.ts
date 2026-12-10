import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { normalizeMathForPreview } from '@/lib/solution/analysis-text';

/** LaTeX 命令到可读字符的映射，覆盖 TAL-SCQ5K 常见数学符号 */
const LATEX_COMMAND_REPLACEMENTS: Record<string, string> = {
  '\\neqslant': '≠',
  '\\nequal': '≠',
  '\\neq': '≠',
  '\\ne': '≠',
  '\\leqslant': '≤',
  '\\leq': '≤',
  '\\le': '≤',
  '\\geqslant': '≥',
  '\\geq': '≥',
  '\\ge': '≥',
  '\\varphi': 'φ',
  '\\phi': 'φ',
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\sigma': 'σ',
  '\\omega': 'ω',
  '\\pi': 'π',
  '\\times': '×',
  '\\div': '÷',
  '\\pm': '±',
  '\\cdot': '·',
  '\\ast': '*',
  '\\star': '★',
  '\\bullet': '•',
  '\\#': '#',
  '\\$': '$',
  '\\&': '&',
  '\\ ': ' ',
  '\\circ': '°',
  '\\angle': '∠',
  '\\triangle': '△',
  '\\perp': '⊥',
  '\\parallel': '∥',
  '\\in': '∈',
  '\\notin': '∉',
  '\\subseteq': '⊆',
  '\\subset': '⊂',
  '\\sum': '∑',
  '\\int': '∫',
  '\\infty': '∞',
  '\\cdots': '…',
  '\\ldots': '…',
  '\\dots': '…',
  '\\left': '',
  '\\right': '',
  '\\quad': ' ',
  '\\qquad': ' ',
  '\\,': ' ',
  '\\;': ' ',
  '\\:': ' ',
  '\\!': '',
  '\\{': '{',
  '\\}': '}',
  '\\%': '%',
  '\\_': '_',
};

/** 按命令长度降序生成正则，避免短命令提前命中长命令 */
const LATEX_COMMAND_PATTERN = new RegExp(
  Object.keys(LATEX_COMMAND_REPLACEMENTS)
    .sort((left, right) => right.length - left.length)
    .map((command) => command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'),
  'g'
);

/** 常见 HTML 实体映射，用于纯文本预览 */
const HTML_ENTITY_REPLACEMENTS: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** 匹配命名与数字 HTML 实体 */
const HTML_ENTITY_PATTERN = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi;

/** PDF 解析默认超时（毫秒），与服务端 OCR 超时对齐 */
const DEFAULT_PDF_PARSE_TIMEOUT_MS = 900000;
/** 前端可由环境变量覆盖 PDF 解析超时 */
const configuredPdfParseTimeoutMs = Number(process.env.NEXT_PUBLIC_PDF_PARSE_TIMEOUT_MS);
/** PDF 解析实际超时（毫秒） */
export const PDF_PARSE_TIMEOUT_MS = Number.isFinite(configuredPdfParseTimeoutMs) && configuredPdfParseTimeoutMs > 0
  ? Math.floor(configuredPdfParseTimeoutMs)
  : DEFAULT_PDF_PARSE_TIMEOUT_MS;

/** PDF 解析阶段关键点，按经过时间递进 */
const PDF_PARSE_STAGES = [
  { atMs: 0, label: '正在读取 PDF 文件' },
  { atMs: 5000, label: '正在提取 PDF 文本层' },
  { atMs: 20000, label: '正在本地 OCR 逐页识别' },
  { atMs: 120000, label: '正在拆分题目与选项' },
  { atMs: 300000, label: '正在整理题目结构，即将完成' },
] as const;

/**
 * 按已用时间返回当前 PDF 解析阶段提示
 */
export function getPdfParseStage(elapsedMs: number): string {
  let stage: string = PDF_PARSE_STAGES[0].label;
  for (const item of PDF_PARSE_STAGES) {
    if (elapsedMs >= item.atMs) stage = item.label;
  }
  return stage;
}

/**
 * 解码 HTML 实体，仅用于纯文本预览，避免把转义后的标签重新注入 DOM
 */
export function decodeHtmlEntities(value: string): string {
  if (!value) return value;
  try {
    return value.replace(HTML_ENTITY_PATTERN, (entity, code: string) => {
      try {
        const key = code.toLowerCase();
        if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
        if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
        return HTML_ENTITY_REPLACEMENTS[key] ?? entity;
      } catch {
        return entity;
      }
    });
  } catch (error) {
    console.warn('HTML 实体解码失败:', error);
    return value;
  }
}

/**
 * 将 LaTeX 标记转换为可读文本，用于列表预览和题干展示
 */
export function normalizeLatexForDisplay(value: string): string {
  if (!value) return value;
  try {
    return normalizeMathForPreview(value)
      .replace(/\\\((.*?)\\\)/g, '$1')
      .replace(/\\\[(.*?)\\\]/g, '$1')
      .replace(/\$\$/g, '')
      .replace(/\$/g, '')
      .replace(/\\(?:dfrac|tfrac|frac)\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
      .replace(/\\sqrt\{([^{}]*)\}/g, '√$1')
      .replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '$1')
      .replace(LATEX_COMMAND_PATTERN, (command) => LATEX_COMMAND_REPLACEMENTS[command] ?? command)
      .replace(/\s*([≠≤≥=×÷±])\s*/g, '$1')
      .replace(/\s*\(\s*/g, '(')
      .replace(/\s*\)\s*/g, ')')
      .replace(/\s{2,}/g, ' ')
      .trim();
  } catch (error) {
    console.warn('LaTeX 预览归一化失败:', error);
    return value;
  }
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * 格式化日期
 */
export function formatDate(date: Date | string): string {
  const d = new Date(date);
  return d.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

/**
 * 格式化时间
 */
export function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * 艾宾浩斯间隔复习时间计算
 * 初始间隔: 1天, 3天, 7天, 14天, 30天, 60天...
 */
export function calculateNextReview(
  masteryLevel: number,
  lastReview?: Date
): Date {
  const intervals = [1, 3, 7, 14, 30, 60]; // 天数
  const days = intervals[Math.min(masteryLevel, intervals.length - 1)];
  const next = new Date();
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * 难度标签
 */
export function getDifficultyLabel(difficulty: number): string {
  const labels = ['', '简单', '较易', '中等', '较难', '困难'];
  return labels[difficulty] || '中等';
}

/**
 * 难度颜色
 */
export function getDifficultyColor(difficulty: number): string {
  const colors = ['', 'text-green-600', 'text-lime-600', 'text-yellow-600', 'text-orange-600', 'text-red-600'];
  return colors[difficulty] || 'text-yellow-600';
}

/**
 * 题目类型标签
 */
export const QUESTION_TYPE_LABELS: Record<string, string> = {
  SINGLE_CHOICE: '单选题',
  MULTIPLE_CHOICE: '多选题',
  TRUE_FALSE: '判断题',
  FILL_BLANK: '填空题',
  SHORT_ANSWER: '简答题',
  CALCULATION: '计算题',
  PROOF: '证明题',
  COMPOSITION: '作文',
  READING: '阅读理解',
  LISTENING: '听力题',
};

/**
 * 年级标签
 */
export const GRADE_LABELS: Record<string, string> = {
  PRIMARY_1: '小学一年级',
  PRIMARY_2: '小学二年级',
  PRIMARY_3: '小学三年级',
  PRIMARY_4: '小学四年级',
  PRIMARY_5: '小学五年级',
  PRIMARY_6: '小学六年级',
  MIDDLE_1: '初一',
  MIDDLE_2: '初二',
  MIDDLE_3: '初三',
  HIGH_1: '高一',
  HIGH_2: '高二',
  HIGH_3: '高三',
};

/**
 * 计算正确率
 */
export function calculateAccuracy(correct: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((correct / total) * 100);
}

/**
 * 生成唯一ID
 */
export function generateId(): string {
  return Math.random().toString(36).substring(2, 15) + 
         Math.random().toString(36).substring(2, 15);
}
