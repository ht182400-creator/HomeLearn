/**
 * API 集成测试
 * 案例库：tests/cases/api-integration.json（ID 一一对应）
 * 通过 mock 会话与业务层，验证 Route Handler 的鉴权与状态分支
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// mock 会话层
const mockGetChildSession = vi.fn();
vi.mock('@/lib/child-session', () => ({
  getChildSession: () => mockGetChildSession(),
}));

// mock 业务层
const mockBuildScript = vi.fn();
vi.mock('@/lib/solution/ai-builder', () => ({
  buildScriptWithAI: (...args: unknown[]) => mockBuildScript(...args),
}));

// mock RAG 服务，避免无步骤分支访问真实题库与 Ollama
const mockRetrieveRag = vi.fn();
vi.mock('@/lib/rag/service', () => ({
  retrieveRagContext: (...args: unknown[]) => mockRetrieveRag(...args),
}));

import { POST } from '@/app/api/solution/generate/route';

interface TestCase {
  id: string;
  description: string;
  input: {
    authenticated: boolean;
    body: Record<string, unknown>;
    builderReturnsNull?: boolean;
    builderThrows?: boolean;
    ragContext?: string;
  };
  expected: { status: number; error?: string; hasScript?: boolean; noStackLeak?: boolean };
}

const cases: TestCase[] = [
  { id: 'API-001', description: '未登录调用应返回 401', input: { authenticated: false, body: { questionId: 'q1', analysis: '解析' } }, expected: { status: 401, error: '请先登录' } },
  { id: 'API-002', description: '缺少 questionId 应返回 400', input: { authenticated: true, body: { analysis: '解析' } }, expected: { status: 400, error: '缺少题目或解析内容' } },
  { id: 'API-003', description: '缺少 analysis 应返回 400', input: { authenticated: true, body: { questionId: 'q1' } }, expected: { status: 400 } },
  { id: 'API-004', description: '合法请求返回 200 与脚本', input: { authenticated: true, body: { questionId: 'q1', analysis: '第一步：计算' } }, expected: { status: 200, hasScript: true } },
  { id: 'API-005', description: '构建器返回空时返回 422', input: { authenticated: true, body: { questionId: 'q1', analysis: '解析' }, builderReturnsNull: true }, expected: { status: 422 } },
  { id: 'API-006', description: '构建器抛异常时返回 500 且不泄漏堆栈', input: { authenticated: true, body: { questionId: 'q1', analysis: '解析' }, builderThrows: true }, expected: { status: 500, noStackLeak: true } },
];

/**
 * 构造带 JSON body 的 NextRequest
 */
function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:10001/api/solution/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('分镜生成 API 集成测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockRetrieveRag.mockResolvedValue({ usedEmbedding: false, hits: [], context: '' });
  });

  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      mockGetChildSession.mockResolvedValue(
        testCase.input.authenticated
          ? { child: { id: 'child-1' }, parent: { id: 'parent-1' } }
          : null
      );
      mockRetrieveRag.mockResolvedValue({
        usedEmbedding: false,
        hits: [],
        context: testCase.input.ragContext ?? '',
      });

      if (testCase.input.builderThrows) {
        mockBuildScript.mockRejectedValue(new Error('secret internal error'));
      } else if (testCase.input.builderReturnsNull) {
        mockBuildScript.mockResolvedValue(null);
      } else {
        mockBuildScript.mockResolvedValue({
          questionId: 'q1', title: '演示', source: 'rule',
          scenes: [{ id: 's1', title: '步骤', narration: '旁白', visual: { kind: 'text', content: '内容' } }],
        });
      }

      const response = await POST(makeRequest(testCase.input.body));
      expect(response.status).toBe(testCase.expected.status);

      const data = await response.json();
      if (testCase.expected.error) {
        expect(data.error).toBe(testCase.expected.error);
      }
      if (testCase.expected.hasScript) {
        expect(data.script).toBeDefined();
      }
      if (testCase.expected.noStackLeak) {
        expect(JSON.stringify(data)).not.toContain('secret internal error');
      }
    });
  }

  it('API-007 合法请求应将 childId 传给业务层（数据隔离）', async () => {
    mockGetChildSession.mockResolvedValue({
      child: { id: 'child-unique' },
      parent: { id: 'parent-1' },
    });
    mockBuildScript.mockResolvedValue({ scenes: [] });

    await POST(makeRequest({ questionId: 'q1', analysis: '解析' }));

    expect(mockBuildScript).toHaveBeenCalledWith('q1', '解析', 'child-unique');
  });

  it('API-008 RAG 上下文应作为第五参数透传给分镜构建器', async () => {
    const ragContext = '【校内题库参考】分数加减法口径';
    mockGetChildSession.mockResolvedValue({ child: { id: 'child-1' }, parent: { id: 'parent-1' } });
    mockRetrieveRag.mockResolvedValue({ usedEmbedding: true, hits: [], context: ragContext });
    mockBuildScript.mockResolvedValue({ scenes: [] });

    await POST(makeRequest({ questionId: 'q1', analysis: '解析' }));

    expect(mockBuildScript).toHaveBeenCalledWith(
      'q1',
      '解析',
      'child-1',
      undefined,
      ragContext
    );
  });
});
