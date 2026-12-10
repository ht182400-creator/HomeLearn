/**
 * 按题图片裁剪服务测试
 * 案例库：tests/cases/question-image-crop.json（ID 与测试代码一一对应）
 * 覆盖按题号分组、章节标题过滤、HTML 转义、裁剪成功与失败兜底。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachQuestionImages,
  buildCropRequest,
  buildQuestionContentWithImage,
  buildQuestionLineGroups,
  mapGroupsToQuestions,
} from '@/lib/services/question-image-crop';
import type { OcrPage } from '@/lib/services/local-ocr';
import type { QuestionBlock } from '@/lib/services/question-identifier';
import rawCases from './cases/question-image-crop.json';

interface TestCase {
  id: string;
  description: string;
  input: {
    pages?: OcrPage[];
    questions?: { number: string | null; content: string }[];
    text?: string;
    dataUrls?: string[];
    stdout?: string;
    execError?: string;
  };
  expected: {
    groupCount?: number;
    numbers?: string[];
    firstKey?: string;
    firstRectY2GreaterThan?: number;
    firstRectY2LessThan?: number;
    firstRectY2LessThanOrEqual?: number;
    cropCount?: number;
    mappedIndexes?: number[];
    contains?: string[];
    contentEquals?: string;
    contentContains?: string;
    imageCount?: number;
    warningContains?: string;
  };
}

const cases = rawCases as TestCase[];

const mocks = vi.hoisted(() => ({
  execFile: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));
vi.mock('node:fs/promises', () => ({ default: { writeFile: mocks.writeFile } }));

/**
 * 构造最小题目对象，避免测试依赖完整题型字段。
 */
function makeQuestion(number: string | null, content: string): QuestionBlock {
  return {
    number,
    type: '其他',
    content,
    confidence: 0.6,
  };
}

describe('按题图片裁剪服务', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.writeFile.mockResolvedValue(undefined);
    mocks.execFile.mockImplementation((_cmd, _args, _options, callback) => {
      callback(null, { stdout: JSON.stringify({ ok: true, images: [] }), stderr: '' });
    });
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      const { input, expected } = testCase;

      if (['CROP-001', 'CROP-008', 'CROP-009', 'CROP-010'].includes(testCase.id)) {
        const groups = buildQuestionLineGroups(input.pages ?? []);
        expect(groups).toHaveLength(expected.groupCount ?? 0);
        if (expected.numbers) expect(groups.map((group) => group.number)).toEqual(expected.numbers);
        if (expected.firstKey) expect(groups[0]?.key).toBe(expected.firstKey);
        if (expected.firstRectY2GreaterThan !== undefined) {
          expect(groups[0]?.rect[3]).toBeGreaterThan(expected.firstRectY2GreaterThan);
        }
        if (expected.firstRectY2LessThan !== undefined) {
          expect(groups[0]?.rect[3]).toBeLessThan(expected.firstRectY2LessThan);
        }
        if (expected.firstRectY2LessThanOrEqual !== undefined) {
          expect(groups[0]?.rect[3]).toBeLessThanOrEqual(expected.firstRectY2LessThanOrEqual);
        }
        if (expected.cropCount !== undefined) {
          const request = buildCropRequest(input.pages ?? [], groups.map((group) => ({
            key: group.key,
            pageNumber: group.pageNumber,
          })), groups);
          expect(request.crops).toHaveLength(expected.cropCount);
        }
        return;
      }

      if (testCase.id === 'CROP-002') {
        const groups = buildQuestionLineGroups(input.pages ?? []);
        const questions = (input.questions ?? []).map((item) => makeQuestion(item.number, item.content));
        const mapped = mapGroupsToQuestions(groups, questions);
        expect(Array.from(mapped.keys())).toEqual(expected.mappedIndexes ?? []);
        return;
      }

      if (testCase.id === 'CROP-003' || testCase.id === 'CROP-004') {
        const content = buildQuestionContentWithImage(input.text ?? '', input.dataUrls ?? []);
        if (expected.contentEquals !== undefined) {
          expect(content).toBe(expected.contentEquals);
        } else {
          for (const fragment of expected.contains ?? []) expect(content).toContain(fragment);
        }
        return;
      }

      if (input.execError) {
        mocks.execFile.mockImplementation((_cmd, _args, _options, callback) => {
          callback(new Error(input.execError));
        });
      } else if (input.stdout) {
        mocks.execFile.mockImplementation((_cmd, _args, _options, callback) => {
          callback(null, { stdout: input.stdout, stderr: '' });
        });
      }

      const questions = (input.questions ?? []).map((item) => makeQuestion(item.number, item.content));
      const result = await attachQuestionImages(questions, input.pages ?? [], '/tmp/ocr-output');

      expect(result.imageCount).toBe(expected.imageCount ?? 0);
      if (expected.warningContains) {
        expect(result.warning ?? '').toContain(expected.warningContains);
      }
      if (expected.contentEquals !== undefined) {
        expect(result.questions[0]?.content).toBe(expected.contentEquals);
      }
      if (expected.contentContains) {
        expect(result.questions.map((question) => question.content).join('\n')).toContain(expected.contentContains);
      }
    });
  }
});
