/**
 * 动态解题讲解 - 分镜数据契约
 *
 * 设计原则（参考 3Blue1Brown / Manim 的教学节奏）：
 * 1. 一幕只呈现"此刻学生该看到的东西"，辅助线/结论不能提前出现；
 * 2. 解说与画面严格同步，旁白逐幕朗读；
 * 3. 数据与渲染分离，后续可接入 AI 生成结构化分镜。
 */

/** 几何图形基础元素（SVG 坐标系，viewBox 0 0 100 100） */
export interface GeometryShape {
  /** 元素类型 */
  kind: 'point' | 'line' | 'circle' | 'polygon' | 'label';
  /** 点的坐标（point/label 使用） */
  x?: number;
  y?: number;
  /** 线段/多边形终点 */
  x2?: number;
  y2?: number;
  /** 圆半径 */
  r?: number;
  /** 多边形顶点 */
  points?: Array<[number, number]>;
  /** 显示的文字标签 */
  text?: string;
  /** 描边色 */
  stroke?: string;
  /** 填充色 */
  fill?: string;
  /** 是否为虚线（辅助线） */
  dashed?: boolean;
}

/** 单幕的视觉内容 */
export type SceneVisual =
  | { kind: 'text'; content: string; formula?: string }
  | { kind: 'formula'; latex: string; caption?: string }
  | { kind: 'geometry'; shapes: GeometryShape[]; caption?: string };

/** 一幕分镜 */
export interface SolutionScene {
  /** 稳定标识 */
  id: string;
  /** 幕标题 */
  title: string;
  /** 旁白（语音合成与字幕共用） */
  narration: string;
  /** 视觉内容 */
  visual: SceneVisual;
  /** 本幕停留时长（毫秒），未指定时按旁白长度估算 */
  durationMs?: number;
}

/** 完整讲解脚本 */
export interface SolutionScript {
  /** 题目 ID */
  questionId: string;
  /** 脚本标题 */
  title: string;
  /** 分镜列表 */
  scenes: SolutionScene[];
  /** 脚本来源 */
  source: 'ai' | 'rule' | 'manual';
}
