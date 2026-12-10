/**
 * E2E：教材版本 / 校内考点 / RAG 管理页
 * 案例库：tests/cases/catalog-rag-e2e.json（ID 与测试代码一一对应）
 * 说明：UI 流程通过 API 契约 mock 固定数据，真实数据库与检索逻辑由集成测试覆盖。
 */
import { test, expect, type Page, type Route } from '@playwright/test';
import rawCases from '../tests/cases/catalog-rag-e2e.json';

interface E2ECase {
  id: string;
  description: string;
  input: { path: string; flow: string };
  expected: { visibleText: string[]; afterActionText: string };
}

interface CatalogItem {
  id: string;
  name: string;
  code: string;
  subject?: { name: string };
  edition?: { name: string } | null;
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
 * 断言文本在可见元素中出现
 */
async function expectVisibleText(page: Page, text: string): Promise<void> {
  await expect(page.locator(`:text("${text}"):visible`).first()).toBeVisible({ timeout: 20_000 });
}

/**
 * 初始化目录页所需 API mock
 */
async function setupCatalogRoutes(
  page: Page,
  options: { withEdition?: boolean; withKeyPoint?: boolean } = {}
): Promise<void> {
  const editions: CatalogItem[] = options.withEdition
    ? [{ id: 'edition-1', name: '人教版一年级', code: 'RJ-G1', subject: { name: '数学' } }]
    : [];
  const keyPoints: CatalogItem[] = options.withKeyPoint
    ? [{ id: 'kp-1', name: '分数加减法', code: 'FRACTION', subject: { name: '数学' }, edition: { name: '人教版一年级' } }]
    : [];

  await page.route('**/api/subjects', async (route) => {
    await fulfillJson(route, { subjects: [{ id: 'subject-1', name: '数学', code: 'MATH', color: '#3b82f6' }] });
  });
  await page.route('**/api/questions**', async (route) => {
    await fulfillJson(route, {
      questions: [{
        id: 'q-1',
        type: 'SINGLE_CHOICE',
        difficulty: 3,
        content: '<p>分数加法 先通分 再相加</p>',
        subject: { id: 'subject-1', name: '数学', color: '#3b82f6' },
        grade: null,
        createdAt: new Date().toISOString(),
      }],
      pagination: { total: 1, page: 1, pageSize: 100, totalPages: 1 },
    });
  });

  await page.route('**/api/catalog/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const path = url.pathname;

    if (path.endsWith('/textbook-editions') && method === 'GET') {
      await fulfillJson(route, { editions });
      return;
    }
    if (path.endsWith('/textbook-editions') && method === 'POST') {
      const body = route.request().postDataJSON() as { name: string; code: string };
      editions.push({ id: 'edition-1', name: body.name, code: body.code, subject: { name: '数学' } });
      await fulfillJson(route, { edition: editions[editions.length - 1] }, 201);
      return;
    }
    if (path.endsWith('/key-points') && method === 'GET') {
      await fulfillJson(route, { keyPoints });
      return;
    }
    if (path.endsWith('/key-points') && method === 'POST') {
      const body = route.request().postDataJSON() as { name: string; code: string };
      keyPoints.push({ id: 'kp-1', name: body.name, code: body.code, subject: { name: '数学' } });
      await fulfillJson(route, { keyPoint: keyPoints[keyPoints.length - 1] }, 201);
      return;
    }
    if (path.endsWith('/bind') && method === 'POST') {
      await fulfillJson(route, { success: true, editionCount: 1, keyPointCount: 1 });
      return;
    }
    await route.continue();
  });

  await page.route('**/api/rag/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname.endsWith('/index')) {
      const task = {
        taskId: 'task-1',
        status: 'SUCCEEDED',
        limit: 50,
        attempts: 1,
        maxAttempts: 3,
        scanned: 1,
        indexed: 1,
        skipped: 0,
        failed: 0,
        lastError: null,
        createdAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      };
      await fulfillJson(route, method === 'POST' ? { ...task, status: 'QUEUED' } : task, method === 'POST' ? 202 : 200);
      return;
    }
    if (url.pathname.endsWith('/search')) {
      await fulfillJson(route, {
        usedEmbedding: true,
        hits: [{
          questionId: 'q-1',
          score: 0.812,
          text: '分数加法 先通分 再相加',
          editionNames: ['人教版一年级'],
          keyPointNames: ['分数加减法'],
        }],
        context: '【校内题库参考】分数加法 先通分 再相加',
      });
      return;
    }
    await route.continue();
  });
}

