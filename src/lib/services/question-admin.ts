/**
 * 题库管理权限与审核变更服务
 *
 * 统一管理单题与批量操作的角色判断、审核状态更新数据构造，
 * 避免列表页、详情页和批量接口出现权限口径不一致。
 */
import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '@/lib/db';

/** 审核通过的版本变更原因 */
export const REVIEW_APPROVED_REASON = 'TEACHER_REVIEW_APPROVED';
/** 审核驳回的版本变更原因 */
export const REVIEW_REJECTED_REASON = 'TEACHER_REVIEW_REJECTED';
/** 教师审核可信度标识 */
export const VERIFIED_BY_TEACHER = 'teacher';
/** 未审核可信度标识 */
export const VERIFIED_BY_NONE = 'none';
/** 元数据中可信度键名 */
export const VERIFIED_BY_META_KEY = 'verified_by';
/** 默认角色：无 ADMIN 角色信息时一律按家长处理 */
const DEFAULT_ROLE: UserRole = 'PARENT';

/** 可构造审核变更的题目最小结构 */
export interface ReviewableQuestion {
  id: string;
  userId: string;
  version: number;
  content: Prisma.JsonValue;
  answer: Prisma.JsonValue;
  analysis?: Prisma.JsonValue | null;
  metadata?: Prisma.JsonValue | null;
  authStatus?: string | null;
}

/** 题目审核更新数据 */
export interface ReviewUpdate {
  questionData: Prisma.QuestionUpdateInput;
  versionData: Prisma.QuestionVersionUncheckedCreateInput;
}

/**
 * 将 Prisma Json 字段安全转为普通对象
 *
 * @param value Json 字段原始值
 * @returns 可安全合并的普通对象
 */
function toMetadataObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { ...(value as Record<string, unknown>) };
}

/**
 * 判断角色是否可查看全库
 *
 * @param role 用户角色
 * @returns 仅管理员可查看全库
 */
export function canViewAllQuestions(role: UserRole): boolean {
  return role === 'ADMIN';
}

/**
 * 判断当前用户是否可管理指定题目
 *
 * @param questionUserId 题目所属用户 ID
 * @param currentUserId 当前登录用户 ID
 * @param role 当前用户角色
 * @returns 创建者本人或管理员可管理
 */
export function canManageQuestion(
  questionUserId: string,
  currentUserId: string,
  role: UserRole
): boolean {
  return questionUserId === currentUserId || canViewAllQuestions(role);
}

/**
 * 从数据库读取当前用户角色
 *
 * @param userId 当前登录用户 ID
 * @returns 用户角色，读取失败或用户不存在时回退为家长
 */
export async function getUserRole(userId: string): Promise<UserRole> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return user?.role ?? DEFAULT_ROLE;
  } catch (error) {
    console.error('读取用户角色失败，按家长权限处理:', error);
    return DEFAULT_ROLE;
  }
}

/**
 * 构造审核发布/驳回所需的题目与版本更新数据
 *
 * @param question 待审核题目
 * @param action 审核动作
 * @param rejectReason 驳回原因
 * @param currentUserId 执行审核的用户 ID
 * @returns 题目更新数据与版本留痕数据
 */
export function buildReviewUpdate(
  question: ReviewableQuestion,
  action: 'APPROVE' | 'REJECT',
  rejectReason: string | undefined,
  currentUserId: string
): ReviewUpdate {
  const approved = action === 'APPROVE';
  const version = question.version + 1;
  const metadata = toMetadataObject(question.metadata);
  metadata[VERIFIED_BY_META_KEY] = approved ? VERIFIED_BY_TEACHER : VERIFIED_BY_NONE;

  if (approved) {
    delete metadata.rejectReason;
  } else if (rejectReason) {
    metadata.rejectReason = rejectReason;
  }

  return {
    questionData: {
      authStatus: approved ? 'APPROVED' : 'REJECTED',
      status: approved ? 'PUBLISHED' : 'DRAFT',
      isPublic: approved,
      rejectReason: approved ? null : rejectReason ?? null,
      version,
      metadata: metadata as Prisma.InputJsonValue,
      updatedAt: new Date(),
    },
    versionData: {
      questionId: question.id,
      version,
      content: question.content as Prisma.InputJsonValue,
      answer: question.answer as Prisma.InputJsonValue,
      ...(question.analysis !== null && question.analysis !== undefined
        ? { analysis: question.analysis as Prisma.InputJsonValue }
        : {}),
      changeReason: approved ? REVIEW_APPROVED_REASON : REVIEW_REJECTED_REASON,
      createdBy: currentUserId,
      extra: {
        reviewAction: action,
        previousAuthStatus: question.authStatus ?? null,
      } as Prisma.InputJsonValue,
    },
  };
}
