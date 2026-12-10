import { z } from "zod";

// 单次批量操作题数上限，避免一次事务过大
const BATCH_MAX_QUESTIONS = 100;
// 单次批量操作最少题数
const BATCH_MIN_QUESTIONS = 1;

// 题目类型枚举
export const QuestionTypeEnum = z.enum([
  "SINGLE_CHOICE",    // 单选题
  "MULTIPLE_CHOICE",  // 多选题
  "TRUE_FALSE",       // 判断题
  "FILL_BLANK",       // 填空题
  "SHORT_ANSWER",     // 简答题
  "CALCULATION",      // 计算题
  "PROOF",            // 证明题
  "COMPREHENSIVE",    // 综合题
  "FREE_RESPONSE",    // 解答题（PDF导入使用）
  "OTHER",            // 其他题型（PDF导入使用）
]);

export type QuestionType = z.infer<typeof QuestionTypeEnum>;

// 难度枚举
export const DifficultyEnum = z.enum([
  "EASY",     // 简单
  "MEDIUM",   // 中等
  "HARD",     // 困难
]);

export type Difficulty = z.infer<typeof DifficultyEnum>;

// 题目来源枚举（阶段4筛选）
export const QuestionSourceEnum = z.enum([
  "MANUAL",
  "AI_GENERATE",
  "IMPORT",
  "COPY",
  "OPEN_DATASET",
]);

// 审核状态枚举（阶段4筛选）
export const AuthStatusEnum = z.enum(["PENDING", "APPROVED", "REJECTED"]);

/**
 * 选择题选项结构
 *
 * 存入 Question.extra.options，key 为 A/B/C/D 等展示序号，text 为选项正文。
 * 学生端读取时会映射为既有 { label, content } 结构。
 */
export const QuestionOptionSchema = z.object({
  key: z.string().min(1, "选项序号不能为空"),
  text: z.string().min(1, "选项内容不能为空"),
});

/** 题目扩展字段：当前仅放行选项，其余扩展字段仍由服务端自行管理 */
export const QuestionExtraSchema = z.object({
  options: z.array(QuestionOptionSchema).max(10, "选项数量不能超过10个").optional(),
});

/** 题目扩展字段类型 */
export type QuestionOption = z.infer<typeof QuestionOptionSchema>;

/**
 * 归一化题目选项：优先 extra.options，兼容历史 metadata.options
 * @param value 可能是 extra.options 或 metadata.options 的 JSON 值
 */
export function normalizeQuestionOptions(value: unknown): QuestionOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): QuestionOption[] => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const key = typeof raw.key === "string" ? raw.key : typeof raw.label === "string" ? raw.label : "";
    const text = typeof raw.text === "string" ? raw.text : typeof raw.content === "string" ? raw.content : "";
    return key && text ? [{ key, text }] : [];
  });
}

// 解析可信度枚举（metadata.verified_by / verifiedBy 双键兼容）
export const VerifiedByEnum = z.enum(["none", "auto", "teacher"]);

// 家长审核操作验证
export const ReviewQuestionSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  rejectReason: z.string().max(500, "驳回原因不能超过500字").optional(),
});

// 创建题目验证
export const CreateQuestionSchema = z.object({
  // 题目内容（支持 Markdown，含 Base64 图片）
  content: z
    .string()
    .min(1, "题目内容不能为空")
    .max(500000, "题目内容过长，请压缩或减少图片数量"),

  // 题目类型
  type: QuestionTypeEnum,

  // 科目 ID
  subjectId: z.string().min(1, "请选择科目"),

  // 年级 ID（可选；空字符串视为未选择，避免写入非法枚举）
  gradeId: z.string().min(1, "请选择年级").optional(),

  // 孩子账户 ID（可选）
  childId: z.string().optional(),

  // 难度 (1-5 数字 或 EASY/MEDIUM/HARD 字符串)
  difficulty: z.union([
    z.coerce.number().min(1).max(5),
    DifficultyEnum
  ]).default(3),

  // 答案（格式根据题目类型不同，含 Base64 图片）
  answer: z
    .string()
    .min(1, "答案不能为空")
    .max(500000, "答案过长，请压缩或减少图片数量"),

  // 解析（可选，含 Base64 图片）
  explanation: z
    .string()
    .max(500000, "解析过长，请压缩或减少图片数量")
    .optional(),

  // 知识点标签（可选，逗号分隔）
  tags: z.string().optional(),

  // 扩展字段（选择题选项写入 extra.options）
  extra: QuestionExtraSchema.optional(),
});

