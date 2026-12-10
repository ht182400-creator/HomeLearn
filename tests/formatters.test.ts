/**
 * 格式化与 Schema 单元测试
 * 补齐 ocr / speech / practice / report 模块的分支覆盖
 */
import { describe, it, expect } from 'vitest';
import {
  ocrRequestSchema,
  formatOcrResult,
  getSubjectOptions,
  getQuestionTypeOptions,
  getStatusLabel as getOcrStatusLabel,
  getStatusColor as getOcrStatusColor,
} from '@/lib/validators/ocr';
import {
  evaluationRequestSchema,
  formatEvaluationResult,
  getSpeechTypeOptions,
  getSpeechTypeLabel,
  getStatusLabel as getSpeechStatusLabel,
  getStatusColor as getSpeechStatusColor,
} from '@/lib/validators/speech';
import {
  CreatePracticeSessionSchema,
  SubmitAnswerSchema,
  BatchSubmitAnswerSchema,
  QueryPracticeSessionsSchema,
  PracticeResultSchema,
  PracticeStatusEnum,
} from '@/lib/validators/practice';
import { getReportTypeName } from '@/lib/validators/report';

describe('OCR 校验与格式化', () => {
  it('ocrRequestSchema 拒绝图片为空/格式错误/数据过短', () => {
    expect(ocrRequestSchema.validate({}).valid).toBe(false);
    expect(ocrRequestSchema.validate({ imageBase64: 123 as unknown as string }).valid).toBe(false);
    expect(ocrRequestSchema.validate({ imageBase64: 'short' }).valid).toBe(false);
    expect(ocrRequestSchema.validate({ imageBase64: 'x'.repeat(100) }).valid).toBe(true);
  });

  it('formatOcrResult 覆盖 failed/processing/无文本/正常四种分支', () => {
    const base = {
      id: '1', status: 'completed' as const, originalText: null, extractedText: null,
      subject: null, questionType: null, confidence: null, error: null,
      createdAt: '', completedAt: null,
    };
    expect(formatOcrResult({ ...base, status: 'failed', error: '识别异常' })).toContain('识别失败');
    expect(formatOcrResult({ ...base, status: 'processing' })).toContain('正在识别中');
    expect(formatOcrResult(base)).toContain('未提取到文本');
    expect(formatOcrResult({ ...base, extractedText: '1+1=2', subject: 'math', confidence: 0.95 }))
      .toContain('数学');
  });

  it('OCR 标签与选项函数返回非空集合', () => {
    expect(getSubjectOptions().length).toBeGreaterThan(0);
    expect(getQuestionTypeOptions().length).toBeGreaterThan(0);
    expect(getOcrStatusLabel('completed')).toBeTruthy();
    expect(getOcrStatusColor('completed')).toBeTruthy();
  });
});

describe('语音评测校验与格式化', () => {
  it('evaluationRequestSchema 拒绝无效请求', () => {
    expect(evaluationRequestSchema.validate({}).valid).toBe(false);
    expect(evaluationRequestSchema.validate({
      audioBase64: 'x'.repeat(100), referenceText: 'hello', type: 'invalid' as never,
    }).valid).toBe(false);
  });

  it('formatEvaluationResult 覆盖 failed/processing/无分数/正常四种分支', () => {
    const base = {
      id: '1', status: 'completed' as const, audioUrl: null, transcript: null,
      pronunciation: null, fluency: null, accuracy: null, overall: null,
      feedback: null, error: null, duration: null, createdAt: '', completedAt: null,
    };
    expect(formatEvaluationResult({ ...base, status: 'failed', error: '评测异常' })).toContain('评测失败');
    expect(formatEvaluationResult({ ...base, status: 'processing' })).toContain('正在评测中');
    expect(formatEvaluationResult(base)).toContain('暂无评测结果');
    expect(formatEvaluationResult({ ...base, overall: 92, transcript: 'hello' })).toContain('优秀');
  });

  it('语音类型标签与选项函数返回非空集合', () => {
    expect(getSpeechTypeOptions().length).toBeGreaterThan(0);
    expect(getSpeechTypeLabel('read_sentence')).toBeTruthy();
    expect(getSpeechStatusLabel('completed')).toBeTruthy();
    expect(getSpeechStatusColor('completed')).toBeTruthy();
  });
});

describe('练习 Schema 校验', () => {
  it('创建练习会话：合法值通过、超量题目数被拒', () => {
    expect(CreatePracticeSessionSchema.safeParse({ childId: 'c1', subjectId: 's1' }).success).toBe(true);
    expect(CreatePracticeSessionSchema.safeParse({ childId: 'c1', subjectId: 's1', questionCount: 51 }).success).toBe(false);
  });

  it('提交答案：空答案被拒、时间默认 0', () => {
    expect(SubmitAnswerSchema.safeParse({ sessionId: 'p1', questionId: 'q1', answer: '' }).success).toBe(false);
    const parsed = SubmitAnswerSchema.parse({ sessionId: 'p1', questionId: 'q1', answer: 'A' });
    expect(parsed.timeSpent).toBe(0);
  });

  it('批量提交：空数组被拒', () => {
    expect(BatchSubmitAnswerSchema.safeParse({ sessionId: 'p1', answers: [] }).success).toBe(false);
  });

  it('查询会话：非法状态被拒、分页默认值正确', () => {
    expect(QueryPracticeSessionsSchema.safeParse({ status: 'INVALID' }).success).toBe(false);
    const parsed = QueryPracticeSessionsSchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(20);
  });

  it('结果统计与状态枚举校验', () => {
    expect(PracticeResultSchema.safeParse({
      totalQuestions: 10, correctCount: 8, wrongCount: 2,
      accuracy: 80, totalTimeSpent: 300, averageTimePerQuestion: 30,
    }).success).toBe(true);
    expect(PracticeStatusEnum.safeParse('IN_PROGRESS').success).toBe(true);
    expect(getReportTypeName('MONTHLY')).toBe('月报');
  });
});
