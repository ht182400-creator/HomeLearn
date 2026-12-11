# 🏠 家学 HomeLearn

> 家庭智能学习平台 - 让家长成为孩子学习的智慧引路人

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Next.js](https://img.shields.io/badge/Next.js-14-black)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue)](https://www.typescriptlang.org/)

## ✨ 特性

- 🤖 **AI 智能辅导** - 拍照即识别，AI 详细讲解每道题
- 🧠 **本地模型可选接入** - Ollama/vLLM OpenAI-compatible 接口，默认关闭，失败自动回退云端
- 🎬 **分镜驱动动态讲解** - SVG + KaTeX 逐步揭示，支持语音旁白
- 📚 **科学艾宾浩斯复习** - 基于遗忘曲线自动安排复习时间
- 👨‍👩‍👧 **家长深度参与** - 家长可手写讲解、录制视频
- 🔒 **数据完全私有** - 部署在本地，数据不出家门
- 🌐 **多专项学科支持** - 数学公式、几何画板、英语语音评测、文言文注音
- 📥 **开源题库导入** - TAL-SCQ5K-CN / CMATH / Ape210K 可入库（Ape210K 授权已由使用者确认）
- 📄 **扫描 PDF 导入** - 文本层为空时自动调用本地开源 PaddleOCR，并按题保留 PDF 原图区域，减少图形被识别成文字的错误
- 💰 **零成本启动** - 使用免费 AI API，家庭使用零成本

## 🚀 快速开始

### 环境要求

- Node.js >= 18.0.0
- PostgreSQL >= 16
- Redis (可选，用于缓存)

### 1. 克隆项目

```bash
git clone <repository-url>
cd HomeLearn
```

### 2. 安装依赖

```bash
npm install
```

### 3. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env` 文件，填入您的配置：

```env
# 数据库
DATABASE_URL="postgresql://postgres:password@localhost:5432/homelearn"

# 认证密钥 (生成随机字符串)
NEXTAUTH_SECRET="your-secret-key"

# AI API (至少配置一个)
DEEPSEEK_API_KEY="your-deepseek-api-key"
DASHSCOPE_API_KEY="your-dashscope-api-key"
ZHIPU_API_KEY="your-zhipu-api-key"

# 本地 OpenAI-compatible 模型（可选，默认关闭）
LOCAL_LLM_ENABLED="false"
LOCAL_LLM_BASE_URL="http://127.0.0.1:11434/v1"
LOCAL_LLM_MODEL="qwen2.5:7b"
LOCAL_LLM_API_KEY=""
LOCAL_LLM_TIMEOUT_MS="30000"

# Azure 语音 (可选)
AZURE_SPEECH_KEY="your-azure-speech-key"
```

### 4. 初始化数据库

```bash
# 生成 Prisma Client
npm run db:generate

# 推送数据库结构
npm run db:push
```

### 5. 启动开发服务器

```bash
npm run dev
```

打开 [http://localhost:10001](http://localhost:10001) 查看效果。

> Windows 用户也可直接双击 `start-app.bat`：脚本会检查端口、环境与旧进程后启动开发服务器；脚本先读 `.env` 再用 `.env.local` 覆盖同名键；当 `LOCAL_LLM_ENABLED` 为 `true`/`1`/`yes`/`on` 时，还会检查 Ollama 的 `11434` 端口、CLI 与 `LOCAL_LLM_MODEL` 标签并给出非阻断提示；随后停止旧的 `ollama run` 会话，并在脚本顶部 `OLLAMA_RUN_DIR` 指定的工作目录重新启动；主窗口会打印工作目录与启动命令，新窗口会先显示 `cd` 路径再进入 `ollama run`（不会停止 `ollama serve`，也不会自动下载模型），最后启动应用。重启后若确认会话未启动，窗口会直接提示手动启动命令：`cd /d` 到配置目录后执行 `ollama run <模型>`。该文件必须保持 CRLF 换行。

## 📁 项目结构

```
HomeLearn/
├── Doc/                    # 评审、测试方案、开源题库落地方案
├── prisma/
│   ├── schema.prisma       # 数据库模型
│   ├── seed.ts             # 开源题库导入入口
│   └── migrations/         # 枚举补丁等 SQL
├── src/
│   ├── app/                # Next.js App Router
│   │   ├── api/            # API 路由
│   │   ├── dashboard/      # 家长控制台
│   │   ├── student/        # 孩子学习端（当前主路径）
│   │   ├── learn/          # 兼容旧目录（当前为空）
│   │   ├── login/          # 登录页
│   │   └── register/       # 注册页
│   ├── components/
│   │   ├── layout/         # AppShell、错误/加载/空态组件
│   │   ├── learning/       # 分镜动态讲解
│   │   └── ui/             # UI 组件库
│   └── lib/
│       ├── ai/             # AI 网关与策略
│       ├── dataset/        # 数据集契约、适配器、导入服务
│       ├── solution/       # 解析生成/校验与分镜构建器
│       ├── validators/     # Zod 校验
│       ├── auth.ts         # 认证配置
│       ├── db.ts           # Prisma 客户端
│       └── utils.ts        # 工具函数
├── tests/                  # Vitest 用例、案例库、fixtures、日志
├── e2e/                    # Playwright E2E
├── vitest.config.ts
├── playwright.config.ts
├── start-app.bat
└── types/                  # TypeScript 类型
```

## 🛠️ 技术栈

| 类别 | 技术 |
|------|------|
| 前端框架 | Next.js 14 (App Router) |
| UI 组件 | Tailwind CSS + shadcn/ui + 设计令牌 |
| 数据库 | PostgreSQL + Prisma ORM |
| 认证 | NextAuth.js v4 + 签名 child_session |
| AI 能力 | DeepSeek / 通义千问 / 智谱GLM，网关支持容错状态机；可选 Ollama/vLLM 本地模型（默认关闭） |
| 动态讲解 | SVG + KaTeX + Web Speech API（暂不引入 three.js） |
| 开源题库 | TAL-SCQ5K-CN / CMATH / Ape210K 可导入（Ape210K 授权已由使用者确认） |
| 测试 | Vitest + V8 覆盖率 + Playwright E2E |
| 语音评测 | 微软 Azure |
| 文件存储 | MinIO (S3 兼容) |

## 📖 开发指南

> 📋 **项目评审**：[多角色深度评审与优化建议（2026-12-08）](Doc/14_多角色深度评审与优化建议_2026-12-08.md) —— 含当前实现差距、架构与界面重构蓝图、P0/P1/P2 路线图。建议在开始新功能前先阅读。
>
> 🧪 **测试方案**：[专业测试方案 — 金字塔与 E2E 结合](Doc/15_专业测试方案_金字塔与E2E结合.md) —— ISTQB 分层测试、数据驱动案例库、CI 门禁。当前 271 个 Vitest 用例 + 26 个 E2E 用例；覆盖率 92.75% 行 / 75.26% 分支 / 83.08% 函数 / 92.75% 语句。测试用 `npm run test` / `npm run test:e2e`；Vitest 覆盖率显式关闭 `all`，只统计测试实际导入的模块，避免 Windows 盘符大小写把同一文件算成 0% 与正常覆盖两份。完整检查用 `npm run check`，日志见 `tests/logs/`。
>
> 📚 **开源题库与模型方案**：[开源题库与模型落地方案](Doc/16_开源题库与模型落地方案_2026-12-08.md) —— 按“合规契约 → 种子导入 → 本地模型 → 解析校验 → 产品闭环 → 扩展授权”六阶段推进；阶段 0~4 已完成，包含家长筛选/审核/题包导入、学生端可信度标识与按需解析、结构化解析驱动的动态讲解；阶段 5 待实施。
>
> 📊 **三个数据集使用指南**：[TAL / CMATH / Ape210K 在 App 中的使用指南](Doc/17_三个开源数据集在App中的使用指南_2026-12-08.md) —— 真实文件结构、字段映射、导入命令、优缺点、使用范围与兼容性对照。
>
> 📥 **开源题库导入**：`npm run db:import:tal -- <路径>` 保持兼容；通用命令为 `npm run db:import -- --dataset CMATH <路径>`（也支持 `--dataset TAL_SCQ5K_CN`）。可选环境变量：`IMPORT_LIMIT`、`IMPORT_BATCH_SIZE`、`IMPORT_DATASET_ID`、`DATASET_PATH`、`TAL_SCQ5K_PATH`、`SEED_USER_EMAIL`；导入题默认 `DRAFT` / `PENDING`。Ape210K 数据许可未在仓库声明，但使用者已确认授权允许，正式导入已放行（license 标记为 USER_CONFIRMED）。合成样本见 `tests/fixtures/`；真实数据已执行 TAL 200 题冒烟写库与 CMATH 600 题正式写库，Ape210K 已放行写库，数据库读写验证通过。题包去重按当前登录用户隔离，避免 CLI 预导入的数据让页面导入误判为“已存在”。
>
> 🧠 **本地模型**：在 `.env` 中设置 `LOCAL_LLM_ENABLED="true"` 后按 `.env.example` 调整 `LOCAL_LLM_BASE_URL`、`LOCAL_LLM_MODEL`、`LOCAL_LLM_API_KEY`、`LOCAL_LLM_TIMEOUT_MS`；`LOCAL_LLM_MODEL` 必须与 `ollama list` 中的标签一致（例如只安装了 `qwen2.5:latest` 时不要配置 `qwen2.5:7b`），`start-app.bat` 会在启用本地模型时给出端口/CLI/标签提示，并停止旧的 `ollama run` 会话后在脚本顶部 `OLLAMA_RUN_DIR` 指定目录重启，重启后确认失败会在窗口提示手动启动命令（不启动/停止 `ollama serve`、不下载模型）；未开启时完全不注册本地适配器。本地失败或超时自动回退云端，因此本地模型不可用通常不会导致应用启动失败；调用账本不记录学生请求正文，本仓库未下载或部署真实模型。
>
> 📄 **PDF 导入与本地 OCR**：`/api/pdf-parse` 优先读取 PDF 文本层；文本层为空时调用项目内 `.venv-ocr` 环境里的本地开源 PaddleOCR（入口 `scripts/ocr_pdf.py`），使用 `pypdfium2` 渲染 PDF、`PP-OCRv5_mobile_det/rec` 做文本检测与识别，识别文本再进入题目拆分。依赖见 `requirements-ocr.txt`；可用 `PADDLE_OCR_PYTHON` 覆盖 Python 路径、`PADDLE_OCR_TIMEOUT_MS` 调整单次 OCR 超时（默认 15 分钟）、`NEXT_PUBLIC_PDF_MAX_UPLOAD_MB` 调整上传上限（默认 50MB，前后端一致）；自托管 Node 的 Route Handler 无框架级请求体上行限制，超过上限由应用返回 413。PaddlePaddle 3.3.x 的 oneDNN/PIR 兼容开关已在脚本入口内置，stdout 强制 UTF-8 字节输出，避免 Windows 下中文变替换字符。真实 4 页扫描件冒烟约 91 秒完成，接口返回 `ocr.used=true`、`pageCount=4`。导入页在解析期间显示阶段、已用时和进度条，可手动取消；超过 `NEXT_PUBLIC_PDF_PARSE_TIMEOUT_MS`（默认 15 分钟）自动失败并给出友好提示。`src/lib/services/pdf-parser.ts` 为 PDF.js 注入 `cMapUrl`/`cMapPacked`/`standardFontDataUrl`，修复 `loadFont - translateFont failed`、`CMap baseUrl` 未指定警告；同时提供轻量 `DOMMatrix`/`Path2D` 占位，消除 Node 下可选 canvas 渲染警告，不安装 native canvas。Windows 下若 `.next` 缓存损坏导致 E2E 运行时 `MODULE_NOT_FOUND`，可用 `NEXT_DIST_DIR` 指定新的构建输出目录隔离旧缓存。OCR 现在同时输出每页渲染图和带坐标的文本行；`src/lib/services/question-image-crop.ts` 按题号分组后调用 `scripts/crop_questions.py`，把每题整页宽度区域裁成 JPEG Data URL 写入 `Question.content`，OCR 文字折叠在“识别文字（辅助）”中兜底；单题最多保留 2 张裁剪图，裁剪失败会自动保留纯文本并在解析结果里返回 `ocr.warning`。页面图片是本次解析的临时文件，结束后统一清理。
>
> 🧾 **AI 解析生成**：`src/lib/solution/analysis-generator.ts` 输出分步解析、最终答案、置信度与复核标记；选择题、判断题、计算题做确定性答案校验，证明/写作类强制人工复核。解析经 `src/lib/solution/analysis-store.ts` 写入 `Question.analysis` 并创建 `QuestionVersion`，默认不覆盖已有解析，显式重新生成才允许覆盖。
>
> 🔁 **阶段 4 产品闭环**：家长题库 `/dashboard/questions` 支持关键词、学科、题型、年级、难度、来源、审核状态、可信度、教材版本与校内考点筛选，并提供分页、批量发布/驳回/删除，以及“删除全部题目”按钮（默认当前账号，管理员全库视角才允许删全库；不受题型/筛选/分页影响，需二次确认）；普通用户只看本人题目，`ADMIN` 可切换全库视角，批量审核会写入 `QuestionVersion` 留痕。学生端显示“教师已审核/自动校验通过/AI 生成，待老师确认”，无解析时可按需生成；动态讲解优先消费阶段 3 的结构化步骤并保持 `SolutionScript` 契约不变。
>
> ⚠️ `start-app.bat` 必须保持 CRLF 换行；若被编辑器改成 LF，Windows `cmd.exe` 会把中文行误解析为命令，表现为双击后一闪而退。

### 添加新题目类型

在 `prisma/schema.prisma` 中的 `QuestionType` 枚举添加新类型：

```prisma
enum QuestionType {
  SINGLE_CHOICE
  MULTIPLE_CHOICE
  // 添加新类型...
}
```

### 添加新的 AI 适配器

在 `src/lib/ai/gateway.ts` 中添加新的适配器：

```typescript
// 例如：添加 Claude 支持
if (process.env.ANTHROPIC_API_KEY) {
  this.adapters.set('anthropic', {
    name: 'Claude',
    enabled: true,
    weight: 4,
    model: 'claude-3-5-sonnet',
    client: new OpenAI({
      apiKey: process.env.ANTHROPIC_API_KEY,
      baseURL: 'https://api.anthropic.com',
    }),
  });
}
```

### 数据库操作

```bash
# 生成 Prisma Client
npm run db:generate

# 推送更改到数据库
npm run db:push

# 打开 Prisma Studio
npm run db:studio

# 创建迁移
npm run db:migrate

# 若现有库尚未包含 OPEN_DATASET 枚举，可执行幂等 SQL
npx prisma db execute --file prisma/migrations/add_open_dataset_source.sql --schema prisma/schema.prisma

# 导入开源题库合成样本（验证链路）
npm run db:import:tal -- tests/fixtures/tal-scq5k-smoke.jsonl
npm run db:import -- --dataset CMATH tests/fixtures/cmath-smoke.jsonl

# 数据库读写集成验证（需设置 TAL 中文训练集路径）
TAL_SCQ5K_PATH=<TAL 中文训练集路径> npm run db:verify:import
```

## 🔧 可用 API

项目提供以下 API 端点：

### 认证
- `POST /api/auth/register` - 用户注册
- `POST /api/auth/[...nextauth]` - NextAuth 路由

### 孩子管理
- `GET /api/children` - 获取孩子列表
- `POST /api/children` - 创建孩子账户
- `PUT /api/children/[id]` - 更新孩子信息
- `DELETE /api/children/[id]` - 删除孩子账户

### 题目管理
- `GET /api/questions` - 获取题目列表（支持 source/authStatus/verifiedBy/editionId/keyPointId 筛选）
- `POST /api/questions` - 创建题目
- `PATCH /api/questions/[id]` - 审核发布或驳回题目
- `POST /api/dataset/import` - 导入开源题包（复用许可门禁）
- `GET /api/questions/subjects` - 获取学科列表
- `POST /api/student/questions/[id]/analysis` - 为无解析错题按需生成解析

### 教材考点与 RAG
- `GET/POST /api/catalog/textbook-editions` - 维护当前用户教材版本
- `GET/POST /api/catalog/key-points` - 维护当前用户校内考点
- `POST /api/catalog/bind` - 绑定题目到教材/考点，绑定变化会清理旧向量
- `POST /api/rag/index` - 提交异步向量索引任务，返回 `taskId`（同一用户同时只允许一个活动任务）
- `GET /api/rag/index?taskId=...` - 查询索引任务状态、进度与失败原因
- `POST /api/rag/search` - 校内题库混合召回（向量 + 关键词），检索结果作为解题辅助上下文

启用前执行 `ollama pull nomic-embed-text`，并在 `.env` 中配置 `RAG_ENABLED`、`RAG_EMBEDDING_MODEL`、`RAG_BASE_URL`（Ollama 原生地址，不带 `/v1`）、`RAG_TIMEOUT_MS`、`RAG_TOP_K`。模型不可用时自动降级为关键词召回，不阻断解析生成。校内考点的 `keywords` 会参与召回，关键词变更会触发向量缓存重建。

RAG 检索、索引、解析生成与学生解析接口均输出结构化日志（请求 ID、来源、模型、耗时、命中数、降级原因），不记录题干正文、答案、向量或用户 ID。索引提交后立即返回任务 ID，目录页轮询状态并显示进度；任务支持失败退避重试与超时回收，常驻 Node 进程内自动驱动，部署到无常驻进程平台时需外部调度器定期触发 worker。检索效果回归使用 `npm run rag:eval`，默认离线可复现；传入 `-- --ollama` 会先探测 Ollama 服务，可用时用真实 embedding，否则自动回退离线模式。评测输出 hit@5、MRR@5 与降级率，并写入 `tests/logs/rag-eval_*.json`。

### AI 功能
- `POST /api/ai/chat` - AI 对话（网关容错状态机）
- `POST /api/solution/generate` - 生成结构化分镜（结构化解析优先，失败回退规则构建器）

## 🎯 开发计划

- [x] MVP - 用户系统 + 题目录入
- [x] V1.0 - AI 能力 + 语音评测
- [x] S1 - 编译修复 + 安全加固（child_session 签名、CORS 收敛）
- [x] S2 - 分镜驱动动态讲解（SVG + KaTeX + 语音旁白）
- [x] S3 - 路由组与 AppShell（学生端页面已迁移）
- [x] S4 - 测试金字塔 + CI 门禁（192 Vitest + 22 E2E）
- [x] 阶段 0+1 - 开源题库契约、许可矩阵与 TAL/CMATH 导入
- [x] 阶段 2 - 本地模型接入（feature flag 默认关闭）
- [x] 阶段 3 - AI 解析生成与校验
- [x] 阶段 4 - 家长导入/审核与学生端闭环
- [x] 教材版本/校内考点目录与 RAG 检索增强（含混合召回与降级）
- [ ] V2.0 - 智能组卷 + 激励系统

## 📄 License

MIT License - 详见 [LICENSE](LICENSE) 文件

## 🙏 致谢

- [Next.js](https://nextjs.org/) - React 框架
- [Tailwind CSS](https://tailwindcss.com/) - CSS 框架
- [shadcn/ui](https://ui.shadcn.com/) - UI 组件库
- [Prisma](https://prisma.io/) - 数据库 ORM
- [NextAuth.js](https://next-auth.js.org/) - 认证方案

---

**Made with ❤️ for families**
