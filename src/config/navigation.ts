/**
 * 导航配置 - 单一数据源
 *
 * 家长端/学生端共用同一份声明式配置。
 * 新增页面只需在此添加一项，侧边栏与移动端导航自动同步。
 */

import {
  LayoutDashboard,
  Users,
  FileQuestion,
  ClipboardList,
  BrainCircuit,
  CalendarClock,
  BarChart3,
  BookOpenCheck,
  Network,
  Sparkles,
  GraduationCap,
  ClipboardCheck,
  Trophy,
  Target,
  Lightbulb,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** 导航项 */
export interface NavItem {
  /** 唯一标识 */
  id: string;
  /** 显示名称 */
  label: string;
  /** 路由路径 */
  href: string;
  /** 图标 */
  icon: LucideIcon;
  /** 所属角色 */
  role: 'parent' | 'child';
  /** 分组 */
  group: string;
}

/** 家长端导航 */
export const PARENT_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: '概览', href: '/dashboard', icon: LayoutDashboard, role: 'parent', group: '总览' },
  { id: 'children', label: '孩子管理', href: '/dashboard/children', icon: Users, role: 'parent', group: '总览' },
  { id: 'questions', label: '题库管理', href: '/dashboard/questions', icon: FileQuestion, role: 'parent', group: '教学' },
  { id: 'catalog', label: '教材考点', href: '/dashboard/catalog', icon: BookOpenCheck, role: 'parent', group: '教学' },
  { id: 'tasks', label: '练习任务', href: '/dashboard/tasks', icon: ClipboardList, role: 'parent', group: '教学' },
  { id: 'review', label: '复习计划', href: '/dashboard/review', icon: CalendarClock, role: 'parent', group: '教学' },
  { id: 'wrong', label: '错题本', href: '/dashboard/wrong-questions', icon: BrainCircuit, role: 'parent', group: '教学' },
  { id: 'chat', label: 'AI 辅导', href: '/dashboard/chat', icon: Sparkles, role: 'parent', group: '智能工具' },
  { id: 'ocr', label: '拍题识别', href: '/dashboard/ocr', icon: BrainCircuit, role: 'parent', group: '智能工具' },
  { id: 'speech', label: '语音评测', href: '/dashboard/speech', icon: BookOpenCheck, role: 'parent', group: '智能工具' },
  { id: 'exam', label: '智能组卷', href: '/dashboard/exam', icon: ClipboardCheck, role: 'parent', group: '智能工具' },
  { id: 'geometry', label: '几何画板', href: '/dashboard/geometry', icon: Target, role: 'parent', group: '智能工具' },
  { id: 'graph', label: '知识图谱', href: '/dashboard/knowledge-graph', icon: Network, role: 'parent', group: '智能工具' },
  { id: 'demo-animation', label: '动态讲解', href: '/dashboard/demo-animation', icon: Lightbulb, role: 'parent', group: '智能工具' },
  { id: 'goals', label: '学习目标', href: '/dashboard/goals', icon: Trophy, role: 'parent', group: '分析' },
  { id: 'reports', label: '学习报告', href: '/dashboard/reports', icon: BarChart3, role: 'parent', group: '分析' },
];

/** 学生端导航 */
export const CHILD_NAV_ITEMS: NavItem[] = [
  { id: 'home', label: '学习中心', href: '/student', icon: GraduationCap, role: 'child', group: '学习' },
  { id: 'tasks', label: '我的任务', href: '/student/tasks', icon: ClipboardList, role: 'child', group: '学习' },
  { id: 'review', label: '错题复习', href: '/student/review', icon: BrainCircuit, role: 'child', group: '学习' },
  { id: 'wrong', label: '易错题', href: '/student/wrong', icon: BookOpenCheck, role: 'child', group: '学习' },
  { id: 'mastered', label: '已掌握', href: '/student/mastered', icon: Trophy, role: 'child', group: '学习' },
  { id: 'report', label: '我的报告', href: '/student/report', icon: BarChart3, role: 'child', group: '分析' },
];

/**
 * 按角色获取导航项并按分组归类
 */
export function getNavGroups(role: 'parent' | 'child') {
  const items = role === 'parent' ? PARENT_NAV_ITEMS : CHILD_NAV_ITEMS;
  const groups = new Map<string, NavItem[]>();
  for (const item of items) {
    const list = groups.get(item.group) ?? [];
    list.push(item);
    groups.set(item.group, list);
  }
  return Array.from(groups.entries()).map(([name, items]) => ({ name, items }));
}
