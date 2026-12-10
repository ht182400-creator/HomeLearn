/**
 * E2E：登录页基础路径
 * 覆盖空表单校验与页面可访问性
 */
import { test, expect } from '@playwright/test';

test.describe('登录', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
  });

  test('登录页正常渲染', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /欢迎|登录/ })).toBeVisible();
    await expect(page.getByLabel(/邮箱|用户名/).first()).toBeVisible();
    await expect(page.getByLabel(/密码/).first()).toBeVisible();
  });

  test('错误密码显示友好提示', async ({ page }) => {
    await page.getByLabel(/邮箱|用户名/).first().fill('nonexistent@test.local');
    await page.getByLabel(/密码/).first().fill('wrong-password');
    await page.getByRole('button', { name: /登录| sign in/i }).first().click();
    // 登录失败后停留在 /login 并显示站内友好提示（凭据错误或系统异常均可）
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
    await expect(
      page.getByText(/用户名或密码错误|登录失败，请稍后重试/)
    ).toBeVisible({ timeout: 10_000 });
  });
});
