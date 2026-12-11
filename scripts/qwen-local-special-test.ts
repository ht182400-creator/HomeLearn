/**
 * qwen2.5 本地模型专项测试（QWEN-001 ~ QWEN-006）
 *
 * 依据：Doc/19_专项测试方案与工具_2026-12-10.md 第 5.4 节。
 * 说明：用户已安装并启动 Ollama 与模型；本脚本不启动服务、不执行 ollama pull。
 * 数据驱动：tests/cases/qwen-local-special.json，案例 ID 与脚本一一对应。
 *
 * 运行：npx tsx scripts/qwen-local-special-test.ts
 * 日志：tests/logs/special-qwen-local-YYYYMMDD_HHMMSS.log（分层、毫秒时间戳、FAIL 标红）
 */
import fs from 'node:fs';
import path from 'node:path';
import { aiGateway } from '../src/lib/ai/gateway';
import { getLocalLlmConfig } from '../src/lib/ai/local-config';
import { getRagConfig, toOllamaBaseURL } from '../src/lib/rag/config';

interface QwenCase {
  id: string;
  module: string;
  language: string;
  level: string;
  tech: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const OLLAMA_TAGS = 'http://127.0.0.1:11434/api/tags';
const OLLAMA_EMBED = 'http://127.0.0.1:11434/api/embed';
const TARGET_MODEL = 'qwen2.5:7b';
const REQUEST_TIMEOUT_MS = 60_000;
const LOG_DIR = path.resolve('tests/logs');
const STAMP = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
const LOG_FILE = path.join(LOG_DIR, `special-qwen-local-${STAMP}.log`);

const cases: QwenCase[] = JSON.parse(
  fs.readFileSync(path.resolve('tests/cases/qwen-local-special.json'), 'utf-8')
);

const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const RESET = '\x1b[0m';

/** 记录分层日志到文件并输出到控制台（毫秒时间戳） */
function log(level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR', testId: string, message: string): void {
  const now = new Date();
  const ts = `${now.toISOString().slice(11, 23)}`;
  const line = `[${ts}] ${level.padEnd(5)} ${testId.padEnd(10)} ${message}`;
  const fileLine = line.replace(/\x1b\[[0-9;]*m/g, '');
  fs.appendFileSync(LOG_FILE, fileLine + '\n');
  process.stdout.write(line + '\n');
}

/** 单条案例执行器：捕获异常并统一记录 PASS/FAIL */
async function runCase(
  testCase: QwenCase,
  fn: (c: QwenCase) => Promise<{ pass: boolean; detail: string; actual: Record<string, any> }>
): Promise<void> {
  log('DEBUG', testCase.id, `开始 | ${testCase.description}`);
  log('DEBUG', testCase.id, `技术=${testCase.tech} 级别=${testCase.level}`);
  try {
    const result = await fn(testCase);
    const mark = result.pass ? `${GREEN}PASS${RESET}` : `${RED}FAIL${RESET}`;
    log('INFO', testCase.id, `${mark} ${result.detail}`);
    log('INFO', testCase.id, `实际=${JSON.stringify(result.actual)}`);
    if (!result.pass) log('ERROR', testCase.id, `预期=${JSON.stringify(testCase.expected)}`);
  } catch (error: any) {
    log('ERROR', testCase.id, `${RED}FAIL${RESET} 异常: ${error?.message || error}`);
    if (error?.stack) fs.appendFileSync(LOG_FILE, `${error.stack}\n`);
  }
}

/** 带超时的 fetch，避免挂死 */
async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** QWEN-001：Ollama 服务与模型可用性 */
async function qwen001(c: QwenCase) {
  const res = await fetchWithTimeout(c.input.url);
  const body: any = await res.json();
  const names: string[] = (body.models || []).map((m: any) => m.name);
  const installed = names.includes(c.input.model);
  log('DEBUG', c.id, `已安装模型=${JSON.stringify(names)}`);
  return {
    pass: res.ok && installed,
    detail: `服务=${res.status} 目标模型=${installed ? '已安装' : '缺失'}`,
    actual: { httpStatus: res.status, serviceReachable: res.ok, modelInstalled: installed },
  };
}

/**
 * 构造仅含本地适配器的网关实例，排除加权随机选择对专项测试的干扰。
 */
async function buildLocalOnlyGateway(env: Record<string, string>) {
  const OpenAI = (await import('openai')).default;
  const { AIGateway } = await import('../src/lib/ai/gateway');
  const cfg = getLocalLlmConfig(env);
  return new AIGateway({
    adapters: [{
      key: 'local',
      adapter: {
        name: cfg.name,
        enabled: true,
        weight: 10,
        model: cfg.model,
        client: new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, timeout: cfg.timeoutMs }),
      },
    }],
  });
}

