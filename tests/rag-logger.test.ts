/**
 * RAG 结构化日志测试
 * 案例库：tests/cases/rag-logger.json（ID 与测试代码一一对应）
 */
import { describe, expect, it, vi } from 'vitest';
import rawCases from './cases/rag-logger.json';
import { getRagConfig } from '@/lib/rag/config';
import { formatRagLog, writeRagLog, type RagLogSink } from '@/lib/rag/logger';
import { retrieveRagContext } from '@/lib/rag/service';
import type { EmbeddingProvider } from '@/lib/rag/embedding';
import type { RagQuestionRepository } from '@/lib/rag/types';

interface TestCase {
  id: string;
  description: string;
  input: Record<string, any>;
  expected: Record<string, any>;
}

const cases = rawCases as TestCase[];

/**
 * 展开 JSON 案例中的重复值指令，避免在案例库写超长字面量
 */
function materialize(value: any): any {
  if (Array.isArray(value)) return value.map(materialize);
  if (!value || typeof value !== 'object') return value;
  const directive = value as Record<string, any>;
  if (directive.repeatString) {
    return directive.repeatString.char.repeat(directive.repeatString.count);
  }
  return Object.fromEntries(
    Object.entries(directive).map(([key, item]) => [key, materialize(item)])
  );
}

/**
 * 按案例构造固定本地时间
 */
function makeDate(value: Record<string, number> | undefined): Date {
  if (!value) return new Date(2026, 11, 9, 11, 30, 45, 123);
  return new Date(
    value.year,
    value.month - 1,
    value.day,
    value.hour,
    value.minute,
    value.second,
    value.millisecond
  );
}

describe('RAG 结构化日志', () => {
  for (const testCase of cases) {
    it(`${testCase.id} ${testCase.description}`, async () => {
      if (testCase.id === 'LOG-004') {
        const sink: RagLogSink = {
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn(),
        };
        const config = {
          ...getRagConfig({}),
          enabled: true,
          embeddingModel: 'unit-embed',
        };
        const provider: EmbeddingProvider = {
          name: 'unit-ollama',
          model: 'unit-embed',
          embed: vi.fn(async () => [[1, 0]]),
        };
        const repository = {
          findCandidates: vi.fn(async () => [{
            questionId: 'q-1',
            content: '分数加法',
            answer: '5/6',
          }]),
          findIndexable: vi.fn(async () => []),
          upsertEmbedding: vi.fn(async () => undefined),
        } as unknown as RagQuestionRepository;

        await retrieveRagContext('parent-1', { query: testCase.input.query }, {
          config,
          provider,
          repository,
          logSink: sink,
          requestId: testCase.input.requestId,
          source: testCase.input.source,
        });

        const lines = [
          ...(sink.info as ReturnType<typeof vi.fn>).mock.calls,
          ...(sink.warn as ReturnType<typeof vi.fn>).mock.calls,
        ].map((call) => String(call[0]));
        for (const event of testCase.expected.events) {
          expect(lines.some((line) => line.includes(event))).toBe(true);
        }
        expect(lines.some((line) => line.includes(`requestId=${testCase.input.requestId}`))).toBe(true);
        expect(lines.some((line) => line.includes(testCase.expected.forbidden))).toBe(false);
        return;
      }

      const now = makeDate(testCase.input.now);
      if (testCase.id === 'LOG-003') {
        const sink: RagLogSink = {
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn(),
        };
        writeRagLog(testCase.input.level, testCase.input.event, {}, sink, now);
        expect(sink.warn).toHaveBeenCalledTimes(1);
        expect(String((sink.warn as ReturnType<typeof vi.fn>).mock.calls[0][0])).toContain(testCase.expected.event);
        return;
      }

      const line = formatRagLog(testCase.input.level, testCase.input.event, materialize(testCase.input.fields ?? {}), now);
      if (testCase.expected.line) {
        expect(line).toBe(testCase.expected.line);
      } else {
        expect(line).not.toContain('\n');
        expect(line.length).toBeLessThanOrEqual(testCase.expected.maxLineLength);
      }
    });
  }
});
