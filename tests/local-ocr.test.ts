/**
 * 本地 PaddleOCR 服务测试
 * 案例库：tests/cases/local-ocr.json（ID 与测试代码一一对应）
 * 覆盖成功识别、环境缺失、返回格式异常、业务错误、进程异常与超时配置
 */
import path from 'node:path';
import os from 'node:os';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import rawCases from './cases/local-ocr.json';

interface TestCase {
  id: string;
  description: string;
  input: {
    accessOk?: boolean;
    stdout?: string;
    execError?: string;
    ocrTimeoutMs?: string;
  };
  expected: {
    textContains?: string;
    pageCount?: number;
    errorContains?: string;
    execTimeoutMs?: number;
  };
}

const cases = rawCases as TestCase[];

const mocks = vi.hoisted(() => ({
  execFile: vi.fn(),
  access: vi.fn(),
  mkdtemp: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  rm: vi.fn(),
}));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));
vi.mock('node:fs/promises', () => ({
  default: {
    access: mocks.access,
    mkdtemp: mocks.mkdtemp,
    mkdir: mocks.mkdir,
    writeFile: mocks.writeFile,
    rm: mocks.rm,
  },
}));

/**
 * 读取字符串期望值
 */
function expectString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

describe('本地 OCR 服务', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    delete process.env.PADDLE_OCR_TIMEOUT_MS;
    mocks.mkdtemp.mockResolvedValue(path.join(os.tmpdir(), 'homlearn-ocr-test'));
    mocks.mkdir.mockResolvedValue(undefined);
    mocks.writeFile.mockResolvedValue(undefined);
    mocks.rm.mockResolvedValue(undefined);
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;

      if (input.ocrTimeoutMs !== undefined) {
        process.env.PADDLE_OCR_TIMEOUT_MS = input.ocrTimeoutMs;
      }

      if (input.accessOk === false) {
        mocks.access.mockRejectedValue(new Error('ENOENT'));
      } else {
        mocks.access.mockResolvedValue(undefined);
      }

      if (input.execError) {
        mocks.execFile.mockImplementation((_cmd, _args, _options, callback) => {
          callback(new Error(input.execError));
        });
      } else {
        mocks.execFile.mockImplementation((_cmd, _args, _options, callback) => {
          callback(null, { stdout: input.stdout ?? '', stderr: '' });
        });
      }

      const { recognizePdfWithLocalOcr } = await import('@/lib/services/local-ocr');

      if (expected.errorContains) {
        await expect(recognizePdfWithLocalOcr(Buffer.from('pdf'))).rejects.toThrow(
          expectString(expected.errorContains)
        );
        return;
      }

      const result = await recognizePdfWithLocalOcr(Buffer.from('pdf'));
      expect(result.text).toContain(expectString(expected.textContains));
      expect(result.pageCount).toBe(expected.pageCount);

      if (expected.execTimeoutMs !== undefined) {
        const options = mocks.execFile.mock.calls[0]?.[2] as { timeout?: number } | undefined;
        expect(options?.timeout).toBe(expected.execTimeoutMs);
      }
    });
  }
});
