/**
 * 会话令牌单元测试
 * 案例库：tests/cases/session-token.json（ID 一一对应）
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { signSessionToken, verifySessionToken } from '@/lib/session-token';
import cases from './cases/session-token.json';

interface TestCase {
  id: string;
  description: string;
  input: {
    childId?: string;
    expOffsetMs?: number;
    tamperSignature?: boolean;
    forgedChildId?: string;
  };
  expected: { valid: boolean; childId?: string };
}

const getCase = (id: string) => cases.find((c) => c.id === id) as TestCase;

describe('会话令牌 HMAC 签名与验证', () => {
  beforeAll(() => {
    process.env.NEXTAUTH_SECRET = 'test-secret-for-unit-test';
  });

  it(`SESSION-001 ${getCase('SESSION-001').description}`, () => {
    const testCase = getCase('SESSION-001');
    const token = signSessionToken({
      childId: testCase.input.childId,
      exp: Date.now() + (testCase.input.expOffsetMs ?? 0),
    });
    const result = verifySessionToken<{ childId: string; exp: number }>(token);
    expect(result).not.toBeNull();
    expect(result?.childId).toBe(testCase.expected.childId);
  });

  it(`SESSION-002 ${getCase('SESSION-002').description}`, () => {
    const token = signSessionToken({ childId: 'child-123', exp: Date.now() + 60000 });
    const [body, signature] = token.split('.');
    const tampered = `${body}.${'A'.repeat(signature.length)}`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it(`SESSION-003 ${getCase('SESSION-003').description}`, () => {
    const token = signSessionToken({ childId: 'child-123', exp: Date.now() - 1000 });
    expect(verifySessionToken(token)).toBeNull();
  });

  it(`SESSION-004 ${getCase('SESSION-004').description}`, () => {
    const token = signSessionToken({ childId: 'child-123', exp: Date.now() + 60000 });
    const [body, signature] = token.split('.');
    // 用原签名搭配篡改后的载荷
    const forgedPayload = Buffer.from(JSON.stringify({ childId: 'child-999', exp: Date.now() + 60000 }))
      .toString('base64url');
    expect(verifySessionToken(`${forgedPayload}.${signature}`)).toBeNull();
    // 原始令牌仍然有效
    expect(verifySessionToken(token)).not.toBeNull();
  });
});
