/**
 * 核心业务逻辑单元测试
 * 案例库：tests/cases/domain-logic.json（ID 一一对应）
 */
import { describe, it, expect } from 'vitest';
import {
  calculateNextReviewDate,
  getMemoryLevel,
  REVIEW_INTERVALS,
} from '@/lib/validators/review';
import { calculateProgress, calculateStreak, formatRemainingTime } from '@/lib/validators/goal';
import { getReportPeriod, getReportTypeName } from '@/lib/validators/report';
import { getScoreLevel } from '@/lib/validators/speech';
import { getSubjectLabel } from '@/lib/validators/ocr';
import { decodeHtmlEntities, getPdfParseStage, normalizeLatexForDisplay } from '@/lib/utils';

describe('核心业务逻辑', () => {
  it('DOMAIN-001 首次复习间隔为 1 天', () => {
    const before = Date.now();
    const next = calculateNextReviewDate(0);
    const diffDays = Math.round((next.getTime() - before) / 86400000);
    expect(diffDays).toBe(REVIEW_INTERVALS[0]);
  });

  it('DOMAIN-002 超出预设数组时回落为 30 天', () => {
    const before = Date.now();
    const next = calculateNextReviewDate(99);
    const diffDays = Math.round((next.getTime() - before) / 86400000);
    expect(diffDays).toBe(30);
  });

  it('DOMAIN-003 记忆等级按复习次数分档', () => {
    expect([0, 1, 3, 5].map(getMemoryLevel)).toEqual(['新学', '学习中', '熟悉', '精通']);
  });

  it('DOMAIN-004 进度计算限制在 0-100 且 target<=0 返回 0', () => {
    expect(calculateProgress(5, 10)).toBe(50);
    expect(calculateProgress(15, 10)).toBe(100);
    expect(calculateProgress(-5, 10)).toBe(0);
    expect(calculateProgress(5, 0)).toBe(0);
  });

  it('DOMAIN-005 连续达成天数遇到未达成即中断', () => {
    const now = Date.now();
    // 最近 3 天连续达成，4 天前未达成 → streak 为 3
    const records = [3, 2, 1, 0].map((daysAgo) => ({
      date: new Date(now - daysAgo * 86400000),
      achieved: daysAgo !== 3,
    }));
    expect(calculateStreak(records)).toBe(3);
  });

  it('DOMAIN-006 日报周期为当天 00:00 至 23:59:59', () => {
    const { start, end } = getReportPeriod('DAILY');
    expect(start.getHours()).toBe(0);
    expect(end.getHours()).toBe(23);
    expect(end.getTime()).toBeGreaterThan(start.getTime());
    expect(getReportTypeName('WEEKLY')).toBe('周报');
  });

  it('DOMAIN-007 分数段位映射正确', () => {
    expect(getScoreLevel(95).label).toBe('优秀');
    expect(getScoreLevel(75).label).toBe('中等');
    expect(getScoreLevel(30).label).toBe('需改进');
    expect(getSubjectLabel('math')).toBe('数学');
  });

  it('DOMAIN-008 TAL 题干 LaTeX 转换为可读文本', () => {
    const raw = '对于整数$$n\\neqslant 3$$，用$$\\varphi \\left( n \\right)$$表示所有小于$$n$$的数';
    const normalized = normalizeLatexForDisplay(raw);
    expect(normalized).toContain('n≠3');
    expect(normalized).toContain('φ(n)');
    expect(normalized).not.toContain('\\varphi');
  });

  it('DOMAIN-009 HTML 实体与扩展 LaTeX 命令转换为可读文本', () => {
    const raw = "说：&#39;我比乙快&#39;，23+m，\\cdot \\cdot \\cdot，Question\\#13";
    const normalized = normalizeLatexForDisplay(decodeHtmlEntities(raw));
    expect(normalized).toContain("'我比乙快'");
    expect(normalized).toContain('·');
    expect(normalized).toContain('Question#13');
    expect(normalized).not.toContain('&#39;');
    expect(normalized).not.toContain('\\cdot');
    expect(normalized).not.toContain('\\#');
  });

  it('DOMAIN-010 解析阶段提示按关键点递进', () => {
    const elapsedTimes = [0, 5000, 20000, 120000, 300000];
    const expectedStages = [
      '正在读取 PDF 文件',
      '正在提取 PDF 文本层',
      '正在本地 OCR 逐页识别',
      '正在拆分题目与选项',
      '正在整理题目结构，即将完成',
    ];
    expect(elapsedTimes.map(getPdfParseStage)).toEqual(expectedStages);
  });

  it('formatRemainingTime 覆盖各时间档位', () => {
    expect(formatRemainingTime(null)).toBe('无截止日期');
    const now = new Date();
    const past = new Date(now.getTime() - 86400000);
    expect(formatRemainingTime(past)).toBe('已到期');
  });
});
