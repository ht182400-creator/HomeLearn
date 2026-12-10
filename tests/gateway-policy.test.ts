/**
 * AI 网关容错策略单元测试
 * 案例库：tests/cases/gateway-policy.json（ID 一一对应）
 */
import { describe, it, expect } from 'vitest';
import {
  buildCacheKey,
  classifyError,
  computeBackoffMs,
  isAdapterAvailable,
  DEFAULT_RETRY_CONFIG,
} from '@/lib/ai/gateway-policy';

describe('AI 网关容错策略', () => {
  it('GW-001 超时错误分类为 RETRYABLE', () => {
    expect(classifyError(new Error('ETIMEDOUT'))).toBe('RETRYABLE');
    expect(classifyError(new Error('Request timeout'))).toBe('RETRYABLE');
  });

  it('GW-002 429 限流分类为 FAILOVER', () => {
    expect(classifyError({ status: 429, message: 'rate limit' })).toBe('FAILOVER');
  });

  it('GW-003 内容拦截分类为 TERMINAL 不做重试', () => {
    expect(classifyError(new Error('content filter violation'))).toBe('TERMINAL');
    expect(classifyError({ status: 400 })).toBe('TERMINAL');
  });

  it('GW-004 退避时长受 cap 限制', () => {
    for (let i = 1; i <= 10; i++) {
      const backoff = computeBackoffMs(i);
      expect(backoff).toBeGreaterThanOrEqual(DEFAULT_RETRY_CONFIG.backoffBaseMs * 0.5 - 1);
      expect(backoff).toBeLessThanOrEqual(DEFAULT_RETRY_CONFIG.backoffCapMs);
    }
  });

  it('GW-005 熔断 OPEN 在冷却期内不可用，过期后可用', () => {
    const now = 1_000_000;
    expect(isAdapterAvailable('OPEN', now - 10_000, now)).toBe(false);
    expect(isAdapterAvailable('OPEN', now - 61_000, now)).toBe(true);
    expect(isAdapterAvailable('CLOSED', now, now)).toBe(true);
    expect(isAdapterAvailable('HALF_OPEN', now, now)).toBe(true);
  });

  it('GW-006 缓存键包含用户维度，不同用户不冲突', () => {
    const messages = [{ role: 'user', content: 'hello' }];
    const keyA = buildCacheKey('deepseek', 'user-A', messages);
    const keyB = buildCacheKey('deepseek', 'user-B', messages);
    expect(keyA).not.toBe(keyB);
    expect(buildCacheKey('deepseek', 'user-A', messages)).toBe(keyA);
    expect(buildCacheKey('qwen', 'user-A', messages)).not.toBe(keyA);
  });
});
