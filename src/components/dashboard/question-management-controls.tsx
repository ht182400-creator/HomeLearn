"use client";

import { Button } from "@/components/ui/button";
import { Check, ChevronLeft, ChevronRight, Send, Trash2, X } from "lucide-react";
import { QUESTION_TYPE_LABELS } from "@/lib/utils";

/** 每页条数可选项 */
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;
/** 难度筛选项，1-5 星 */
const DIFFICULTY_OPTIONS = [1, 2, 3, 4, 5] as const;
/** 默认每页条数 */
export const DEFAULT_QUESTION_PAGE_SIZE = 20;

/** 题库筛选项 */
export interface QuestionFilterValues {
  search: string;
  selectedSubject: string;
  selectedType: string;
  selectedGrade: string;
  selectedDifficulty: string;
  selectedSource: string;
  selectedAuthStatus: string;
  selectedVerifiedBy: string;
  selectedEdition: string;
  selectedKeyPoint: string;
  scope: "mine" | "all";
}

/** 题库筛选下拉数据 */
export interface QuestionFilterOptions {
  subjects: { id: string; name: string }[];
  grades: { id: string; name: string }[];
  editions: { id: string; name: string }[];
  keyPoints: { id: string; name: string }[];
  canViewAll: boolean;
}

/** 题库筛选区属性 */
interface QuestionFiltersProps {
  values: QuestionFilterValues;
  options: QuestionFilterOptions;
  onChange: (field: keyof QuestionFilterValues, value: string) => void;
}

/**
 * 题库筛选区
 *
 * 覆盖关键词、学科、题型、年级、难度、来源、审核状态、可信度、教材版本、考点与视角。
 */