/** QWEN-002：本地适配器命中与内容返回（仅本地适配器，排除随机） */
async function qwen002(c: QwenCase) {
  const cfg = getLocalLlmConfig(c.input.env);
  log('DEBUG', c.id, `本地配置 enabled=${cfg.enabled} baseURL=${cfg.baseURL} model=${cfg.model}`);
  const gateway = await buildLocalOnlyGateway(c.input.env);
  const result = await gateway.chat(c.input.messages);
  const pass = result.adapter === c.expected.adapter && result.content.length > 0;
  return {
    pass,
    detail: `provider=${result.adapter} 内容长度=${result.content.length}`,
    actual: { adapter: result.adapter, contentPreview: result.content.slice(0, 80) },
  };
}

/** QWEN-003：本地服务不可达的故障注入（不改用户服务，用不可达端口） */
async function qwen003(c: QwenCase) {
  const saved = { ...process.env };
  Object.assign(process.env, c.input.env);
  try {
    const { AIGateway } = await import('../src/lib/ai/gateway');
    const gateway = new AIGateway();
    const started = Date.now();
    let clearError = false;
    let errorText = '';
    try {
      const result = await gateway.chat(c.input.messages);
      // 若云端可用会回退成功，也视为符合策略；记录实际 provider
      clearError = result.content.length > 0;
      errorText = `回退成功 provider=${result.adapter}`;
    } catch (error: any) {
      clearError = Boolean(error?.message) && error.message.length > 0;
      errorText = `明确错误=${error?.message || error}`;
    }
    const elapsed = Date.now() - started;
    return {
      pass: elapsed < REQUEST_TIMEOUT_MS && clearError,
      detail: `耗时=${elapsed}ms ${errorText}`,
      actual: { elapsedMs: elapsed, noHang: elapsed < REQUEST_TIMEOUT_MS, clearErrorOrFallback: clearError },
    };
  } finally {
    process.env = saved;
  }
}

/** QWEN-004：RAG 地址归一化 + 真实 embedding 请求 */
async function qwen004(c: QwenCase) {
  const saved = { ...process.env };
  Object.assign(process.env, c.input.env);
  try {
    const cfg = getRagConfig();
    log('DEBUG', c.id, `RAG baseURL=${cfg.baseURL} model=${cfg.embeddingModel}`);
    const res = await fetchWithTimeout(OLLAMA_EMBED, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: cfg.embeddingModel, input: c.input.text }),
    });
    const body: any = await res.json();
    const dim = Array.isArray(body.embeddings?.[0]) ? body.embeddings[0].length : 0;
    return {
      pass: cfg.baseURL === c.expected.baseURL && res.ok && dim === c.expected.embeddingDim,
      detail: `baseURL=${cfg.baseURL} HTTP=${res.status} embedding维度=${dim}`,
      actual: { baseURL: cfg.baseURL, httpStatus: res.status, embeddingDim: dim, requestOk: res.ok },
    };
  } finally {
    process.env = saved;
  }
}

/** QWEN-005：baseURL 配置边界与 RAG 归一化一致性 */
async function qwen005(c: QwenCase) {
  const cfgMissing = getLocalLlmConfig({ LOCAL_LLM_BASE_URL: c.input.missingV1 });
  const cfgExtra = getLocalLlmConfig({ LOCAL_LLM_BASE_URL: c.input.extraV1 });
  const ragMissing = toOllamaBaseURL(c.input.missingV1, 'http://127.0.0.1:11434');
  const ragExtra = toOllamaBaseURL(c.input.extraV1, 'http://127.0.0.1:11434');
  const pass =
    cfgMissing.baseURL === c.expected.missingV1Raw &&
    cfgExtra.baseURL === c.expected.extraV1Raw &&
    ragMissing === c.expected.ragNormalizedBoth &&
    ragExtra === c.expected.ragNormalizedBoth;
  return {
    pass,
    detail: `LLM原始=${cfgMissing.baseURL}/${cfgExtra.baseURL} RAG归一=${ragMissing}/${ragExtra}`,
    actual: {
      missingV1Raw: cfgMissing.baseURL,
      extraV1Raw: cfgExtra.baseURL,
      ragNormalizedBoth: ragMissing === ragExtra ? ragMissing : `${ragMissing}/${ragExtra}`,
    },
  };
}

