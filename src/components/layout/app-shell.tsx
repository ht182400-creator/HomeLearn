'use client';

/**
 * 应用外壳组件（AppShell）
 *
 * 提供统一的侧边导航、移动端底部导航与内容区。
 * 导航项来自 src/config/navigation.ts，新增页面无需修改组件。
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X, GraduationCap, BookOpen } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { getNavGroups } from '@/config/navigation';
import type { NavItem } from '@/config/navigation';
import { SignOutButton } from '@/app/dashboard/components/SignOutButton';

interface AppShellProps {
  /** 用户角色 */
  variant: 'parent' | 'child';
  /** 页面标题 */
  title?: string;
  /** 用户名（可选，用于头像首字母） */
  userName?: string;
  /** 内容区 */
  children: React.ReactNode;
}

/**
 * 判断导航项是否处于激活状态
 */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}

/**
 * 应用外壳主组件
 */
export function AppShell({ variant, title, userName, children }: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const groups = getNavGroups(variant);
  const isParent = variant === 'parent';

  /**
   * 渲染单个导航链接
   */
  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = isActive(pathname, item.href);
    return (
      <Link
        key={item.id}
        href={item.href}
        onClick={() => setMobileOpen(false)}
        className={cn(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
          active
            ? 'bg-indigo-50 text-indigo-700 font-semibold'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        )}
      >
        <Icon className={cn('h-4 w-4 shrink-0', active && 'text-indigo-600')} />
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <div className="min-h-screen soft-gradient-bg">
      {/* 桌面端侧边栏 */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 z-40 w-60 flex-col border-r border-slate-200 bg-white/90 backdrop-blur-sm">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-100">
          <div className="h-9 w-9 rounded-xl brand-gradient flex items-center justify-center logo-3d">
            {isParent ? (
              <GraduationCap className="h-5 w-5 text-white" />
            ) : (
              <BookOpen className="h-5 w-5 text-white" />
            )}
          </div>
          <div>
            <p className="text-base font-bold gradient-text leading-tight">甜家学</p>
            <p className="text-xs text-slate-500">{isParent ? '家长控制台' : '学习中心'}</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((group) => (
            <div key={group.name}>
              <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group.name}
              </p>
              <div className="space-y-0.5">{group.items.map(renderNavItem)}</div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-100">
          {isParent && <SignOutButton />}
        </div>
      </aside>

      {/* 移动端顶部栏 */}
      <header className="md:hidden sticky top-0 z-40 flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            aria-label={mobileOpen ? '关闭菜单' : '打开菜单'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <span className="font-bold gradient-text">甜家学</span>
        </div>
        <span className="text-sm text-slate-600">{title ?? (isParent ? '控制台' : '学习中心')}</span>
      </header>

      {/* 移动端抽屉 */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-30 bg-slate-900/20" onClick={() => setMobileOpen(false)}>
          <nav
            className="w-64 h-full bg-white shadow-xl pt-16 px-3 overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {groups.map((group) => (
              <div key={group.name}>
                <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.name}
                </p>
                <div className="space-y-0.5">{group.items.map(renderNavItem)}</div>
              </div>
            ))}
          </nav>
        </div>
      )}

      {/* 内容区 */}
      <main className={cn('min-h-screen', isParent ? 'md:pl-60' : 'md:pl-60')}>
        <div className="container mx-auto px-4 py-8">{children}</div>
      </main>
    </div>
  );
}