export function QuestionFilters({ values, options, onChange }: QuestionFiltersProps) {
  const selectClass = "flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm";

  return (
    <div className="flex flex-wrap gap-4">
      <div className="flex-1 min-w-[200px]">
        <div className="relative">
          <input
            aria-label="搜索题目"
            placeholder="搜索题目..."
            value={values.search}
            onChange={(event) => onChange("search", event.target.value)}
            className={`${selectClass} w-full pl-10`}
          />
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">搜</span>
        </div>
      </div>
      {options.canViewAll && (
        <select
          aria-label="管理视角"
          className={selectClass}
          value={values.scope}
          onChange={(event) => onChange("scope", event.target.value)}
        >
          <option value="mine">我的题目</option>
          <option value="all">全库题目</option>
        </select>
      )}
      <select aria-label="学科" className={selectClass} value={values.selectedSubject} onChange={(e) => onChange("selectedSubject", e.target.value)}>
        <option value="">全部学科</option>
        {options.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <select aria-label="题型" className={selectClass} value={values.selectedType} onChange={(e) => onChange("selectedType", e.target.value)}>
        <option value="">全部类型</option>
        {Object.entries(QUESTION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select aria-label="年级" className={selectClass} value={values.selectedGrade} onChange={(e) => onChange("selectedGrade", e.target.value)}>
        <option value="">全部年级</option>
        {options.grades.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <select aria-label="难度" className={selectClass} value={values.selectedDifficulty} onChange={(e) => onChange("selectedDifficulty", e.target.value)}>
        <option value="">全部难度</option>
        {DIFFICULTY_OPTIONS.map((value) => <option key={value} value={String(value)}>{value} 星</option>)}
      </select>
      <select aria-label="来源" className={selectClass} value={values.selectedSource} onChange={(e) => onChange("selectedSource", e.target.value)}>
        <option value="">全部来源</option>
        <option value="MANUAL">手动录入</option>
        <option value="AI_GENERATE">AI 生成</option>
        <option value="IMPORT">批量导入</option>
        <option value="OPEN_DATASET">开源题库</option>
      </select>
      <select aria-label="审核状态" className={selectClass} value={values.selectedAuthStatus} onChange={(e) => onChange("selectedAuthStatus", e.target.value)}>
        <option value="">全部审核状态</option>
        <option value="PENDING">待审核</option>
        <option value="APPROVED">已发布</option>
        <option value="REJECTED">已驳回</option>
      </select>
      <select aria-label="可信度" className={selectClass} value={values.selectedVerifiedBy} onChange={(e) => onChange("selectedVerifiedBy", e.target.value)}>
        <option value="">全部可信度</option>
        <option value="teacher">教师已审核</option>
        <option value="auto">自动校验</option>
        <option value="none">待复核</option>
      </select>
      <select aria-label="教材版本" className={selectClass} value={values.selectedEdition} onChange={(e) => onChange("selectedEdition", e.target.value)}>
        <option value="">全部教材版本</option>
        {options.editions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <select aria-label="校内考点" className={selectClass} value={values.selectedKeyPoint} onChange={(e) => onChange("selectedKeyPoint", e.target.value)}>
        <option value="">全部校内考点</option>
        {options.keyPoints.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
  );
}

/** 批量工具栏属性 */
interface QuestionBatchToolbarProps {
  total: number;
  selectedCount: number;
  allSelected: boolean;
  deleteAllLoading?: boolean;
  onToggleAll: () => void;
  onApprove: () => void;
  onReject: () => void;
  onDelete: () => void;
  onDeleteAll: () => void;
  onPush: () => void;
}

/**
 * 题库批量工具栏
 *
 * 全选与批量操作共用同一批选中题目，操作按钮在没有选中项时禁用。
 */
export function QuestionBatchToolbar({
  total,
  selectedCount,
  allSelected,
  deleteAllLoading = false,
  onToggleAll,
  onApprove,
  onReject,
  onDelete,
  onDeleteAll,
  onPush,
}: QuestionBatchToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 py-2">
      <button onClick={onToggleAll} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <span className={`w-5 h-5 rounded border-2 flex items-center justify-center ${allSelected && total > 0 ? "bg-primary border-primary" : "border-gray-300"}`}>
          {allSelected && total > 0 && <Check className="w-3 h-3 text-white" />}
        </span>
        {allSelected ? "取消全选" : "全选本页"}
      </button>
      <span className="text-sm text-muted-foreground mr-auto">
        共 {total} 题，已选 {selectedCount} 题
      </span>
      <Button variant="outline" size="sm" disabled={selectedCount === 0} onClick={onApprove}>
        <Check className="w-4 h-4 mr-1" />批量发布
      </Button>
      <Button variant="outline" size="sm" disabled={selectedCount === 0} onClick={onReject}>
        <X className="w-4 h-4 mr-1" />批量驳回
      </Button>
      <Button variant="outline" size="sm" disabled={selectedCount === 0} onClick={onPush}>
        <Send className="w-4 h-4 mr-1" />推送练习
      </Button>
      <Button variant="destructive" size="sm" disabled={selectedCount === 0} onClick={onDelete}>
        <Trash2 className="w-4 h-4 mr-1" />批量删除
      </Button>
      <Button
        variant="destructive"
        size="sm"
        title={`删除当前视角下全部 ${total} 道题目，无需逐页选择`}
        disabled={total === 0 || deleteAllLoading}
        onClick={onDeleteAll}
      >
        <Trash2 className="w-4 h-4 mr-1" />
        {deleteAllLoading ? '删除中...' : '删除全部题目'}
      </Button>
    </div>
  );
}

/** 分页控件属性 */
interface QuestionPaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

/**
 * 题库分页控件
 *
 * 页码与每页条数都由父组件持有，切换后触发服务端重新查询。
 */
export function QuestionPagination({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
}: QuestionPaginationProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
      <span className="text-sm text-muted-foreground">
        第 {page} / {totalPages} 页，共 {total} 题
      </span>
      <div className="flex items-center gap-2">
        <select
          aria-label="每页条数"
          className="flex h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={pageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
        >
          {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size} 条/页</option>)}
        </select>
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft className="w-4 h-4" />上一页
        </Button>
        <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          下一页<ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
