import { z } from "zod";

/** 教材版本编码最大长度 */
const CODE_MAX_LENGTH = 64;
/** 名称最大长度 */
const NAME_MAX_LENGTH = 120;
/** 描述最大长度 */
const DESCRIPTION_MAX_LENGTH = 500;
/** RAG 查询最大长度 */
const QUERY_MAX_LENGTH = 1000;
/** 单次绑定教材版本上限 */
const MAX_EDITION_BINDINGS = 20;
/** 单次绑定考点上限 */
const MAX_KEY_POINT_BINDINGS = 50;

/** RAG 检索请求验证 */
export const RagSearchSchema = z.object({
  query: z.string().trim().min(1, "查询内容不能为空").max(QUERY_MAX_LENGTH, "查询内容过长"),
  subjectId: z.string().optional(),
  grade: z.string().optional(),
  editionId: z.string().optional(),
  keyPointId: z.string().optional(),
  topK: z.coerce.number().int().min(1).max(20).optional(),
  minScore: z.coerce.number().min(0).max(1).optional(),
});

/** RAG 索引请求验证 */
export const RagIndexSchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

/** 年级枚举（与 Prisma Grade 对齐） */
export const GradeEnum = z.enum([
  "PRIMARY_1", "PRIMARY_2", "PRIMARY_3", "PRIMARY_4", "PRIMARY_5", "PRIMARY_6",
  "MIDDLE_1", "MIDDLE_2", "MIDDLE_3",
  "HIGH_1", "HIGH_2", "HIGH_3",
]);

/** 教材版本创建验证 */
export const CreateTextbookEditionSchema = z.object({
  name: z.string().trim().min(1, "教材名称不能为空").max(NAME_MAX_LENGTH),
  code: z.string().trim().min(1, "教材编码不能为空").max(CODE_MAX_LENGTH),
  subjectId: z.string().min(1, "请选择学科"),
  publisher: z.string().trim().max(NAME_MAX_LENGTH).optional(),
  edition: z.string().trim().max(NAME_MAX_LENGTH).optional(),
  grade: GradeEnum.optional(),
  description: z.string().trim().max(DESCRIPTION_MAX_LENGTH).optional(),
});

/** 校内考点创建验证 */
export const CreateSchoolKeyPointSchema = z.object({
  name: z.string().trim().min(1, "考点名称不能为空").max(NAME_MAX_LENGTH),
  code: z.string().trim().min(1, "考点编码不能为空").max(CODE_MAX_LENGTH),
  subjectId: z.string().min(1, "请选择学科"),
  editionId: z.string().optional(),
  parentId: z.string().optional(),
  level: z.coerce.number().int().min(1).max(10).default(1),
  description: z.string().trim().max(DESCRIPTION_MAX_LENGTH).optional(),
  keywords: z.array(z.string().trim().max(NAME_MAX_LENGTH)).max(30).default([]),
});

/** 题目教材/考点绑定验证 */
export const BindCatalogSchema = z.object({
  questionId: z.string().min(1, "题目ID不能为空"),
  editionIds: z.array(z.string()).max(MAX_EDITION_BINDINGS).default([]),
  keyPointIds: z.array(z.string()).max(MAX_KEY_POINT_BINDINGS).default([]),
});

export type RagSearchInput = z.infer<typeof RagSearchSchema>;
export type RagIndexInput = z.infer<typeof RagIndexSchema>;
export type CreateTextbookEditionInput = z.infer<typeof CreateTextbookEditionSchema>;
export type CreateSchoolKeyPointInput = z.infer<typeof CreateSchoolKeyPointSchema>;
export type BindCatalogInput = z.infer<typeof BindCatalogSchema>;
