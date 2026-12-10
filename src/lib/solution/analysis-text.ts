/**
 * 解析文本修复与预览归一化。
 *
 * 处理 AI/数据集解析里常见的 LaTeX 模板残留，并修复已知的相向而行题型推导错误。
 * 本模块不依赖渲染库，可同时用于服务端与纯文本预览。
 */

/** AI 模板变量：{{v}_{快}} / {{v}_{慢}} */
const TEMPLATE_VARIABLE_REGEX = /\{\{([A-Za-z]+)\}_\{([\u4e00-\u9fa5A-Za-z0-9]+)\}\}/g;
/** cases 环境整体 */
const CASES_ENV_REGEX = /(\$\$)?\\begin\{cases\}([\s\S]*?)\\end\{cases\}(\$\$)?/g;
/** 简单分数命令 */
const SIMPLE_FRACTION_REGEX = /\\(?:dfrac|tfrac|frac)\{([^{}]+)\}\{([^{}]+)\}/g;
/** 带中文下标的变量，如 v_{\text{快}} */
const TEXT_SUBSCRIPT_REGEX = /([A-Za-z])_\{\\text\{([\u4e00-\u9fa5A-Za-z0-9]+)\}\}/g;
/** 已知错误：快车与慢车速度被写成相等 */
const EQUAL_SPEED_REGEX = /(v_\{\\text\{快\}\})=(v_\{\\text\{慢\}\})/g;
/** 已知错误：相对速度推导第二步漏乘倍数 */
const MISSING_RELATIVE_FACTOR_REGEX = /(50\s*=\s*5\s*×\s*3?)(\$?)(v_\{\\text\{慢\}\})(\$?)/g;

/** 触发相对速度修复的题干关键词 */
const RELATIVE_SPEED_HINTS = ['相向而行', '快车速度是慢车的2倍', '相对速度', '驶过窗口'];

/**
 * 把 cases 环境内的分行规范为 KaTeX 可识别的 \\。
 */
function normalizeCasesBody(body: string): string {
  const lines = body
    .replace(/(=[^\\]+?)\s+(?=\\frac\{)/g, '$1 \\\\ ')
    .split(/\\\\/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.join(' \\\\ ');
}

/**
 * 修复解析文本中的模板残留与已知数学错误。
 *
 * @param value 原始解析文本
 */
export function repairAnalysisText(value: string): string {
  if (!value) return value;
  try {
    const needsRelativeSpeedRepair = RELATIVE_SPEED_HINTS.some((hint) => value.includes(hint));
    let repaired = value;

    if (needsRelativeSpeedRepair) {
      // 先修源文本里的两处硬错误：倍数关系与相对速度系数
      repaired = repaired
        .replace(/\{\{v\}_\{快\}\}\s*=\s*\{\{v\}_\{慢\}\}/g, '{{v}_{快}}=2{{v}_{慢}}')
        .replace(/(50\s*=\s*5\s*×\s*)\{\{v\}_\{慢\}\}/g, '$13{{v}_{慢}}')
        .replace(/且\s*\$\s*v_\{\\text\{快\}\}\s*=\s*v_\{\\text\{慢\}\}\s*\$/g,
          '且$v_{\\text{快}}=2v_{\\text{慢}}$');
    }

    // 模板变量先转行内公式，再交给 KaTeX 渲染
    repaired = repaired.replace(TEMPLATE_VARIABLE_REGEX, (_, name: string, subscript: string) => {
      const safeName = name.replace(/[^A-Za-z]/g, '');
      const safeSubscript = subscript.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
      return '$' + safeName + '_{\\text{' + safeSubscript + '}}$';
    });

    if (needsRelativeSpeedRepair) {
      repaired = repaired
        .replace(EQUAL_SPEED_REGEX, '$1=2$2')
        .replace(MISSING_RELATIVE_FACTOR_REGEX, (
          _match,
          prefix: string,
          openDollar: string,
          variable: string,
          closeDollar: string
        ) => prefix.includes('3')
          ? `${prefix}${openDollar}${variable}${closeDollar}`
          : `${prefix}3${openDollar}${variable}${closeDollar}`);
    }

    // 没有 $ 包裹的 cases 环境补成独立公式，避免原文直接显示 \begin{cases}
    repaired = repaired.replace(CASES_ENV_REGEX, (_match, open: string | undefined, body: string) => {
      const normalized = normalizeCasesBody(body);
      return `$$\\begin{cases}${normalized}\\end{cases}$$`;
    });

    return repaired;
  } catch (error) {
    console.warn('解析文本修复失败:', error);
    return value;
  }
}

/**
 * 生成列表预览用的可读文本，不输出 KaTeX HTML。
 */
export function normalizeMathForPreview(value: string): string {
  if (!value) return value;
  try {
    return repairAnalysisText(value)
      .replace(TEMPLATE_VARIABLE_REGEX, '$1$2')
      .replace(CASES_ENV_REGEX, (_match, _open: string | undefined, body: string) => {
        return normalizeCasesBody(body).split(/\\\\/).map((line) => line.trim()).join('；');
      })
      .replace(/\$\$/g, '')
      .replace(/\$/g, '')
      .replace(SIMPLE_FRACTION_REGEX, '$1/$2')
      .replace(TEXT_SUBSCRIPT_REGEX, '$1$2')
      .replace(/\\text\{([^{}]*)\}/g, '$1')
      .replace(/\\(?:left|right)/g, '');
  } catch (error) {
    console.warn('数学文本预览归一化失败:', error);
    return value;
  }
}
