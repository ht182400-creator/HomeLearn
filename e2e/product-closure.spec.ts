/**
 * E2E：阶段4产品闭环 UI 流程
 * 案例库：tests/cases/product-closure-e2e.json（ID 与测试代码一一对应）
 * 说明：UI 流程通过 API 契约 mock 固定数据，真实数据库写入由集成测试覆盖。
 */
import { test, expect, type Page, type Route } from '@playwright/test';
import rawCases from '../tests/cases/product-closure-e2e.json';

interface E2ECase {
  id: string;
  description: string;
  input: { path: string; flow: string };
  expected: { visibleText: string[]; afterActionText: string };
}

const cases = rawCases as E2ECase[];

/**
 * 以 JSON 响应拦截请求
 */
async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

/**
 * 断言文本在可见元素中出现，避免命中隐藏的 select option
 */
async function expectVisibleText(page: Page, text: string): Promise<void> {
  await expect(page.locator(`:text("${text}"):visible`).first()).toBeVisible({ timeout: 10_000 });
}

/**
 * 家长题库审核发布流程
 */
async function runReviewFlow(page: Page, initialTexts: string[]): Promise<string> {
  let approved = false;
  await page.route('**/api/questions**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/api/questions' && method === 'GET') {
      await fulfillJson(route, {
        questions: [{
          id: 'q1',
          type: 'SINGLE_CHOICE',
          difficulty: 3,
          content: '<p>1+1=?</p>',
          subject: { id: 'subject-1', name: '数学', color: '#3b82f6' },
          grade: null,
          createdAt: new Date().toISOString(),
          source: 'OPEN_DATASET',
          authStatus: approved ? 'APPROVED' : 'PENDING',
          status: approved ? 'PUBLISHED' : 'DRAFT',
          metadata: { verified_by: approved ? 'teacher' : 'none' },
        }],
        pagination: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
      });
      return;
    }
    if (url.pathname === '/api/questions/q1' && method === 'PATCH') {
      approved = true;
      await fulfillJson(route, { message: '题目已审核发布', question: {} });
      return;
    }
    if (url.pathname === '/api/questions/subjects') {
      await fulfillJson(route, { subjects: [{ id: 'subject-1', name: '数学', code: 'MATH', color: '#3b82f6' }] });
      return;
    }
    if (url.pathname === '/api/questions/grades') {
      await fulfillJson(route, { grades: [] });
      return;
    }
    if (url.pathname === '/api/children') {
      await fulfillJson(route, { children: [] });
      return;
    }
    await route.continue();
  });
  await page.goto('/dashboard/questions');
  for (const text of initialTexts) {
    await expectVisibleText(page, text);
  }
  await page.getByTitle('审核发布').click();
  return '教师已审核';
}

/**
 * 题包导入流程
 */
async function runDatasetImportFlow(page: Page, initialTexts: string[]): Promise<string> {
  await page.route('**/api/questions/subjects', async (route) => {
    await fulfillJson(route, { subjects: [{ id: 'subject-1', name: '数学', code: 'MATH', color: '#3b82f6' }] });
  });
  await page.route('**/api/dataset/import', async (route) => {
    await fulfillJson(route, {
      result: {
        scanned: 1,
        normalized: 1,
        duplicates: 0,
        existing: 0,
        limited: 0,
        imported: 1,
        batches: 1,
        errors: [],
      },
    });
  });
  await page.goto('/dashboard/questions/import');
  for (const text of initialTexts) {
    await expectVisibleText(page, text);
  }
  await page.locator('#dataset-file').setInputFiles({
    name: 'tal-smoke.jsonl',
    mimeType: 'application/json',
    buffer: Buffer.from('{"question":"1+1=?","answer":"B"}\n'),
  });
  await page.getByRole('combobox').nth(1).click();
  await page.getByRole('option', { name: '数学' }).click();
  await page.getByRole('button', { name: '导入题包' }).click();
  return '新增 1 题';
}

/**
 * 学生按需生成解析流程
 */
async function runStudentAnalysisFlow(page: Page, initialTexts: string[]): Promise<string> {
  await page.route('**/api/student/questions**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/api/student/questions' && method === 'GET') {
      await fulfillJson(route, {
        questions: [{
          id: 'wq-1',
          masteryLevel: 1,
          attempts: 1,
          wrongAnswer: 'A',
          question: {
            id: 'q1',
            type: 'FILL_BLANK',
            content: '<p>1+1=?</p>',
            answer: '<p>B</p>',
            analysis: null,
            options: [],
            subject: { id: 'subject-1', name: '数学', color: '#3b82f6' },
            analysisStatus: {
              verifiedBy: 'none',
              needsReview: false,
              authStatus: 'PENDING',
              analysisSource: null,
              label: '暂无解析',
              hasAnalysis: false,
              isAiGenerated: false,
            },
          },
        }],
        subjects: [],
        stats: { total: 1, mastered: 0, wrong: 1 },
      });
      return;
    }
    if (url.pathname === '/api/student/questions/wq-1/review' && method === 'POST') {
      await fulfillJson(route, { success: true });
      return;
    }
    if (url.pathname === '/api/student/questions/wq-1/analysis' && method === 'POST') {
      await fulfillJson(route, {
        analysis: '<ol><li><strong>第1步</strong><p>1加1等于2。</p></li></ol>',
        needsReview: true,
        verifiedBy: 'none',
        version: 2,
        analysisStatus: {
          verifiedBy: 'none',
          needsReview: true,
          authStatus: 'PENDING',
          analysisSource: 'ai',
          label: 'AI 生成，待老师确认',
          hasAnalysis: true,
          isAiGenerated: true,
        },
      });
      return;
    }
    await route.continue();
  });

  await page.goto('/student/review');
  await page.getByPlaceholder('请输入你的答案...').fill('B');
  await page.getByRole('button', { name: '提交答案' }).click();
  for (const text of initialTexts) {
    await expectVisibleText(page, text);
  }
  await page.getByRole('button', { name: '生成 AI 解析' }).click();
  return 'AI 生成，待老师确认';
}

for (const testCase of cases) {
  test(`${testCase.id} ${testCase.description}`, async ({ page }) => {
    let afterActionText = '';
    if (testCase.input.flow === 'review') {
      afterActionText = await runReviewFlow(page, testCase.expected.visibleText);
    } else if (testCase.input.flow === 'datasetImport') {
      afterActionText = await runDatasetImportFlow(page, testCase.expected.visibleText);
    } else {
      afterActionText = await runStudentAnalysisFlow(page, testCase.expected.visibleText);
    }

    await expectVisibleText(page, afterActionText);
  });
}
