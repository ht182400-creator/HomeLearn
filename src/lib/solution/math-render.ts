/**
 * 把解析文本里的 LaTeX 公式渲染成 KaTeX HTML。
 *
 * 仅处理公式片段；其他 HTML 由上游适配器转义后生成，避免引入新的注入面。
 */
import katex from 'katex';
import { repairAnalysisText } from './analysis-text';

/** KaTeX 基础配置 */
const KATEX_BASE_OPTIONS = {
  throwOnError: false,
  strict: 'ignore',
  trust: false,
} as const;

/**
 * HTML 转义，用于公式渲染失败时安全回退。
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 渲染单段公式，失败时返回转义后的原文。
 */
function renderMath(expression: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expression.trim(), {
      ...KATEX_BASE_OPTIONS,
      displayMode,
    });
  } catch (error) {
    console.warn('KaTeX 公式渲染失败，回退原文:', error);
    return escapeHtml(expression.trim());
  }
}

/**
 * 修复解析文本并渲染所有数学公式为 KaTeX HTML。
 *
 * @param value 原始解析 HTML 或纯文本
 */
export function renderAnalysisHtml(value: string): string {
  if (!value) return value;
  try {
    return repairAnalysisText(value)
      .replace(/\$\$([\s\S]+?)\$\$/g, (_match, expression: string) => renderMath(expression, true))
      .replace(/\\\[([\s\S]+?)\\\]/g, (_match, expression: string) => renderMath(expression, true))
      .replace(/(?<!\$)\$([^$\n]+?)\$(?!\$)/g, (_match, expression: string) => renderMath(expression, false))
      .replace(/\\\(([^)]+?)\\\)/g, (_match, expression: string) => renderMath(expression, false));
  } catch (error) {
    console.warn('解析公式渲染失败，返回修复后的原文:', error);
    return repairAnalysisText(value);
  }
}
