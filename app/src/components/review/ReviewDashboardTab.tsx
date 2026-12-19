import { Flame, ShieldCheck } from 'lucide-react';
import { formatDurationZh, formatShortDate, type StreakInfo } from '../../utils/dateAndStats';
import type { DailySummary, Subject } from '../../types/models';

interface ReviewDashboardTabProps {
  range: 'today' | 'week' | 'month';
  rangeTotalSec: number;
  rangeSessionsCount: number;
  rangePurity: number;
  taskRate: number;
  todayScore: { total: number; goalPart: number; purityPart: number; taskPart: number };
  streakInfo: StreakInfo;
  protectCardsRemaining: number;
  dailyGoalMin: number;
  barData: Array<{ dateKey: string; minutes: number; protected: boolean }>;
  maxBarMin: number;
  subjectBreakdown: Array<{ subject: Subject; seconds: number }>;
  breakdownTotal: number;
  donutSegments: Array<{ subject: Subject; seconds: number; len: number; offset: number; c: number }>;
  heatmapKeys: string[];
  summaryMap: Map<string, DailySummary>;
  onChangeRange: (range: 'today' | 'week' | 'month') => void;
  onSelectDateForTimeline: (dateKey: string) => void;
  onUseProtectCard: (dateKey: string) => void;
}

