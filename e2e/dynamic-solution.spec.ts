/**
 * E2E：动态解题讲解演示
 * 覆盖分镜播放、步骤切换、进度跳转与语音开关
 */
import { test, expect } from '@playwright/test';

test.describe('动态解题讲解', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard/demo-animation');
  });

  test('页面加载并显示第一幕分镜', async ({ page }) => {
    await expect(page.getByText('动态解题讲解演示')).toBeVisible();
    await expect(page.getByText('等腰三角形：证明 AD ⊥ BC')).toBeVisible();
    await expect(page.getByText('读题与已知条件')).toBeVisible();
    await expect(page.getByText(/第 1 \/ 4 步/)).toBeVisible();
  });

  test('点击下一步推进到第二幕', async ({ page }) => {
    await page.getByRole('button', { name: '下一步' }).click();
    await expect(page.getByText('连接 AD，构造两个三角形')).toBeVisible();
    await expect(page.getByText(/第 2 \/ 4 步/)).toBeVisible();
  });

  test('点击进度条可跳转到最后一幕', async ({ page }) => {
    await page.getByRole('button', { name: '跳转到第 4 步' }).click();
    await expect(page.getByText('得出结论')).toBeVisible();
    await expect(page.getByText(/第 4 \/ 4 步/)).toBeVisible();
  });

  test('步骤导航边界：第一幕不可回退，最后一幕不可前进', async ({ page }) => {
    await expect(page.getByRole('button', { name: '上一步' })).toBeDisabled();

    await page.getByRole('button', { name: '跳转到第 4 步' }).click();
    await expect(page.getByRole('button', { name: '下一步' })).toBeDisabled();
  });

  test('播放/暂停与重新播放按钮可用', async ({ page }) => {
    // 使用 exact 避免与「重新播放」按钮冲突（Playwright strict mode）
    const playButton = page.getByRole('button', { name: '播放', exact: true });
    await expect(playButton).toBeVisible();
    await playButton.click();
    await expect(page.getByRole('button', { name: '暂停' })).toBeVisible();

    await page.getByRole('button', { name: '重新播放' }).click();
    await expect(page.getByText(/第 1 \/ 4 步/)).toBeVisible();
  });

  test('AppShell 导航包含动态讲解入口', async ({ page }) => {
    await expect(page.getByRole('link', { name: '动态讲解' })).toBeVisible();
  });
});
