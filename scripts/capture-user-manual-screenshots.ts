/**
 * 用户操作手册完整截图采集脚本
 *
 * 用途：为 Doc/20 用户操作手册采集「完整页面」截图（fullPage），
 * 覆盖家长端与学生端核心流程。账号为专用演示账号，幂等注册，
 * 仅用于本地截图，不写入提交文档。
 *
 * 运行：npx tsx scripts/capture-user-manual-screenshots.ts
 * 产物：tests/screenshots/manual-full/*.png
 */
import { chromium, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// 演示账号常量（专用测试数据，实际应用不使用）
const DEMO = {
  email: 'manual@homelearn.demo',
  username: 'manualdemo',
  password: 'Demo@12345',
  childUsername: 'manualchild',
  childNickname: '示例孩子',
};

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:10001';
const OUT_DIR = path.resolve('tests/screenshots/manual-full');
const NAV_TIMEOUT = 60_000;

/** 等待页面稳定后截取完整长图 */
async function capture(page: Page, fileName: string, label: string): Promise<void> {
  try {
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    const target = path.join(OUT_DIR, `${fileName}.png`);
    await page.screenshot({ path: target, fullPage: true });
    process.stdout.write(`[SCREENSHOT] ${label} -> ${path.relative(process.cwd(), target)}\n`);
  } catch (error) {
    process.stderr.write(`[ERROR] ${label} 截图失败: ${error}\n`);
  }
}

/** 通过 API 幂等注册家长演示账号（已存在则忽略） */
async function registerIfNeeded(page: Page): Promise<void> {
  const response = await page.request.post(`${BASE_URL}/api/auth/register`, {
    data: {
      email: DEMO.email,
      username: DEMO.username,
      password: DEMO.password,
    },
  });
  const status = response.status();
  process.stdout.write(`[REGISTER] status=${status}\n`);
}

/** 家长登录 */
async function loginParent(page: Page): Promise<boolean> {
  await page.goto(`${BASE_URL}/login`, { timeout: NAV_TIMEOUT });
  await page.locator('#username').fill(DEMO.username);
  await page.locator('#password').fill(DEMO.password);
  await page.getByRole('button', { name: /^登录$/ }).click();
  try {
    await page.waitForURL(/\/dashboard/, { timeout: NAV_TIMEOUT });
    return true;
  } catch {
    process.stderr.write('[ERROR] 家长登录未跳转 /dashboard\n');
    return false;
  }
}

/**
 * 主流程：注册 → 登录 → 家长端逐页截图 → 退出 → 孩子端登录 → 学生端截图。
 */
async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser: Browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await registerIfNeeded(page);
    const loggedIn = await loginParent(page);
    if (!loggedIn) {
      process.stderr.write('[FATAL] 登录失败，终止截图\n');
      return;
    }

    const parentPages: Array<[string, string, string]> = [
      ['01-家长端首页', '/dashboard', '家长端首页'],
      ['02-孩子管理', '/dashboard/children', '孩子管理'],
      ['03-题库管理', '/dashboard/questions', '题库管理'],
      ['04-新建题目', '/dashboard/questions/new', '新建题目'],
      ['05-题目导入', '/dashboard/questions/import', '题目导入'],
      ['06-教材考点', '/dashboard/catalog', '教材考点'],
      ['07-AI辅导', '/dashboard/chat', 'AI 辅导'],
      ['08-拍题识别', '/dashboard/ocr', '拍题识别'],
      ['09-几何画板', '/dashboard/geometry', '几何画板'],
      ['10-动态讲解', '/dashboard/demo-animation', '动态讲解'],
      ['11-练习任务', '/dashboard/tasks', '练习任务'],
      ['12-学习目标', '/dashboard/goals', '学习目标'],
      ['13-学习报告', '/dashboard/reports', '学习报告'],
    ];
    for (const [fileName, route, label] of parentPages) {
      await page.goto(`${BASE_URL}${route}`, { timeout: NAV_TIMEOUT });
      await capture(page, fileName, label);
    }

    // 学生端：若演示孩子不存在则先创建，再切换孩子登录
    await page.goto(`${BASE_URL}/dashboard/children`, { timeout: NAV_TIMEOUT });
    const createTrigger = page.getByRole('button', { name: /添加第一个孩子|添加|新增孩子/ }).first();
    if (await createTrigger.count() > 0) {
      try {
        await createTrigger.click();
        await page.waitForTimeout(300);
        const nickname = page.locator('#nickname');
        if (await nickname.count() > 0) {
          await nickname.fill(DEMO.childNickname);
          const username = page.locator('#username');
          if (await username.count() > 0) await username.fill(DEMO.childUsername);
          const password = page.locator('#password');
          if (await password.count() > 0) await password.fill(DEMO.password);
          const save = page.getByRole('button', { name: /保存|创建|确定/ }).last();
          if (await save.count() > 0) await save.click();
          await page.waitForTimeout(800);
        }
      } catch (error) {
        process.stderr.write(`[WARN] 创建演示孩子跳过: ${error}\n`);
      }
    }
    await capture(page, '02-孩子管理-含数据', '孩子管理（含数据）');

    // 退出家长登录，切换孩子端
    const logout = page.getByRole('button', { name: /退出/ }).first();
    if (await logout.count() > 0) {
      await logout.click();
      await page.waitForTimeout(500);
    }
    await page.goto(`${BASE_URL}/login`, { timeout: NAV_TIMEOUT });
    await page.getByRole('button', { name: /我是孩子/ }).click();
    await page.locator('#username').fill(DEMO.childUsername);
    await page.locator('#password').fill(DEMO.password);
    await page.getByRole('button', { name: /开始学习/ }).click();

    const studentPages: Array<[string, string, string]> = [
      ['14-学生端首页', '/student', '学生端首页'],
      ['15-我的任务', '/student/tasks', '我的任务'],
      ['16-错题本', '/student/wrong', '错题本'],
      ['17-复习计划', '/student/review', '复习计划'],
      ['18-学习报告', '/student/report', '学习报告'],
    ];
    for (const [fileName, route, label] of studentPages) {
      await page.goto(`${BASE_URL}${route}`, { timeout: NAV_TIMEOUT });
      await capture(page, fileName, label);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  process.stderr.write(`[FATAL] 截图脚本异常: ${error}\n`);
  process.exitCode = 1;
});