export function ReviewDashboardTab({
  range,
  rangeTotalSec,
  rangeSessionsCount,
  rangePurity,
  taskRate,
  todayScore,
  streakInfo,
  protectCardsRemaining,
  dailyGoalMin,
  barData,
  maxBarMin,
  subjectBreakdown,
  breakdownTotal,
  donutSegments,
  heatmapKeys,
  summaryMap,
  onChangeRange,
  onSelectDateForTimeline,
  onUseProtectCard,
}: ReviewDashboardTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex gap-1.5">
        {([
          ['today', '今日'],
          ['week', '近 7 天'],
          ['month', '近 30 天'],
        ] as Array<['today' | 'week' | 'month', string]>).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => onChangeRange(k)}
            className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
              range === k
                ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">累计有效专注</div>
          <div className="mt-1 tabular-nums text-xl font-extrabold text-slate-900 dark:text-slate-50">
            {formatDurationZh(rangeTotalSec)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">共完成 {rangeSessionsCount} 场</div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">纯净度 / 完成率</div>
          <div className="mt-1 tabular-nums text-xl font-extrabold text-cyan-700 dark:text-cyan-400">
            {rangePurity}%
            <span className="ml-1.5 text-xs font-medium text-slate-400">待办 {taskRate}%</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            平均单场 {rangeSessionsCount > 0 ? Math.round(rangeTotalSec / rangeSessionsCount / 60) : 0} 分钟
          </div>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              今日自律分（V2 靠谱值基础）
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="tabular-nums text-3xl font-extrabold text-blue-800 dark:text-sky-300">
                {todayScore.total}
              </span>
              <span className="text-xs text-slate-400">/ 100</span>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              <Flame className="h-3.5 w-3.5" />
              连续 {streakInfo.currentStreak} 天（最长 {streakInfo.longestStreak}）
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-violet-700 dark:text-violet-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              本月保护卡余 {protectCardsRemaining}/2 张
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { label: '时长分', value: todayScore.goalPart, max: 45, color: '#2563EB' },
            { label: '纯净分', value: todayScore.purityPart, max: 35, color: '#0891B2' },
            { label: '任务分', value: todayScore.taskPart, max: 20, color: '#059669' },
          ].map((p) => (
            <div key={p.label} className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/70">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">{p.label}</span>
                <span className="tabular-nums font-bold text-slate-700 dark:text-slate-200">
                  {p.value}/{p.max}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.round((p.value / p.max) * 100)}%`,
                    backgroundColor: p.color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        {streakInfo.canProtectYesterday && protectCardsRemaining > 0 && (
          <button
            type="button"
            onClick={() => onUseProtectCard(streakInfo.yesterdayKey)}
            className="mt-3 w-full rounded-xl bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-700"
          >
            用 1 张保护卡护住昨日 ({streakInfo.yesterdayKey}) 火苗
          </button>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            每日专注趋势（分钟）
          </h3>
          <span className="text-[11px] text-slate-400">点击柱体看当日明细</span>
        </div>
        <div className="flex h-36 items-end justify-between gap-1.5 px-1">
          {barData.map((b) => {
            const hPct = Math.round((b.minutes / Math.max(1, maxBarMin)) * 100);
            const met = b.minutes >= dailyGoalMin;
            return (
              <button
                key={b.dateKey}
                type="button"
                onClick={() => onSelectDateForTimeline(b.dateKey)}
                className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
              >
                <span className="tabular-nums text-[10px] text-slate-400 group-hover:text-blue-700">
                  {b.minutes > 0 ? b.minutes : ''}
                </span>
                <div className="flex w-full flex-1 items-end justify-center">
                  <div
                    className={`w-full max-w-[26px] rounded-t-lg transition-all ${
                      b.protected
                        ? 'bg-violet-500'
                        : met
                          ? 'bg-gradient-to-t from-blue-800 to-cyan-500'
                          : b.minutes > 0
                            ? 'bg-blue-300 dark:bg-blue-800'
                            : 'bg-slate-100 dark:bg-slate-800'
                    }`}
                    style={{ height: `${b.minutes > 0 ? Math.max(8, hPct) : 6}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {formatShortDate(b.dateKey)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
          科目投入占比
        </h3>
        {subjectBreakdown.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            当前时间范围暂无已完成专注记录
          </p>
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative h-32 w-32 shrink-0">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 140 140">
                <circle
                  cx="70"
                  cy="70"
                  r="56"
                  fill="none"
                  strokeWidth="18"
                  className="stroke-slate-100 dark:stroke-slate-800"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.subject.id}
                    cx="70"
                    cy="70"
                    r="56"
                    fill="none"
                    stroke={seg.subject.color}
                    strokeWidth="18"
                    strokeDasharray={`${seg.len} ${seg.c - seg.len}`}
                    strokeDashoffset={-seg.offset}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[10px] text-slate-400">合计</span>
                <span className="tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100">
                  {formatDurationZh(rangeTotalSec)}
                </span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              {subjectBreakdown.slice(0, 5).map((item) => (
                <div key={item.subject.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.subject.color }}
                    />
                    <span className="truncate text-slate-700 dark:text-slate-200">
                      {item.subject.name}
                    </span>
                  </div>
                  <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                    {Math.round((item.seconds / breakdownTotal) * 100)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            近 12 周学习热力图
          </h3>
          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <span>少</span>
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-100 dark:bg-slate-800" />
            <span className="h-2.5 w-2.5 rounded-sm bg-cyan-200 dark:bg-cyan-900" />
            <span className="h-2.5 w-2.5 rounded-sm bg-blue-500" />
            <span className="h-2.5 w-2.5 rounded-sm bg-blue-800 dark:bg-sky-400" />
            <span>多</span>
            <span className="ml-1 h-2.5 w-2.5 rounded-sm bg-violet-500" title="保护日" />
          </div>
        </div>
        <div className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1">
          {heatmapKeys.map((k) => {
            const s = summaryMap.get(k);
            const mins = Math.round((s?.totalEffectiveSec ?? 0) / 60);
            let cls = 'bg-slate-100 dark:bg-slate-800';
            if (s?.protectedByCard) cls = 'bg-violet-500';
            else if (mins >= 120) cls = 'bg-blue-800 dark:bg-sky-400';
            else if (mins >= 60) cls = 'bg-blue-500';
            else if (mins >= 25) cls = 'bg-cyan-300 dark:bg-cyan-800';
            else if (mins > 0) cls = 'bg-cyan-100 dark:bg-cyan-950';
            return (
              <button
                key={k}
                type="button"
                title={`${k}：${mins} 分钟${s?.protectedByCard ? '（保护日）' : ''}`}
                onClick={() => onSelectDateForTimeline(k)}
                className={`h-3.5 w-3.5 rounded-[4px] transition hover:scale-110 ${cls}`}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
