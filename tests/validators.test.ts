/**
 * 输入校验器单元测试
 * 案例库：tests/cases/validators.json（ID 一一对应）
 */
import { describe, it, expect } from 'vitest';
import { SendMessageSchema, truncateContext } from '@/lib/validators/chat';
import { CreateQuestionSchema, normalizeQuestionOptions } from '@/lib/validators/question';

const validMessage = {
  sessionId: 'session-1',
  childId: 'child-1',
  content: '这道题怎么解？',
};

const validQuestion = {
  content: '1+1=?',
  type: 'SINGLE_CHOICE',
  subjectId: 'subject-1',
  answer: 'B',
};

describe('输入校验与上下文工具', () => {
  it('VALID-001 空消息内容应被拒绝', () => {
    const result = SendMessageSchema.safeParse({ ...validMessage, content: '' });
    expect(result.success).toBe(false);
  });

  it('VALID-002 超过 2000 字符的消息应被拒绝', () => {
    const result = SendMessageSchema.safeParse({ ...validMessage, content: 'x'.repeat(2001) });
    expect(result.success).toBe(false);
  });

  it('VALID-003 合法消息应通过校验', () => {
    const result = SendMessageSchema.safeParse(validMessage);
    expect(result.success).toBe(true);
  });

  it('VALID-004 上下文截断应保留最新消息', () => {
    const messages = Array.from({ length: 5 }, (_, i) => ({
      role: 'user',
      content: `消息 ${i + 1}: ${'x'.repeat(20)}`,
    }));
    const result = truncateContext(messages, 1);
    expect(result.length).toBeLessThan(messages.length);
    expect(result[result.length - 1].content).toContain('消息 5');
  });

  it('VALID-005 非法题型应被拒绝', () => {
    const result = CreateQuestionSchema.safeParse({ ...validQuestion, type: 'INVALID_TYPE' });
    expect(result.success).toBe(false);
  });

  it('VALID-006 提交年级 gradeId 应通过校验并保留原值', () => {
    const result = CreateQuestionSchema.safeParse({ ...validQuestion, gradeId: 'PRIMARY_3' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.gradeId).toBe('PRIMARY_3');
  });

  it('VALID-007 选择题 extra.options 应通过校验并保留 A-D 选项', () => {
    const options = ['A', 'B', 'C', 'D'].map((key) => ({ key, text: `选项 ${key}` }));
    const result = CreateQuestionSchema.safeParse({ ...validQuestion, extra: { options } });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.extra?.options).toEqual(options);
  });

  it('VALID-008 选项正文为空应被校验拒绝', () => {
    const result = CreateQuestionSchema.safeParse({
      ...validQuestion,
      extra: { options: [{ key: 'A', text: '' }] },
    });
    expect(result.success).toBe(false);
  });

  it('VALID-009 历史 metadata.options 的 label/content 应归一化为 key/text', () => {
    const options = normalizeQuestionOptions([{ label: 'A', content: '选项一' }]);
    expect(options).toEqual([{ key: 'A', text: '选项一' }]);
  });

  it('VALID-010 空年级 gradeId 应被拒绝，避免写入非法枚举', () => {
    const result = CreateQuestionSchema.safeParse({ ...validQuestion, gradeId: '' });
    expect(result.success).toBe(false);
  });
});
