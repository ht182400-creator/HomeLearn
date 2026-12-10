/**
 * PDF 文本提取初始化参数测试
 * 案例库：tests/cases/pdf-parser.json（ID 一一对应）
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPdfDocumentOptions } from '@/lib/services/pdf-parser';
import rawCases from './cases/pdf-parser.json';

interface TestCase {
  id: string;
  description: string;
  input: { bufferText?: string };
  expected: {
    cMapPacked?: boolean;
    dataLength?: number;
    cMapDir?: string;
    standardFontDir?: string;
    hasDomMatrix?: boolean;
    hasPath2D?: boolean;
  };
}

const cases = rawCases as TestCase[];

describe('PDF 文本提取初始化参数', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, () => {
      if (testCase.id === 'PDF-PARSE-002') {
        expect(typeof (globalThis as any).DOMMatrix).toBe('function');
        expect(typeof (globalThis as any).Path2D).toBe('function');
        return;
      }

      const options = buildPdfDocumentOptions(Buffer.from(testCase.input.bufferText ?? ''));

      expect(options.data).toBeInstanceOf(Uint8Array);
      expect(options.data.length).toBe(testCase.expected.dataLength);
      expect(options.cMapPacked).toBe(testCase.expected.cMapPacked);
      expect(options.cMapUrl).toContain(`${testCase.expected.cMapDir}${path.sep}`);
      expect(options.standardFontDataUrl).toContain(`${testCase.expected.standardFontDir}${path.sep}`);
      expect(options.cMapUrl.endsWith(path.sep)).toBe(true);
      expect(options.standardFontDataUrl.endsWith(path.sep)).toBe(true);
      expect(fs.existsSync(options.cMapUrl)).toBe(true);
      expect(fs.existsSync(options.standardFontDataUrl)).toBe(true);
    });
  }
});