/** QWEN-006：真实问答质量（数学 + 语文，仅本地适配器） */
async function qwen006(c: QwenCase) {
  const gateway = await buildLocalOnlyGateway(c.input.env);
  const answers: Array<{ subject: string; content: string; adapter: string; hit: boolean }> = [];
  for (const q of c.input.questions) {
    const result = await gateway.chat([{ role: 'user', content: q.content }]);
    const keyword = q.subject === '数学' ? c.expected.mathContains : c.expected.chinesePoemContains;
    answers.push({
      subject: q.subject,
      content: result.content,
      adapter: result.adapter,
      hit: result.content.includes(keyword),
    });
    log('DEBUG', c.id, `${q.subject} 回答=${result.content.slice(0, 120)}`);
  }
  const sensitive = /sha256:|id_rsa|password\s*[:=]|sk-[a-z0-9]{20,}/i;
  const noSensitive = answers.every((a) => !sensitive.test(a.content));
  const allNonEmpty = answers.every((a) => a.content.length > 0);
  const allLocal = answers.every((a) => a.adapter === 'Local OpenAI-compatible');
  const allHit = answers.every((a) => a.hit);
  return {
    pass: noSensitive && allNonEmpty && allLocal && allHit,
    detail: `本地命中=${allLocal} 答案准确=${allHit} 无敏感=${noSensitive}`,
    actual: {
      answers: answers.map((a) => ({ subject: a.subject, adapter: a.adapter, hit: a.hit, preview: a.content.slice(0, 80) })),
      noSensitiveInfo: noSensitive,
      contentNonEmpty: allNonEmpty,
    },
  };
}

/** 主流程：按案例 ID 分派执行，统计结果 */
async function main(): Promise<void> {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.writeFileSync(LOG_FILE, '');
  log('INFO', 'QWEN-SUITE', `专项测试开始，案例数=${cases.length}`);
  log('INFO', 'QWEN-SUITE', `Ollama=${OLLAMA_TAGS} 目标模型=${TARGET_MODEL}`);

  const handlers: Record<string, (c: QwenCase) => Promise<any>> = {
    'QWEN-001': qwen001,
    'QWEN-002': qwen002,
    'QWEN-003': qwen003,
    'QWEN-004': qwen004,
    'QWEN-005': qwen005,
    'QWEN-006': qwen006,
  };

  let passed = 0;
  let failed = 0;
  const actualResults: Record<string, any> = {};

  for (const testCase of cases) {
    const handler = handlers[testCase.id];
    if (!handler) {
      log('ERROR', testCase.id, `${RED}FAIL${RESET} 未找到执行器`);
      failed += 1;
      continue;
    }
    const before = fs.readFileSync(LOG_FILE, 'utf-8').length;
    await runCase(testCase, handler);
    const after = fs.readFileSync(LOG_FILE, 'utf-8');
    const segment = after.slice(before);
    if (segment.includes('PASS')) passed += 1;
    else failed += 1;
    // 提取实际结果供汇总
    const match = segment.match(/实际=(\{.*\})/);
    if (match) {
      try {
        actualResults[testCase.id] = JSON.parse(match[1]);
      } catch {
        actualResults[testCase.id] = match[1];
      }
    }
  }

  log('INFO', 'QWEN-SUITE', `汇总 PASS=${passed} FAIL=${failed} TOTAL=${cases.length}`);
  log('INFO', 'QWEN-SUITE', `日志=${path.relative(process.cwd(), LOG_FILE)}`);
  process.stdout.write(`\nSUMMARY pass=${passed} fail=${failed} total=${cases.length}\n`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  log('ERROR', 'QWEN-SUITE', `致命异常: ${error?.message || error}`);
  if (error?.stack) fs.appendFileSync(LOG_FILE, `${error.stack}\n`);
  process.exitCode = 1;
});
