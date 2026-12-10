/**
 * 家长端加载状态
 * @description 路由切换时显示骨架屏，避免白屏
 */
import { LoadingSkeleton } from '@/components/layout/states';

export default function Loading() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="h-7 w-48 bg-slate-200 rounded animate-pulse mb-6" />
      <LoadingSkeleton rows={6} />
    </div>
  );
}
