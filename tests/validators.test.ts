/**
 * 输入校验器单元测试
 * 案例库：tests/cases/validators.json（ID 一一对应）
 */
import { describe, it, expect } from 'vitest';
import { SendMessageSchema, truncateContext } from '@/lib/validators/chat';
import { CreateQuestionSchema } from '@/lib/validators/question';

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
});