/**
 * 新增教材版本流程
 */
async function runCreateEditionFlow(page: Page, initialTexts: string[]): Promise<string> {
  await setupCatalogRoutes(page);
  await page.goto('/dashboard/catalog');
  for (const text of initialTexts) await expectVisibleText(page, text);

  await page.locator('#edition-name').fill('人教版一年级');
  await page.locator('#edition-code').fill('RJ-G1');
  await page.locator('#edition-subject').selectOption({ label: '数学' });
  await page.locator('#edition-grade').fill('PRIMARY_1');
  await page.getByRole('button', { name: '保存教材版本' }).click();
  return '人教版一年级（RJ-G1）';
}

/**
 * 新增校内考点流程
 */
async function runCreateKeyPointFlow(page: Page, initialTexts: string[]): Promise<string> {
  await setupCatalogRoutes(page, { withEdition: true });
  await page.goto('/dashboard/catalog');
  for (const text of initialTexts) await expectVisibleText(page, text);

  await page.locator('#kp-name').fill('分数加减法');
  await page.locator('#kp-code').fill('FRACTION');
  await page.locator('#kp-subject').selectOption({ label: '数学' });
  await page.locator('#kp-edition').selectOption('edition-1');
  await page.locator('#kp-keywords').fill('分数,通分');
  await page.getByRole('button', { name: '保存考点' }).click();
  return '分数加减法（FRACTION）';
}

/**
 * 题目绑定流程
 */
async function runBindFlow(page: Page, initialTexts: string[]): Promise<string> {
  await setupCatalogRoutes(page, { withEdition: true, withKeyPoint: true });
  await page.goto('/dashboard/catalog');
  for (const text of initialTexts) await expectVisibleText(page, text);

  const bindResponse = page.waitForResponse(
    (response) => response.url().includes('/api/catalog/bind') && response.request().method() === 'POST'
  );
  await page.locator('#bind-question').selectOption('q-1');
  await page.locator('#bind-edition').selectOption('edition-1');
  await page.locator('#bind-keypoint').selectOption('kp-1');
  await page.getByRole('button', { name: '更新绑定' }).click();
  const response = await bindResponse;
  expect(response.status()).toBe(200);
  return '题目绑定';
}

/**
 * 建立索引并检索流程
 */
async function runIndexSearchFlow(page: Page, initialTexts: string[]): Promise<string> {
  await setupCatalogRoutes(page, { withEdition: true, withKeyPoint: true });
  await page.goto('/dashboard/catalog');
  for (const text of initialTexts) await expectVisibleText(page, text);

  await page.getByRole('button', { name: '建立索引' }).click();
  await expectVisibleText(page, '扫描 1 / 新索引 1 / 跳过 0 / 失败 0');

  await page.getByPlaceholder('输入题目或知识点进行检索').fill('分数加法');
  const searchResponse = page.waitForResponse(
    (response) => response.url().includes('/api/rag/search') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: '检索', exact: true }).click();
  const response = await searchResponse;
  expect(response.status()).toBe(200);
  await expectVisibleText(page, '向量召回：已启用');
  await expectVisibleText(page, '命中 1 条');
  return '分数加法';
}

for (const testCase of cases) {
  test(`${testCase.id} ${testCase.description}`, async ({ page }) => {
    let afterActionText = '';
    switch (testCase.input.flow) {
      case 'createEdition':
        afterActionText = await runCreateEditionFlow(page, testCase.expected.visibleText);
        break;
      case 'createKeyPoint':
        afterActionText = await runCreateKeyPointFlow(page, testCase.expected.visibleText);
        break;
      case 'bindQuestion':
        afterActionText = await runBindFlow(page, testCase.expected.visibleText);
        break;
      default:
        afterActionText = await runIndexSearchFlow(page, testCase.expected.visibleText);
    }
    await expectVisibleText(page, afterActionText);
  });
}
