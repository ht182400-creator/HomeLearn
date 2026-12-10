/**
 * E2E：专项文件上传流程
 * 案例库：tests/cases/special-uploads.json
 * 说明：使用 Playwright setInputFiles 覆盖 agent-browser 无法自动化的系统文件对话框路径。
 */
import { test, expect, type Route } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import rawCases from '../tests/cases/special-uploads.json';

interface SpecialUploadCase {
  id: string;
  description: string;
  input: { path: string; file: string; action: string };
  expected: { visibleText: string[]; enabledButton: string };
}

const cases = rawCases as SpecialUploadCase[];
const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const DATASET_FILE_NAME = 'special-smoke.jsonl';
const PDF_FILE_NAME = 'special-smoke.pdf';
const OCR_FILE_NAME = 'special-smoke.png';

/**
 * 按案例 ID 获取测试数据
 */
function getCase(id: string): SpecialUploadCase {
  const found = cases.find((item) => item.id === id);
  if (!found) throw new Error(`Missing special upload case: ${id}`);
  return found;
}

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
 * 统一 mock 题库导入页依赖的字典与孩子列表
 */
async function mockImportDependencies(page: import('@playwright/test').Page): Promise<void> {
  await page.route('**/api/questions/subjects', async (route) => {
    await fulfillJson(route, {
      subjects: [{ id: 'subject-1', name: '数学', code: 'MATH', color: '#3b82f6' }],
    });
  });
  await page.route('**/api/questions/grades', async (route) => {
    await fulfillJson(route, { grades: [] });
  });
  await page.route('**/api/children', async (route) => {
    await fulfillJson(route, { children: [] });
  });
}

test.describe('专项文件上传', () => {
  test('TI-UI-001 JSONL 题包可选择并导入', async ({ page }) => {
    const testCase = getCase('TI-UI-001');
    await mockImportDependencies(page);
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

    await page.goto(testCase.input.path);
    await page.locator('#dataset-file').setInputFiles({
      name: DATASET_FILE_NAME,
      mimeType: 'application/json',
      buffer: Buffer.from('{"question":"1+1=?","answer":"B"}\n'),
    });
    await page.getByRole('combobox').nth(1).click();
    await page.getByRole('option', { name: '数学' }).click();
    await page.getByRole('button', { name: /导入题包/ }).click();

    for (const text of testCase.expected.visibleText) {
      await expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout: 10_000 });
    }
  });

  test('PDF-UI-001 PDF 文件可选择并进入配置步骤', async ({ page }) => {
    const testCase = getCase('PDF-UI-001');
    await mockImportDependencies(page);
    const pdf = await PDFDocument.create();
    pdf.addPage([200, 200]);
    const pdfBytes = await pdf.save();

    await page.goto(testCase.input.path);
    await page.locator('input[type="file"][accept*="pdf"]').setInputFiles({
      name: PDF_FILE_NAME,
      mimeType: 'application/pdf',
      buffer: Buffer.from(pdfBytes),
    });
    await expect(page.getByText(PDF_FILE_NAME)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /下一步：配置参数/ })).toBeEnabled();
    await page.getByRole('button', { name: /下一步：配置参数/ }).click();

    for (const text of testCase.expected.visibleText) {
      await expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout: 10_000 });
    }
  });

  test('OCR-UI-001 图片可选择并启用识别按钮', async ({ page }) => {
    const testCase = getCase('OCR-UI-001');
    await page.goto(testCase.input.path);
    await page.locator('input[type="file"][accept^="image"]').setInputFiles({
      name: OCR_FILE_NAME,
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_1X1_BASE64, 'base64'),
    });

    await expect(page.getByText(OCR_FILE_NAME)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /开始识别/ })).toBeEnabled();
  });
});
