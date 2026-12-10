"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FileText, Loader2 } from "lucide-react";

// 题包文件最大字节数（5MB）
const MAX_DATASET_FILE_BYTES = 5 * 1024 * 1024;
// 默认最多导入题数
const DEFAULT_DATASET_LIMIT = 200;
// 可选题包及其许可说明
const DATASET_OPTIONS = [
  { value: "TAL_SCQ5K_CN", label: "TAL-SCQ5K-CN（MIT，可导入）" },
  { value: "CMATH", label: "CMATH（CC BY 4.0，可导入）" },
  { value: "APE210K", label: "Ape210K（仅内部评测，正式导入会被拒绝）" },
];

/** 题包导入结果 */
interface DatasetImportResult {
  scanned: number;
  normalized: number;
  duplicates: number;
  existing: number;
  limited: number;
  imported: number;
  batches: number;
  errors: { index: number; message: string }[];
}

/**
 * 开源题包导入卡片
 *
 * 复用 /api/dataset/import，与 PDF 导入并列；导入题默认进入待审核队列。
 */
export default function DatasetImportCard() {
  const { showToast } = useToast();
  const [datasetId, setDatasetId] = useState(DATASET_OPTIONS[0].value);
  const [subjectId, setSubjectId] = useState("");
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [limit, setLimit] = useState(DEFAULT_DATASET_LIMIT);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DatasetImportResult | null>(null);

  /** 加载科目列表，卸载后忽略异步返回 */
  useEffect(() => {
    let mounted = true;
    fetch("/api/questions/subjects")
      .then((res) => res.json())
      .then((data) => {
        if (mounted) setSubjects(data.subjects || data || []);
      })
      .catch(() => {
        if (mounted) setSubjects([]);
      });
    return () => {
      mounted = false;
    };
  }, []);

  /**
   * 读取用户选择的题包文件
   */
  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_DATASET_FILE_BYTES) {
      showToast("题包文件不能超过5MB", "error");
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setFileContent(text);
      setResult(null);
    } catch (error) {
      console.error("读取题包失败:", error);
      showToast("读取题包失败，请重试", "error");
    }
  };

  /**
   * 提交题包导入
   */
  const handleDatasetImport = async () => {
    if (!subjectId) {
      showToast("请选择科目", "error");
      return;
    }
    if (!fileName || !fileContent) {
      showToast("请先选择题包文件", "error");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/dataset/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetId, subjectId, fileName, content: fileContent, limit }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "题包导入失败");
      }
      setResult(data.result as DatasetImportResult);
      showToast(`题包导入完成，新增 ${data.result.imported} 题`, "success");
    } catch (error: any) {
      showToast(error.message || "题包导入失败", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="w-5 h-5" />
          开源题包导入
        </CardTitle>
        <CardDescription>
          支持 TAL-SCQ5K-CN / CMATH；导入题进入待审核队列，Ape210K 会被许可门禁拒绝
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label>数据集</Label>
            <Select value={datasetId} onValueChange={setDatasetId}>
              <SelectTrigger>
                <SelectValue placeholder="选择数据集" />
              </SelectTrigger>
              <SelectContent>
                {DATASET_OPTIONS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>科目</Label>
            <Select value={subjectId} onValueChange={setSubjectId}>
              <SelectTrigger>
                <SelectValue placeholder="选择科目" />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((item) => (
                  <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>最多导入</Label>
            <Select value={String(limit)} onValueChange={(value) => setLimit(Number(value))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="50">50 题</SelectItem>
                <SelectItem value="200">200 题</SelectItem>
                <SelectItem value="500">500 题</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="dataset-file">题包文件（JSON / JSONL）</Label>
          <input
            id="dataset-file"
            type="file"
            accept=".json,.jsonl,application/json"
            className="block w-full text-sm"
            onChange={handleFileChange}
          />
          {fileName && <p className="text-sm text-gray-500">已选择：{fileName}</p>}
        </div>

        <div className="flex justify-end">
          <Button onClick={handleDatasetImport} disabled={loading || !fileName || !subjectId}>
            {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            导入题包
          </Button>
        </div>

        {result && (
          <div className="rounded-lg border bg-muted/30 p-4 text-sm space-y-1">
            <p>扫描 {result.scanned} 题，归一化 {result.normalized} 题，新增 {result.imported} 题。</p>
            <p>重复 {result.duplicates} 题，已存在 {result.existing} 题，超限 {result.limited} 题。</p>
            {result.errors.length > 0 && (
              <p className="text-orange-600">解析错误 {result.errors.length} 条：{result.errors[0].message}</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