// 更新题目验证
export const UpdateQuestionSchema = CreateQuestionSchema.partial().extend({
  id: z.string().min(1, "题目ID不能为空"),
});

// 批量创建题目验证
export const BatchCreateQuestionSchema = z.object({
  questions: z
    .array(CreateQuestionSchema)
    .min(1, "至少需要一道题目")
    .max(100, "单次最多创建100道题目"),
});

// 题目查询验证
export const QueryQuestionsSchema = z.object({
  subjectId: z.string().optional(),
  type: QuestionTypeEnum.optional(),
  difficulty: z.coerce.number().min(1).max(5).optional(),
  grade: z.string().optional(),
  keyword: z.string().optional(),
  source: QuestionSourceEnum.optional(),
  authStatus: AuthStatusEnum.optional(),
  verifiedBy: VerifiedByEnum.optional(),
  editionId: z.string().optional(),
  keyPointId: z.string().optional(),
  // 管理视角：mine=当前用户，all=全库（服务端仍会校验管理员角色）
  scope: z.enum(["mine", "all"]).default("mine"),
  page: z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(100).default(20),
});

// 批量题目 ID 列表
const BatchQuestionIdsSchema = z.object({
  ids: z.array(z.string().min(1))
    .min(BATCH_MIN_QUESTIONS, "至少选择一道题目")
    .max(BATCH_MAX_QUESTIONS, "单次最多操作100道题目"),
});

// 批量删除请求验证
export const BatchDeleteSchema = BatchQuestionIdsSchema.extend({
  action: z.literal("DELETE"),
});

// 删除全部题目请求验证：必须显式确认，scope 决定当前账号或管理员全库
export const DeleteAllQuestionsSchema = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  confirmed: z.literal(true),
});

// 批量审核请求验证
export const BatchReviewSchema = BatchQuestionIdsSchema.extend({
  action: z.enum(["APPROVE", "REJECT"]),
  rejectReason: z.string().max(500, "驳回原因不能超过500字").optional(),
});

/** 批量题目操作联合类型 */
export type BatchQuestionAction = z.infer<typeof BatchReviewSchema>["action"] | "DELETE";

// AI 生成题目验证
export const AIGenerateQuestionSchema = z.object({
  subjectId: z.string().min(1, "请选择科目"),
  type: QuestionTypeEnum.optional(),
  difficulty: DifficultyEnum.optional(),
  count: z.coerce.number().min(1).max(10).default(5),
  topic: z.string().optional(), // 指定知识点
});

// 类型到答案格式映射说明
export const QuestionTypeLabels: Record<QuestionType, string> = {
  SINGLE_CHOICE: "单选题",
  MULTIPLE_CHOICE: "多选题",
  TRUE_FALSE: "判断题",
  FILL_BLANK: "填空题",
  SHORT_ANSWER: "简答题",
  CALCULATION: "计算题",
  PROOF: "证明题",
  COMPREHENSIVE: "综合题",
  FREE_RESPONSE: "解答题",
  OTHER: "其他",
};

// 难度标签
export const DifficultyLabels: Record<Difficulty, string> = {
  EASY: "简单",
  MEDIUM: "中等",
  HARD: "困难",
};

// 答案格式说明
export const AnswerFormatHints: Record<QuestionType, string> = {
  SINGLE_CHOICE: "输入选项字母，如：A",
  MULTIPLE_CHOICE: "输入选项字母，用逗号分隔，如：A,C",
  TRUE_FALSE: "输入：true（正确）或 false（错误）",
  FILL_BLANK: "输入标准答案，支持多个答案用 | 分隔",
  SHORT_ANSWER: "输入参考答案要点",
  CALCULATION: "输入计算过程和最终答案",
  PROOF: "输入证明过程",
  COMPREHENSIVE: "输入完整解答过程",
  FREE_RESPONSE: "输入完整文字解答",
  OTHER: "按题目实际要求输入答案",
};

// 导出类型供其他地方使用
export type CreateQuestionInput = z.infer<typeof CreateQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof UpdateQuestionSchema>;
export type QueryQuestionsInput = z.infer<typeof QueryQuestionsSchema>;
export type AIGenerateQuestionInput = z.infer<typeof AIGenerateQuestionSchema>;
