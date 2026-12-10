/**
 * 题库管理权限与批量校验测试
 * 案例库：tests/cases/question-management.json（ID 一一对应）
 */
import { describe, expect, it } from 'vitest';
import type { UserRole } from '@prisma/client';
import rawCases from './cases/question-management.json';
import {
  buildReviewUpdate,
  canManageQuestion,
  canViewAllQuestions,
  VERIFIED_BY_META_KEY,
  type ReviewableQuestion,
} from '@/lib/services/question-admin';
import {
  BatchDeleteSchema,
  BatchReviewSchema,
  QueryQuestionsSchema,
} from '@/lib/validators/question';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const cases = rawCases as TestCase[];

/** 按数量构造批量 ID 列表 */
function buildIds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `q-${index + 1}`);
}

describe('题库管理权限与审核变更', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, () => {
      if (testCase.id === 'QM-008') {
        const parsed = QueryQuestionsSchema.parse(testCase.input.query);
        expect(parsed.scope).toBe(testCase.expected.scope);
        expect(parsed.difficulty).toBe(testCase.expected.difficulty);
        expect(parsed.page).toBe(testCase.expected.page);
        expect(parsed.pageSize).toBe(testCase.expected.pageSize);
        return;
      }

      if (testCase.id === 'QM-009' || testCase.id === 'QM-010') {
        const ids = testCase.input.ids || buildIds(testCase.input.count);
        const payload = { ...testCase.input, ids };
        const result = testCase.input.action === 'DELETE'
          ? BatchDeleteSchema.safeParse(payload)
          : BatchReviewSchema.safeParse(payload);
        expect(result.success).toBe(testCase.expected.valid);
        if (testCase.expected.action) {
          expect(result.success && result.data.action).toBe(testCase.expected.action);
          expect(result.success && result.data.ids.length).toBe(testCase.expected.count);
        }
        return;
      }

      if (testCase.id === 'QM-006' || testCase.id === 'QM-007') {
        const update = buildReviewUpdate(
          testCase.input.question as ReviewableQuestion,
          testCase.input.action,
          testCase.input.rejectReason,
          testCase.input.currentUserId
        );
        const questionData = update.questionData as Record<string, any>;
        const metadata = questionData.metadata as Record<string, unknown>;
        const versionData = update.versionData as Record<string, any>;
        const extra = versionData.extra as Record<string, unknown>;

        expect(versionData.version).toBe(testCase.expected.version);
        expect(questionData.authStatus).toBe(testCase.expected.authStatus);
        expect(questionData.status).toBe(testCase.expected.status);
        expect(questionData.isPublic).toBe(testCase.expected.isPublic);
        expect(questionData.rejectReason).toBe(testCase.expected.rejectReason);
        expect(metadata[VERIFIED_BY_META_KEY]).toBe(testCase.expected.verifiedBy);
        expect(Object.prototype.hasOwnProperty.call(metadata, 'rejectReason'))
          .toBe(testCase.expected.hasRejectReasonInMetadata);
        expect(Object.prototype.hasOwnProperty.call(versionData, 'analysis'))
          .toBe(testCase.expected.hasAnalysisInVersion);
        expect(extra.previousAuthStatus).toBe(testCase.input.question.authStatus);
        return;
      }

      const role = testCase.input.role as UserRole;
      if (testCase.expected.canViewAll !== undefined) {
        expect(canViewAllQuestions(role)).toBe(testCase.expected.canViewAll);
        return;
      }
      expect(canManageQuestion(
        testCase.input.questionUserId,
        testCase.input.currentUserId,
        role
      )).toBe(testCase.expected.canManage);
    });
  }
});
