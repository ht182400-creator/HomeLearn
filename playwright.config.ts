import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E 配置
 * 覆盖登录、家长端题库/导入、学生端导航与动态讲解等关键路径。
 */
/**
 * 并发与超时采用稳定默认值，避免 Windows 下 next dev 首次编译导致页面加载超时假失败。
 * 可用 E2E_WORKERS / E2E_TIMEOUT 环境变量在 CI 中按需覆盖。
 */
const DEFAULT_WORKERS = 1;
const DEFAULT_TIMEOUT = 60_000;

export default defineConfig({
  testDir: './e2e',
  timeout: Number(process.env.E2E_TIMEOUT) || DEFAULT_TIMEOUT,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: Number(process.env.E2E_WORKERS) || DEFAULT_WORKERS,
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
