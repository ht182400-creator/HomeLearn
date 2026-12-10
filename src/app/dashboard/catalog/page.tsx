"use client";

/**
 * 教材版本 / 校内考点 / RAG 管理页
 *
 * 提供教材版本与考点维护、题目绑定、向量索引与检索验证。
 */

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";

/** 学科 */
interface SubjectItem { id: string; name: string; code: string }
/** 教材版本 */
interface EditionItem { id: string; name: string; code: string; grade?: string | null; subject?: { name: string } }
/** 校内考点 */
interface KeyPointItem { id: string; name: string; code: string; level: number; edition?: { name: string } | null }
/** 题目精简信息 */
interface QuestionItem { id: string; content: unknown }
/** RAG 命中 */
interface RagHit { questionId: string; score: number; text: string; editionNames: string[]; keyPointNames: string[] }
/** RAG 结果 */
interface RagResult { usedEmbedding: boolean; hits: RagHit[]; context: string }
/** 异步索引任务 */
interface IndexTask {
  taskId: string;
  status: string;
  limit: number;
  attempts: number;
  maxAttempts: number;
  scanned: number;
  indexed: number;
  skipped: number;
  failed: number;
  lastError: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** 题目列表分页大小 */
const QUESTION_PAGE_SIZE = 100;
/** 索引任务轮询间隔毫秒 */
const INDEX_TASK_POLL_MS = 1000;
/** 索引任务最多轮询次数，避免页面无限等待 */
const INDEX_TASK_MAX_POLLS = 120;
/** 索引任务状态文案 */
const INDEX_STATUS_LABEL: Record<string, string> = {
  QUEUED: "排队中",
  RUNNING: "运行中",
  SUCCEEDED: "已完成",
  FAILED: "失败",
};

/**
 * 教材考点管理页
 */
export default function CatalogPage() {
  const { showToast } = useToast();
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [editions, setEditions] = useState<EditionItem[]>([]);
  const [keyPoints, setKeyPoints] = useState<KeyPointItem[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [ragResult, setRagResult] = useState<RagResult | null>(null);
  const [indexTask, setIndexTask] = useState<IndexTask | null>(null);
  const [loading, setLoading] = useState(false);

  const [editionForm, setEditionForm] = useState({ name: "", code: "", subjectId: "", grade: "" });
  const [keyPointForm, setKeyPointForm] = useState({ name: "", code: "", subjectId: "", editionId: "", keywords: "" });
  const [bindForm, setBindForm] = useState({ questionId: "", editionId: "", keyPointId: "" });
  const [ragQuery, setRagQuery] = useState("");

  /**
   * 读取字典与题库列表
   */
  const loadData = useCallback(async () => {
    try {
      const [subjectRes, editionRes, keyPointRes, questionRes] = await Promise.all([
        fetch("/api/subjects"),
        fetch("/api/catalog/textbook-editions"),
        fetch("/api/catalog/key-points"),
        fetch(`/api/questions?pageSize=${QUESTION_PAGE_SIZE}`),
      ]);
      if (subjectRes.ok) setSubjects((await subjectRes.json()).subjects ?? []);
      if (editionRes.ok) setEditions((await editionRes.json()).editions ?? []);
      if (keyPointRes.ok) setKeyPoints((await keyPointRes.json()).keyPoints ?? []);
      if (questionRes.ok) setQuestions((await questionRes.json()).questions ?? []);
    } catch (error) {
      showToast("加载教材考点数据失败", "error");
      console.error("[Catalog] 加载数据失败:", error);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  /**
   * 提交 JSON 请求并解析响应
   */
  async function postJson(url: string, body: unknown): Promise<{ ok: boolean; data: any }> {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, data };
  }

  /**
   * 轮询索引任务直到完成、失败或达到上限
   */
  const pollIndexTask = useCallback(async (taskId: string) => {
    for (let poll = 0; poll < INDEX_TASK_MAX_POLLS; poll += 1) {
      const response = await fetch(`/api/rag/index?taskId=${encodeURIComponent(taskId)}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        showToast(data.error ?? "查询索引任务失败", "error");
        return;
      }
      const task = await response.json() as IndexTask;
      setIndexTask(task);
      if (task.status === "SUCCEEDED") {
        showToast(`索引完成：新增 ${task.indexed} 条`, "success");
        return;
      }
      if (task.status === "FAILED") {
        showToast(`索引失败：${task.lastError ?? "未知错误"}`, "error");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, INDEX_TASK_POLL_MS));
    }
    showToast("索引任务仍在运行，请稍后刷新状态", "error");
  }, [showToast]);

  /**
   * 新增教材版本
   */
  async function createEdition() {
    try {
      setLoading(true);
      const result = await postJson("/api/catalog/textbook-editions", {
        ...editionForm,
        grade: editionForm.grade || undefined,
      });
      if (!result.ok) {
        showToast(result.data.error ?? "新增教材版本失败", "error");
        return;
      }
      setEditionForm({ name: "", code: "", subjectId: "", grade: "" });
      showToast("教材版本已新增", "success");
      await loadData();
    } finally {
      setLoading(false);
    }
  }

  /**
   * 新增校内考点
   */
  async function createKeyPoint() {
    try {
      setLoading(true);
      const result = await postJson("/api/catalog/key-points", {
        ...keyPointForm,
        editionId: keyPointForm.editionId || undefined,
        keywords: keyPointForm.keywords.split(/[,，]/).map((item) => item.trim()).filter(Boolean),
      });
      if (!result.ok) {
        showToast(result.data.error ?? "新增考点失败", "error");
        return;
      }
      setKeyPointForm({ name: "", code: "", subjectId: "", editionId: "", keywords: "" });
      showToast("校内考点已新增", "success");
      await loadData();
    } finally {
      setLoading(false);
    }
  }

  /**
   * 绑定题目到教材与考点
   */
  async function bindQuestion() {
    try {
      setLoading(true);
      const result = await postJson("/api/catalog/bind", {
        questionId: bindForm.questionId,
        editionIds: bindForm.editionId ? [bindForm.editionId] : [],
        keyPointIds: bindForm.keyPointId ? [bindForm.keyPointId] : [],
      });
      if (!result.ok) {
        showToast(result.data.error ?? "绑定失败", "error");
        return;
      }
      showToast("绑定已更新，旧向量已失效", "success");
    } finally {
      setLoading(false);
    }
  }

  /**
   * 建立或更新向量索引
   */
  async function buildIndex() {
    try {
      setLoading(true);
      const result = await postJson("/api/rag/index", {});
      if (!result.ok) {
        showToast(result.data.error ?? "索引任务提交失败", "error");
        return;
      }
      const task = result.data as IndexTask;
      setIndexTask(task);
      showToast("索引任务已提交", "success");
      await pollIndexTask(task.taskId);
    } finally {
      setLoading(false);
    }
  }

  /**
   * 执行 RAG 检索
   */
  async function searchRag() {
    try {
      setLoading(true);
      const result = await postJson("/api/rag/search", {
        query: ragQuery,
        editionId: bindForm.editionId || undefined,
        keyPointId: bindForm.keyPointId || undefined,
      });
      if (!result.ok) {
        showToast(result.data.error ?? "检索失败", "error");
        return;
      }
      setRagResult(result.data);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell variant="parent" title="教材考点与 RAG">
      <div className="max-w-6xl space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>新增教材版本</CardTitle>
              <CardDescription>绑定教材口径后，检索会优先匹配该版本题目</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div><Label htmlFor="edition-name">教材名称</Label><Input id="edition-name" value={editionForm.name} onChange={(e) => setEditionForm({ ...editionForm, name: e.target.value })} /></div>
              <div><Label htmlFor="edition-code">教材编码</Label><Input id="edition-code" value={editionForm.code} onChange={(e) => setEditionForm({ ...editionForm, code: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="edition-subject">学科</Label><select id="edition-subject" className="w-full rounded-md border p-2" value={editionForm.subjectId} onChange={(e) => setEditionForm({ ...editionForm, subjectId: e.target.value })}><option value="">请选择</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
                <div><Label htmlFor="edition-grade">年级</Label><Input id="edition-grade" placeholder="如 PRIMARY_1" value={editionForm.grade} onChange={(e) => setEditionForm({ ...editionForm, grade: e.target.value })} /></div>
              </div>
              <Button disabled={loading} onClick={createEdition}>保存教材版本</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>新增校内考点</CardTitle>
              <CardDescription>考点可关联教材版本，支持按关键词召回</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div><Label htmlFor="kp-name">考点名称</Label><Input id="kp-name" value={keyPointForm.name} onChange={(e) => setKeyPointForm({ ...keyPointForm, name: e.target.value })} /></div>
              <div><Label htmlFor="kp-code">考点编码</Label><Input id="kp-code" value={keyPointForm.code} onChange={(e) => setKeyPointForm({ ...keyPointForm, code: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="kp-subject">学科</Label><select id="kp-subject" className="w-full rounded-md border p-2" value={keyPointForm.subjectId} onChange={(e) => setKeyPointForm({ ...keyPointForm, subjectId: e.target.value })}><option value="">请选择</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
                <div><Label htmlFor="kp-edition">教材版本</Label><select id="kp-edition" className="w-full rounded-md border p-2" value={keyPointForm.editionId} onChange={(e) => setKeyPointForm({ ...keyPointForm, editionId: e.target.value })}><option value="">通用考点</option>{editions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
              </div>
              <div><Label htmlFor="kp-keywords">关键词（逗号分隔）</Label><Input id="kp-keywords" value={keyPointForm.keywords} onChange={(e) => setKeyPointForm({ ...keyPointForm, keywords: e.target.value })} /></div>
              <Button disabled={loading} onClick={createKeyPoint}>保存考点</Button>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>题目绑定</CardTitle>
            <CardDescription>绑定变化会清除该题旧向量，需重新建立索引</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="md:col-span-2"><Label htmlFor="bind-question">题目</Label><select id="bind-question" className="w-full rounded-md border p-2" value={bindForm.questionId} onChange={(e) => setBindForm({ ...bindForm, questionId: e.target.value })}><option value="">请选择题目</option>{questions.map((q) => <option key={q.id} value={q.id}>{q.id} {String(typeof q.content === "string" ? q.content : q.content && typeof q.content === "object" ? (q.content as any).text ?? "" : "").slice(0, 30)}</option>)}</select></div>
            <div><Label htmlFor="bind-edition">教材版本</Label><select id="bind-edition" className="w-full rounded-md border p-2" value={bindForm.editionId} onChange={(e) => setBindForm({ ...bindForm, editionId: e.target.value })}><option value="">不绑定</option>{editions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
            <div><Label htmlFor="bind-keypoint">校内考点</Label><select id="bind-keypoint" className="w-full rounded-md border p-2" value={bindForm.keyPointId} onChange={(e) => setBindForm({ ...bindForm, keyPointId: e.target.value })}><option value="">不绑定</option>{keyPoints.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
            <div><Button disabled={loading || !bindForm.questionId} onClick={bindQuestion}>更新绑定</Button></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>RAG 检索验证</CardTitle>
            <CardDescription>先用 Ollama nomic-embed-text 建立索引，再检索校内题库</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <Input placeholder="输入题目或知识点进行检索" value={ragQuery} onChange={(e) => setRagQuery(e.target.value)} />
              <Button disabled={loading || !ragQuery.trim()} onClick={searchRag}>检索</Button>
              <Button variant="outline" disabled={loading} onClick={buildIndex}>建立索引</Button>
            </div>
            {indexTask && (
              <div className="space-y-1 text-sm text-slate-600">
                <p>任务状态：{INDEX_STATUS_LABEL[indexTask.status] ?? indexTask.status}（第 {indexTask.attempts}/{indexTask.maxAttempts} 次）</p>
                <p>扫描 {indexTask.scanned} / 新索引 {indexTask.indexed} / 跳过 {indexTask.skipped} / 失败 {indexTask.failed}</p>
                {indexTask.lastError && <p className="text-red-600">最近错误：{indexTask.lastError}</p>}
              </div>
            )}
            {ragResult && (
              <div className="rounded-lg border bg-slate-50 p-3 text-sm">
                <p className="mb-2">向量召回：{ragResult.usedEmbedding ? "已启用" : "未启用（降级关键词）"}；命中 {ragResult.hits.length} 条</p>
                {ragResult.hits.map((hit) => (
                  <div key={hit.questionId} className="mb-2 border-b pb-2 last:border-0">
                    <p className="font-medium">{[...hit.editionNames, ...hit.keyPointNames].join(" / ") || "相关题目"}（{hit.score.toFixed(3)}）</p>
                    <p className="text-slate-600 line-clamp-3">{hit.text}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>已维护数据</CardTitle>
            <CardDescription>教材版本 {editions.length} 条，校内考点 {keyPoints.length} 条</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1 text-sm">
              {editions.map((item) => <div key={item.id} className="rounded border p-2">{item.name}（{item.code}）</div>)}
            </div>
            <div className="space-y-1 text-sm">
              {keyPoints.map((item) => <div key={item.id} className="rounded border p-2">{item.name}（{item.code}）{item.edition ? ` · ${item.edition.name}` : ""}</div>)}
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
