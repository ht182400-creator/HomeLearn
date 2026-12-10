'use client';

/**
 * 错题复习页面
 * @description 学生复习单道错题，支持作答和查看解析
 */
import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle,
  XCircle,
  Loader2,
  BookOpen,
  Lightbulb,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { AnimatedSolution } from '@/components/learning/animated-solution';
import { buildScriptFromAnalysis } from '@/lib/solution/builder';
import type { SolutionScript } from '@/lib/solution/types';
import type { AnalysisStatus } from '@/lib/solution/analysis-status';
import { useMemo } from 'react';
import { AppShell } from '@/components/layout/app-shell';

interface Question {
  id: string;
  type: string;
  content: any;
  answer: any;
  analysis: any;
  options?: any[];
  subject: { id: string; name: string; color: string };
  analysisStatus?: AnalysisStatus;
}

interface WrongQuestion {
  id: string;
  masteryLevel: number;
  attempts: number;
  wrongAnswer: any;
  question: Question;
}

function ReviewContent() {
  const { showToast } = useToast();
  const searchParams = useSearchParams();
  const questionId = searchParams.get('q');

  const [wrongQuestion, setWrongQuestion] = useState<WrongQuestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [userAnswer, setUserAnswer] = useState('');
  const [showResult, setShowResult] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [showTextAnalysis, setShowTextAnalysis] = useState(false);

  // 规则分镜作为即时展示与 AI 失败时的兜底
  const fallbackScript = useMemo(
    () => buildScriptFromAnalysis(wrongQuestion?.question?.id ?? '', wrongQuestion?.question?.analysis),
    [wrongQuestion?.question?.id, wrongQuestion?.question?.analysis]
  );
  // AI 生成的结构化分镜，按需加载
  const [aiScript, setAiScript] = useState<SolutionScript | null>(null);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [generatingAnalysis, setGeneratingAnalysis] = useState(false);
  const solutionScript = aiScript ?? fallbackScript;

  /**
   * 生成 AI 分镜：通过 API 调用网关，失败时自动使用规则分镜
   */
  const handleGenerateAiScript = async () => {
    if (!wrongQuestion || generatingScript) return;
    setGeneratingScript(true);
    try {
      const response = await fetch('/api/solution/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: wrongQuestion.question.id,
          analysis: wrongQuestion.question.analysis,
        }),
      });
      if (!response.ok) throw new Error('生成失败');
      const data = await response.json();
      if (data.script) {
        setAiScript(data.script);
        showToast('AI 分镜已生成', 'success');
      }
    } catch {
      showToast('AI 生成暂不可用，已使用基础分镜', 'warning');
    } finally {
      setGeneratingScript(false);
    }
  };

  /**
   * 为无解析题目生成 AI 解析；已有解析时由 API 拒绝覆盖
   */
  const handleGenerateAnalysis = async () => {
    if (!wrongQuestion || generatingAnalysis) return;
    setGeneratingAnalysis(true);
    try {
      const response = await fetch(`/api/student/questions/${wrongQuestion.id}/analysis`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) {
        showToast(data.error || '解析生成失败', response.status === 409 ? 'info' : 'error');
        return;
      }
      setWrongQuestion((prev) => prev ? {
        ...prev,
        question: {
          ...prev.question,
          analysis: data.analysis,
          analysisStatus: data.analysisStatus,
        },
      } : prev);
      setAiScript(null);
      showToast(
        data.needsReview ? 'AI 解析已生成，待老师确认' : 'AI 解析已生成',
        'success'
      );
    } catch (error) {
      console.error('生成解析失败:', error);
      showToast('解析生成失败，请稍后重试', 'error');
    } finally {
      setGeneratingAnalysis(false);
    }
  };

  // 加载错题数据
  useEffect(() => {
    if (questionId) {
      fetchWrongQuestion(questionId);
    } else {
      fetchNextReview();
    }
  }, [questionId]);

  const fetchWrongQuestion = async (id: string) => {
    try {
      setLoading(true);
      const res = await fetch(`/api/student/questions/${id}`);
      const data = await res.json();

      if (res.ok) {
        setWrongQuestion(data);
      } else {
        showToast(data.error || '获取题目失败', 'error');
      }
    } catch (error) {
      console.error('获取错题失败:', error);
      showToast('获取题目失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchNextReview = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/student/questions?type=wrong&limit=1');
      const data = await res.json();

      if (res.ok && data.questions && data.questions.length > 0) {
        setWrongQuestion(data.questions[0]);
      } else {
        showToast('暂时没有需要复习的题目', 'info');
      }
    } catch (error) {
      console.error('获取复习题目失败:', error);
      showToast('获取题目失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  // 获取题目内容
  const getContentHtml = (content: any) => {
    if (!content) return '<p>题目内容加载中...</p>';
    if (typeof content === 'string') {
      return content;
    }
    if (content?.blocks) {
      return content.blocks
        .map((b: any) => `<p>${b.content || ''}</p>`)
        .join('');
    }
    return '<p>题目内容</p>';
  };

  // 获取选项
  const getOptions = (question: Question) => {
    if (question.options && question.options.length > 0) {
      return question.options;
    }
    // 从 content 中解析选项
    if (question.content?.options) {
      return question.content.options;
    }
    return [];
  };

  // 提交答案
  const handleSubmit = async () => {
    if (!userAnswer.trim()) {
      showToast('请先选择或填写答案', 'warning');
      return;
    }

    if (!wrongQuestion) return;

    try {
      setSubmitting(true);

      const correctAnswer = wrongQuestion.question.answer;
      // 提取纯文本用于比较（处理HTML格式答案）
      const extractText = (html: string): string => {
        if (!html) return '';
        const div = document.createElement('div');
        div.innerHTML = html;
        return div.textContent || div.innerText || html;
      };
      const correctText = extractText(String(correctAnswer)).trim().toUpperCase();
      const userText = String(userAnswer).trim().toUpperCase();
      const answerCorrect = userText === correctText;

      setIsCorrect(answerCorrect);
      setShowResult(true);

      // 更新掌握程度
      const res = await fetch(`/api/student/questions/${wrongQuestion.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isCorrect: answerCorrect,
          answer: userAnswer,
        }),
      });

      if (!res.ok) {
        console.error('更新复习记录失败');
      }
    } catch (error) {
      console.error('提交答案失败:', error);
      showToast('提交失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // 下一题
  const handleNext = () => {
    setUserAnswer('');
    setShowResult(false);
    setIsCorrect(false);
    fetchNextReview();
  };

  if (loading) {
    return (
      <AppShell variant="child" title="错题复习">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppShell>
    );
  }

  if (!wrongQuestion) {
    return (
      <AppShell variant="child" title="错题复习">
        <div className="py-12 text-center">
          <CheckCircle className="h-16 w-16 mx-auto mb-4 text-green-500" />
          <h1 className="text-2xl font-bold mb-2">太棒了！</h1>
          <p className="text-muted-foreground mb-6">暂时没有需要复习的错题</p>
          <Link href="/student">
            <Button>
              <BookOpen className="h-4 w-4 mr-2" />
              返回首页
            </Button>
          </Link>
        </div>
      </AppShell>
    );
  }

  const question = wrongQuestion.question;
  const options = getOptions(question);

  return (
    <AppShell variant="child" title="错题复习">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">错题复习</h1>
        <p className="mt-1 text-sm text-slate-500">
          掌握程度: {wrongQuestion.masteryLevel}/5 | 错误次数: {wrongQuestion.attempts}
        </p>
      </div>

      <div className="mx-auto max-w-3xl py-2">
        {/* 学科标签 */}
        <div className="flex items-center gap-2 mb-6">
          <span
            className="text-xs px-3 py-1 rounded-full font-medium"
            style={{ backgroundColor: question.subject.color + '20', color: question.subject.color }}
          >
            {question.subject.name}
          </span>
          <span className="text-xs text-muted-foreground">
            {question.type === 'SINGLE_CHOICE' ? '单选题' :
             question.type === 'MULTIPLE_CHOICE' ? '多选题' :
             question.type === 'FILL_BLANK' ? '填空题' : '其他'}
          </span>
          {question.analysisStatus?.hasAnalysis && (
            <span className={`text-xs px-2 py-1 rounded ${
              question.analysisStatus.verifiedBy === 'teacher'
                ? 'bg-green-50 text-green-700'
                : question.analysisStatus.verifiedBy === 'auto'
                  ? 'bg-blue-50 text-blue-700'
                  : 'bg-amber-50 text-amber-700'
            }`}>
              {question.analysisStatus.label}
            </span>
          )}
        </div>

        {/* 题目内容 */}
        <Card className="mb-6">
          <CardContent className="pt-6">
            <div
              className="prose max-w-none"
              dangerouslySetInnerHTML={{ __html: getContentHtml(question.content) }}
            />
          </CardContent>
        </Card>

        {/* 选项区域 */}
        {!showResult && options.length > 0 && (
          <div className="space-y-3 mb-6">
            {options.map((opt: any, index: number) => (
              <button
                key={index}
                onClick={() => setUserAnswer(opt.value || opt.label || String.fromCharCode(65 + index))}
                className={`w-full text-left p-4 rounded-xl border-2 transition-all ${
                  userAnswer === (opt.value || opt.label || String.fromCharCode(65 + index))
                    ? 'border-primary bg-primary/5'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-sm font-medium">
                    {String.fromCharCode(65 + index)}
                  </span>
                  <span>{opt.content || opt.text || opt}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* 填空题输入 */}
        {!showResult && options.length === 0 && (
          <div className="mb-6">
            <input
              type="text"
              value={userAnswer}
              onChange={(e) => setUserAnswer(e.target.value)}
              placeholder="请输入你的答案..."
              className="w-full p-4 rounded-xl border-2 border-gray-200 focus:border-primary focus:outline-none"
            />
          </div>
        )}

        {/* 结果展示 */}
        {showResult && (
          <Card className={`mb-6 ${isCorrect ? 'border-green-500' : 'border-red-500'}`}>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3 mb-4">
                {isCorrect ? (
                  <>
                    <CheckCircle className="h-8 w-8 text-green-500" />
                    <div>
                      <h3 className="text-lg font-bold text-green-700">回答正确！</h3>
                      <p className="text-sm text-green-600">继续保持，你已经掌握了这道题目</p>
                    </div>
                  </>
                ) : (
                  <>
                    <XCircle className="h-8 w-8 text-red-500" />
                    <div>
                      <h3 className="text-lg font-bold text-red-700">回答错误</h3>
                      <p className="text-sm text-red-600">再仔细看看解析，理解解题思路</p>
                    </div>
                  </>
                )}
              </div>

              {/* 答案对比 */}
              <div className="space-y-4">
                <div className="p-4 bg-red-50 rounded-lg">
                  <p className="text-sm font-medium text-red-700 mb-1">你的答案</p>
                  <div 
                    className="text-lg prose max-w-none"
                    dangerouslySetInnerHTML={{
                      __html: userAnswer ? String(userAnswer) : '<p>未作答</p>'
                    }}
                  />
                </div>
                <div className="p-4 bg-green-50 rounded-lg">
                  <p className="text-sm font-medium text-green-700 mb-1">正确答案</p>
                  <div 
                    className="prose max-w-none"
                    dangerouslySetInnerHTML={{
                      __html: typeof question.answer === 'string' 
                        ? question.answer 
                        : `<p>${JSON.stringify(question.answer)}</p>`
                    }}
                  />
                </div>
              </div>

              {/* 动态解题演示 + 文字解析 */}
              {question.analysis && (
                <div className="mt-5 space-y-3">
                  {solutionScript && solutionScript.scenes.length > 0 ? (
                    <AnimatedSolution script={solutionScript} accentColor="#4F46E5" />
                  ) : null}

                  {!aiScript && (
                    <button
                      type="button"
                      onClick={handleGenerateAiScript}
                      disabled={generatingScript}
                      className="w-full rounded-lg border border-indigo-200 bg-indigo-50/60 px-4 py-2.5 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition-colors"
                    >
                      {generatingScript ? 'AI 正在编排分镜...' : '✨ 用 AI 重新编排讲解（更生动）'}
                    </button>
                  )}
                  {aiScript && (
                    <p className="text-xs text-slate-500 text-right">✓ 已使用 AI 结构化分镜</p>
                  )}

                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowTextAnalysis((v) => !v)}
                      className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                      aria-expanded={showTextAnalysis}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium text-slate-700">
                        <Lightbulb className="h-4 w-4 text-blue-500" />
                        查看完整文字解析
                      </span>
                      <span className="text-xs text-slate-400">{showTextAnalysis ? '收起' : '展开'}</span>
                    </button>
                    {showTextAnalysis && (
                      <div
                        className="px-4 pb-4 text-sm leading-7 text-slate-700 prose max-w-none"
                        dangerouslySetInnerHTML={{
                          __html: typeof question.analysis === 'string'
                            ? question.analysis
                            : question.analysis?.text || '<p>暂无解析</p>'
                        }}
                      />
                    )}
                  </div>
                </div>
              )}

          {!question.analysis && (
            <div className="mt-5 rounded-lg border border-dashed border-amber-200 bg-amber-50/60 p-4 text-center">
              <p className="text-sm text-amber-700 mb-3">这道题还没有解析，可生成 AI 解析（生成后会标注待老师确认）</p>
              <Button
                variant="outline"
                onClick={handleGenerateAnalysis}
                disabled={generatingAnalysis}
              >
                {generatingAnalysis && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                生成 AI 解析
              </Button>
            </div>
          )}
            </CardContent>
          </Card>
        )}

        {/* 操作按钮 */}
        <div className="flex gap-4">
          {!showResult ? (
            <Button
              onClick={handleSubmit}
              disabled={submitting || !userAnswer}
              className="flex-1"
              size="lg"
            >
              {submitting ? (
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
              ) : (
                <CheckCircle className="h-5 w-5 mr-2" />
              )}
              提交答案
            </Button>
          ) : (
            <>
              <Button
                onClick={handleNext}
                variant="outline"
                className="flex-1"
                size="lg"
              >
                <RotateCcw className="h-5 w-5 mr-2" />
                下一题
              </Button>
              <Link href="/student/wrong" className="flex-1">
                <Button variant="outline" className="w-full" size="lg">
                  <BookOpen className="h-5 w-5 mr-2" />
                  查看全部错题
                </Button>
              </Link>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function ReviewPage() {
  return (
    <Suspense fallback={
      <AppShell variant="child" title="错题复习">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppShell>
    }>
      <ReviewContent />
    </Suspense>
  );
}
