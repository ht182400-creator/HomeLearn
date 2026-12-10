/**
 * E2E：题库管理增强能力
 * 案例库：tests/cases/question-management-e2e.json（ID 一一对应）
 * UI 数据通过 API mock 固定，服务端权限由单测覆盖。
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import rawCases from '../tests/cases/question-management-e2e.json';

interface E2ECase {
  id: string;
  description: string;
  input: { flow: string; canViewAll: boolean };
  expected: { visibleText: string[]; queryKey: string; action?: string; optionText?: string; scope?: string; confirmed?: boolean };
}

const cases = rawCases as E2ECase[];

/** JSON 响应快捷返回 */
async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

/** 断言可见文本 */
async function expectVisibleText(page: Page, text: string): Promise<void> {
  await expect(page.locator(`:text("${text}"):visible`).first()).toBeVisible({ timeout: 10_000 });
}

/** 安装题库页所需 API mock */
async function installMocks(page: Page, canViewAll: boolean, onQuery: (query: string) => void, onBatch: (body: any) => void, onDeleteAll: (body: any) => void): Promise<void> {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();

    if (url.pathname === '/api/questions' && method === 'GET') {
      onQuery(url.search);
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
          authStatus: 'PENDING',
          status: 'DRAFT',
          metadata: { verified_by: 'none' },
        }],
        scope: 'mine',
        canViewAll,
        pagination: { total: 3, page: 1, pageSize: 20, totalPages: 3 },
      });
      return;
    }
    if (url.pathname === '/api/questions/batch' && method === 'POST') {
      onBatch(JSON.parse(route.request().postData() || '{}'));
      await fulfillJson(route, { success: true, action: 'DELETE', affected: 1 });
      return;
    }
    if (url.pathname === '/api/questions/delete-all' && method === 'POST') {
      onDeleteAll(JSON.parse(route.request().postData() || '{}'));
      await fulfillJson(route, { success: true, scope: 'mine', affected: 3 });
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
    if (url.pathname === '/api/catalog/textbook-editions') {
      await fulfillJson(route, { editions: [] });
      return;
    }
    if (url.pathname === '/api/catalog/key-points') {
      await fulfillJson(route, { keyPoints: [] });
      return;
    }
    await route.continue();
  });
}

for (const testCase of cases) {
  test(`${testCase.id} ${testCase.description}`, async ({ page }) => {
    let lastQuery = '';
    let batchBody: Record<string, any> = {};
    let deleteAllBody: Record<string, any> = {};
    page.on('dialog', (dialog) => dialog.accept());
    await installMocks(
      page,
      testCase.input.canViewAll,
      (query) => { lastQuery = query; },
      (body) => { batchBody = body; },
      (body) => { deleteAllBody = body; }
    );
    await page.goto('/dashboard/questions');

    for (const text of testCase.expected.visibleText) {
      await expectVisibleText(page, text);
    }

    if (testCase.input.flow === 'filters') {
      const difficulty = page.getByLabel('难度');
      await expect(difficulty).toBeVisible();
      await expect(difficulty.locator('option', { hasText: '全部难度' })).toHaveCount(1);
      await difficulty.selectOption('4');
      await expect.poll(() => lastQuery).toContain(testCase.expected.queryKey);
      return;
    }

    if (testCase.input.flow === 'scope') {
      const scopeSelect = page.getByLabel('管理视角');
      await expect(scopeSelect).toBeVisible();
      await expect(scopeSelect.locator('option', { hasText: testCase.expected.optionText || '全库题目' })).toHaveCount(1);
      await scopeSelect.selectOption('all');
      await expect.poll(() => lastQuery).toContain(testCase.expected.queryKey);
      return;
    }

    if (testCase.input.flow === 'batchDelete') {
      await page.getByLabel('选择题目').first().click();
      await page.getByRole('button', { name: '批量删除' }).click();
      await expect.poll(() => batchBody.action).toBe(testCase.expected.action);
      await expect(page.getByText(/已删除\s*1\s*道题目/)).toBeVisible({ timeout: 5_000 });
    }

    if (testCase.input.flow === 'deleteAll') {
      await page.getByRole('button', { name: '删除全部题目' }).click();
      await expect.poll(() => deleteAllBody.scope).toBe(testCase.expected.scope);
      await expect.poll(() => deleteAllBody.confirmed).toBe(testCase.expected.confirmed);
      await expect(page.getByText(/已删除\s*3\s*道题目/)).toBeVisible({ timeout: 5_000 });
    }
  });
}
