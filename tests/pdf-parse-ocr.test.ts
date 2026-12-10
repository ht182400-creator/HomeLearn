/**
 * PDF 解析接口 OCR 与按题裁剪分支测试
 * 案例库：tests/cases/pdf-parse-ocr.json（ID 与测试代码一一对应）
 * 通过 mock 业务层验证 OCR 触发条件、图片注入与临时目录清理。
 */
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import rawCases from './cases/pdf-parse-ocr.json';

interface TestCase {
  id: string;
  description: string;
  input: {
    ocrAvailable: boolean;
    textLayer: string;
    imageCount?: number;
  };
  expected: {
    status: number;
    errorContains?: string;
    ocrUsed?: boolean;
    imageCount?: number;
    attachCalled?: boolean;
    cleanupCalled?: boolean;
  };
}

const cases = rawCases as TestCase[];

const mocks = vi.hoisted(() => ({
  isLocalOcrAvailable: vi.fn(),
  recognizePdfWithLocalOcr: vi.fn(),
  attachQuestionImages: vi.fn(),
  extractTextFromPDF: vi.fn(),
  identifyQuestionsFromText: vi.fn(),
  mkdtemp: vi.fn(),
  rm: vi.fn(),
}));

vi.mock('@/lib/services/local-ocr', () => ({
  isLocalOcrAvailable: () => mocks.isLocalOcrAvailable(),
  recognizePdfWithLocalOcr: (...args: unknown[]) => mocks.recognizePdfWithLocalOcr(...args),
}));

vi.mock('@/lib/services/question-image-crop', () => ({
  attachQuestionImages: (...args: unknown[]) => mocks.attachQuestionImages(...args),
}));

vi.mock('@/lib/services/pdf-parser', () => ({
  extractTextFromPDF: (...args: unknown[]) => mocks.extractTextFromPDF(...args),
  cleanText: (value: string) => value.trim(),
}));

vi.mock('@/lib/services/question-identifier', () => ({
  identifyQuestionsFromText: (...args: unknown[]) => mocks.identifyQuestionsFromText(...args),
}));

vi.mock('node:fs/promises', () => ({
  default: {
    mkdtemp: (...args: unknown[]) => mocks.mkdtemp(...args),
    rm: (...args: unknown[]) => mocks.rm(...args),
  },
}));

import { POST } from '@/app/api/pdf-parse/route';

/**
 * 构造带 PDF Base64 的解析请求。
 */
function makeRequest(): NextRequest {
  return new NextRequest('http://localhost:10001/api/pdf-parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pdfBase64: Buffer.from('%PDF-1.4').toString('base64') }),
  });
}

describe('PDF 解析接口 OCR 与裁剪分支', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.mkdtemp.mockResolvedValue(path.join('/tmp', 'homlearn-pdf-parse-test'));
    mocks.rm.mockResolvedValue(undefined);
    mocks.extractTextFromPDF.mockResolvedValue({ text: '', pageCount: 1 });
    mocks.isLocalOcrAvailable.mockResolvedValue(true);
    mocks.recognizePdfWithLocalOcr.mockResolvedValue({
      text: '1.如图求面积，请写出完整的计算过程。',
      pageCount: 1,
      pages: [{
        pageNumber: 1,
        imageFile: 'page_001.jpg',
        width: 1000,
        height: 1600,
        lines: [{ text: '1.如图求面积。', box: [50, 100, 500, 130] }],
      }],
    });
    mocks.identifyQuestionsFromText.mockResolvedValue({
      subject: 'math',
      subjectLabel: '数学',
      grade: '',
      rawText: '1.如图求面积。',
      hasApiKey: false,
      questions: [{
        number: '1',
        type: '其他',
        content: '1.如图求面积。',
        confidence: 0.6,
      }],
    });
    mocks.attachQuestionImages.mockImplementation(async (questions: any[]) => ({
      questions: questions.map((question) => ({
        ...question,
        content: `<img src="data:image/jpeg;base64,QUJD" />${question.content}`,
      })),
      imageCount: 1,
    }));
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;
      mocks.isLocalOcrAvailable.mockResolvedValue(input.ocrAvailable);
      mocks.extractTextFromPDF.mockResolvedValue({ text: input.textLayer, pageCount: 1 });
      mocks.attachQuestionImages.mockImplementation(async (questions: any[]) => ({
        questions,
        imageCount: input.imageCount ?? 0,
      }));

      const response = await POST(makeRequest());
      expect(response.status).toBe(expected.status);

      const data = await response.json();
      if (expected.errorContains) {
        expect(data.error ?? '').toContain(expected.errorContains);
      }
      if (expected.ocrUsed !== undefined) {
        expect(data.ocr?.used).toBe(expected.ocrUsed);
      }
      if (expected.imageCount !== undefined) {
        expect(data.ocr?.imageCount).toBe(expected.imageCount);
      }

      expect(mocks.attachQuestionImages.mock.calls.length > 0).toBe(expected.attachCalled ?? false);
      expect(mocks.rm.mock.calls.length > 0).toBe(expected.cleanupCalled ?? false);
      if (expected.attachCalled) {
        const outputDir = mocks.attachQuestionImages.mock.calls[0]?.[2] as string;
        expect(outputDir).toBe(path.join('/tmp', 'homlearn-pdf-parse-test', 'output'));
      }
    });
  }
});
