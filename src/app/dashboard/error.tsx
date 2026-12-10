'use client';

/**
 * 家长端错误边界
 * @description 捕获该路由段渲染异常，提供重试入口
 */
import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[家长端 Error]', error);
  }, [error]);

  return (
    <div className="rounded-xl border border-red-100 bg-white p-8 text-center">
      <div className="h-12 w-12 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
        <AlertTriangle className="h-5 w-5 text-red-500" />
      </div>
      <p className="text-sm font-semibold text-slate-800">家长端加载失败</p>
      <p className="text-xs text-slate-500 mt-1">请稍后重试，若持续出现请联系管理员</p>
      <Button size="sm" className="mt-4" onClick={reset}>
        <RefreshCw className="h-4 w-4 mr-2" />
        重试
      </Button>
    </div>
  );
}
