/**
 * E2E：学生端首批 AppShell 迁移页面
 * 案例库：tests/cases/student-shell.json（ID 与测试代码一一对应）
 * 覆盖统一侧边导航、页面标题与路由可达性
 */
import { test, expect } from '@playwright/test';
import shellCases from '../tests/cases/student-shell.json';

interface ShellCase {
  id: string;
  description: string;
  input: { path: string; heading: string };
  expected: { navLink: string };
}

const cases = shellCases as ShellCase[];

for (const testCase of cases) {
  test(`${testCase.id} ${testCase.description}`, async ({ page }) => {
    await page.goto(testCase.input.path);

    // 案例库中的 heading 支持正则写法（如「错题复习|太棒了！」），覆盖空态与正常态
    await expect(
      page.getByRole('heading', { name: new RegExp(testCase.input.heading) })
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByRole('link', { name: testCase.expected.navLink })
    ).toBeVisible({ timeout: 10_000 });
  });
}
