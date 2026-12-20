import { ArrowDownToLine } from 'lucide-react';

interface YesterdayRolloverBannerProps {
  pendingCount: number;
  onRollover: () => void;
}

/** 昨日未完成任务一键顺延提示条 */
export function YesterdayRolloverBanner({
  pendingCount,
  onRollover,
}: YesterdayRolloverBannerProps) {
  if (pendingCount <= 0) return null;
  return (
    <section className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/40">
      <div className="text-xs text-amber-900 dark:text-amber-200">
        昨天还有 <strong className="tabular-nums">{pendingCount}</strong> 项待办未完成，要一键顺延到今天吗？
      </div>
      <button
        type="button"
        onClick={onRollover}
        className="flex shrink-0 items-center gap-1 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700"
      >
        <ArrowDownToLine className="h-3.5 w-3.5" />
        顺延到今天
      </button>
    </section>
  );
}
