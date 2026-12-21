import { Flame } from 'lucide-react';
import { formatDateLabel } from '../../utils/dateAndStats';

interface TodayHeroCardProps {
  todayKey: string;
  currentStreak: number;
  todayEffectiveMin: number;
  completedCount: number;
  totalTaskCount: number;
  dailyGoalMin: number;
}

export function TodayHeroCard({
  todayKey,
  currentStreak,
  todayEffectiveMin,
  completedCount,
  totalTaskCount,
  dailyGoalMin,
}: TodayHeroCardProps) {
  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 6) return '夜深了，注意早点休息';
    if (h < 12) return '早安，开启清醒的一天';
    if (h < 14) return '午安，小憩后继续出发';
    if (h < 18) return '下午好，稳住专注节奏';
    return '晚上好，今晚也向前一小步';
  })();

  return (
    <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-blue-900 via-blue-800 to-cyan-700 p-5 text-white shadow-lg shadow-blue-950/15">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-blue-100">{formatDateLabel(todayKey)}</p>
          <h1 className="mt-1 text-xl font-bold tracking-tight">{greeting}</h1>
        </div>
        <div className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold backdrop-blur-sm">
          <Flame className="h-3.5 w-3.5 text-amber-300" />
          <span className="tabular-nums">{currentStreak} 天</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl bg-white/12 px-3 py-2.5 backdrop-blur-sm">
          <div className="text-[11px] text-blue-100">今日专注</div>
          <div className="mt-0.5 tabular-nums text-lg font-bold">
            {todayEffectiveMin}
            <span className="ml-0.5 text-xs font-normal text-blue-100">分</span>
          </div>
        </div>
        <div className="rounded-2xl bg-white/12 px-3 py-2.5 backdrop-blur-sm">
          <div className="text-[11px] text-blue-100">今日任务</div>
          <div className="mt-0.5 tabular-nums text-lg font-bold">
            {completedCount}
            <span className="text-xs font-normal text-blue-100">/{totalTaskCount}</span>
          </div>
        </div>
        <div className="rounded-2xl bg-white/12 px-3 py-2.5 backdrop-blur-sm">
          <div className="text-[11px] text-blue-100">达标目标</div>
          <div className="mt-0.5 tabular-nums text-lg font-bold">
            {Math.min(100, Math.round((todayEffectiveMin / Math.max(1, dailyGoalMin)) * 100))}
            <span className="text-xs font-normal text-blue-100">%</span>
          </div>
        </div>
      </div>
    </section>
  );
}
