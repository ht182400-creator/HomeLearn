/**
 * 数据集来源注册表
 *
 * 把许可、是否允许商用、是否仅内部评测集中到单一数据源。
 * 导入服务在写入前必须校验，避免 NC/许可冲突数据进入正式题库。
 */

import type { DatasetSourceRegistration } from './types';

/** MIT 许可 */
const LICENSE_MIT = 'MIT';
/** Apache 2.0 许可 */
const LICENSE_APACHE = 'Apache-2.0';
/** CC BY 4.0 许可 */
const LICENSE_CC_BY = 'CC BY 4.0';
/** CC BY-NC-SA 4.0 许可（非商用） */
const LICENSE_CC_BY_NC_SA = 'CC BY-NC-SA-4.0';
/** 许可口径待确认 */
const LICENSE_UNCONFIRMED = 'UNCONFIRMED';
/** 数据集授权已由使用者确认允许进入正式题库（具体许可条款未在仓库声明） */
const LICENSE_USER_CONFIRMED = 'USER_CONFIRMED';

/** 已知数据集来源 */
export const DATASET_SOURCES = {
  TAL_SCQ5K_CN: {
    id: 'TAL_SCQ5K_CN',
    name: 'TAL-SCQ5K-CN',
    license: LICENSE_MIT,
    allowCommercial: true,
    internalOnly: false,
    sourceUrl: 'https://github.com/math-eval/TAL-SCQ5K',
    note: '中文数学竞赛选择题，带分步解析与知识点路径',
  },
  APE210K: {
    id: 'APE210K',
    name: 'Ape210K',
    license: LICENSE_USER_CONFIRMED,
    allowCommercial: true,
    internalOnly: false,
    sourceUrl: 'https://github.com/Chenny0808/ape210k',
    note: '数据集本身未公开声明许可；使用者已确认授权允许，放行正式题库导入（未公开声明的许可证不作推断）',
  },
  CMATH: {
    id: 'CMATH',
    name: 'CMATH',
    license: LICENSE_CC_BY,
    allowCommercial: true,
    internalOnly: false,
    sourceUrl: 'https://github.com/XiaoMi/cmath',
    note: '数据为 CC BY 4.0，须署名 Xiaomi/cmath（Wei 等, 2023）；适合黄金回归集',
  },
  GAOKAO_BENCH: {
    id: 'GAOKAO_BENCH',
    name: 'GAOKAO-Bench',
    license: LICENSE_APACHE,
    allowCommercial: false,
    internalOnly: true,
    sourceUrl: 'https://github.com/OpenLMLab/GAOKAO-Bench',
    note: '仓库 Apache-2.0，但真题内容版权需单独确认，仅内部评测',
  },
  C_EVAL: {
    id: 'C_EVAL',
    name: 'C-Eval',
    license: LICENSE_CC_BY_NC_SA,
    allowCommercial: false,
    internalOnly: true,
    sourceUrl: 'https://huggingface.co/ceval/ceval-exam',
    note: 'CC BY-NC-SA-4.0，禁止商用且有传染性，仅内部评测',
  },
  NUMINAMATH_COT: {
    id: 'NUMINAMATH_COT',
    name: 'NuminaMath-CoT',
    license: LICENSE_UNCONFIRMED,
    allowCommercial: false,
    internalOnly: true,
    sourceUrl: 'https://huggingface.co/AI-MO/NuminaMath-CoT',
    note: '主卡标 Apache-2.0、历史 README 标 CC BY-NC 4.0，商用前需确认',
  },
} as const satisfies Record<string, DatasetSourceRegistration>;

/** 数据集 ID 联合类型 */
export type DatasetSourceId = keyof typeof DATASET_SOURCES;

/**
 * 获取数据集注册信息
 */
export function getDatasetSource(id: string): DatasetSourceRegistration {
  const source = DATASET_SOURCES[id as DatasetSourceId];
  if (!source) {
    throw new Error(`未知数据集来源: ${id}`);
  }
  return source;
}

/**
 * 校验数据集是否允许导入正式题库
 */
export function assertImportAllowed(id: string): DatasetSourceRegistration {
  const source = getDatasetSource(id);
  if (source.internalOnly || !source.allowCommercial) {
    throw new Error(`数据集 ${source.name} 仅允许内部评测，禁止导入正式题库`);
  }
  return source;
}
