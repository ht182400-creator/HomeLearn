import { AppShell } from "@/components/layout/app-shell";

/**
 * 家长端统一布局
 *
 * 所有 /dashboard 下的页面共用同一套侧边导航，避免各页面自行包裹 AppShell 造成双层侧栏。
 */
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppShell variant="parent" title="控制台">
      {children}
    </AppShell>
  );
}
