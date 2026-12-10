/**
 * 签名会话令牌工具
 *
 * 用于孩子端会话：payload.signature 的 HMAC-SHA256 结构，
 * 防止客户端伪造 childId 越权访问其它孩子的数据。
 */

import { createHmac, timingSafeEqual } from 'crypto';

/** 会话密钥环境变量名（复用 NextAuth 密钥，避免新增配置项） */
const SESSION_SECRET_ENV = 'NEXTAUTH_SECRET';
/** 开发环境兜底密钥（仅开发环境使用，生产环境缺失密钥将拒绝签发） */
const DEV_FALLBACK_SECRET = 'homelearn-dev-only-secret';
/** 令牌 Robinson 分隔符 */
const TOKEN_SEPARATOR = '.';

/**
 * 获取会话签名密钥
 */
function getSessionSecret(): string {
  const secret = process.env[SESSION_SECRET_ENV];
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`生产环境必须配置 ${SESSION_SECRET_ENV}`);
  }
  return DEV_FALLBACK_SECRET;
}

/**
 * 计算 HMAC 签名
 */
function signPayload(payload: string): string {
  return createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
}

/**
 * 安全比较签名（防时序攻击）
 */
function safeEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * 签发会话令牌
 *
 * @param payload 会话载荷（必须包含 exp）
 */
export function signSessionToken(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const signature = signPayload(body);
  return `${body}${TOKEN_SEPARATOR}${signature}`;
}

/**
 * 验证并解析会话令牌
 *
 * @param token 令牌字符串
 * @returns 载荷对象；签名无效或格式错误返回 null
 */
export function verifySessionToken<T extends { exp: number }>(token: string): T | null {
  try {
    const parts = token.split(TOKEN_SEPARATOR);
    if (parts.length !== 2) return null;

    const [body, signature] = parts;
    if (!body || !signature) return null;

    // 先校验签名，再解析内容
    const expected = signPayload(body);
    if (!safeEqual(signature, expected)) return null;

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as T;
    if (!payload || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;

    return payload;
  } catch {
    return null;
  }
}
