import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E 配置
 * 测试关键用户路径：登录 → 动态讲解演示
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:10001',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    // Windows 下首次 next dev 编译实测可达 210s，预留 5 分钟避免 E2E 启动假失败
    // 应用端口统一为 10001，不占用 10000 以下端口
    command: 'npm run dev',
    url: 'http://localhost:10001/login',
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
