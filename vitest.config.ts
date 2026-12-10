import { defineConfig } from 'vitest/config';
import path from 'path';

/**
 * Vitest 配置
 * 测试文件统一放在 tests/ 目录，与数据驱动案例库配合。
 *
 * 覆盖率策略（分层阈值，而非盲目追求 100%）：
 * - 纯逻辑模块（lib/solution、lib/session-token、lib/validators、lib/rag）要求 90%+
 * - 全项目仅统计 src/lib 下的可测逻辑，UI/API 由 E2E 覆盖
 * - 新模块加入时按此规则追加 include 与阈值
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      // 只统计测试实际导入的模块；Windows 下 all 模式会用大写盘符重复生成 0% 条目
      all: false,
      // 仅统计有测试价值的核心逻辑模块，避免 UI/路由框架代码稀释数据
      include: [
        'src/lib/session-token.ts',
        'src/lib/solution/**/*.ts',
        'src/lib/validators/**/*.ts',
        'src/lib/ai/gateway-policy.ts',
        'src/lib/ai/gateway.ts',
        'src/lib/ai/local-config.ts',
        'src/lib/dataset/**/*.ts',
        'src/lib/rag/**/*.ts',
      ],
      // 仓储层依赖真实数据库，由服务层用假仓储覆盖业务逻辑；
      // 排除构建产物与虚拟环境，避免 sourcemap 把同一源文件重复计入覆盖率
      exclude: [
        'src/lib/dataset/prisma-repository.ts',
        'src/lib/rag/prisma-repository.ts',
        '**/.next/**',
        '**/node_modules/**',
        '**/.venv-ocr/**',
      ],
      thresholds: {
        // 全局底线：核心模块行覆盖不低于 80%
        lines: 80,
        functions: 80,
        branches: 70,
        statements: 80,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
