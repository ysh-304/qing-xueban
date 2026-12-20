import { CheckCircle2, Coffee, LockKeyhole, Maximize2, Pause, Play, ShieldAlert, ShieldCheck, Square } from 'lucide-react';
import { SubjectIcon } from '../SubjectIcon';
import { formatTimerSeconds, getModeLabel } from '../../utils/dateAndStats';
import type { ActiveFocusState, FocusMode, Subject } from '../../types/models';

interface FocusTimerCardProps {
  active: ActiveFocusState | null;
  selectedMode: FocusMode;
  boundSubject?: Subject;
  displaySec: number;
  progress: number;
  previewSubtitle: string;
  onStart: () => void;
  onGuardAction: (action: 'pause' | 'finish' | 'abandon') => void;
  onOpenImmersiveClock?: () => void;
}

export function FocusTimerCard({
  active,
  selectedMode,
  boundSubject,
  displaySec,
  progress,
  previewSubtitle,
  onStart,
  onGuardAction,
  onOpenImmersiveClock,
}: FocusTimerCardProps) {
  const ringRadius = 114;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - progress);

  return (
    <section className="relative flex flex-col items-center overflow-hidden rounded-3xl border border-slate-200/80 bg-white px-5 py-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {active?.isRunning && (
        <div className="animate-pulse-ring pointer-events-none absolute top-7 h-[256px] w-[256px] rounded-full bg-blue-500/8 dark:bg-sky-400/10" />
      )}

      {active && onOpenImmersiveClock && (
        <button
          type="button"
          onClick={onOpenImmersiveClock}
          className="absolute right-3.5 top-3.5 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          title="全屏 OLED 极简常亮桌钟"
        >
          <Maximize2 className="h-3 w-3" />
          桌钟
        </button>
      )}

      <div className="mb-3 flex items-center gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white"
          style={{
            backgroundColor: active?.phase === 'break' ? '#059669' : boundSubject?.color ?? '#1E3A8A',
          }}
        >
          {active?.phase === 'break' ? (
            <Coffee className="h-3.5 w-3.5" />
          ) : (
            <SubjectIcon name={boundSubject?.icon ?? 'Layers'} className="h-3.5 w-3.5" />
          )}
          {active
            ? active.phase === 'break'
              ? '短暂休息'
              : active.subjectId === 'other'
                ? `自由专注 · ${getModeLabel(active.mode)}`
                : `${boundSubject?.name ?? '自由专注'} · ${getModeLabel(active.mode)}`
            : getModeLabel(selectedMode)}
        </span>

        {active?.strictMode && active.phase === 'focus' && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              active.forceLock
                ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300'
                : active.distractionCount > 0
                  ? 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
            }`}
          >
            {active.forceLock ? (
              <LockKeyhole className="h-3.5 w-3.5" />
            ) : active.distractionCount > 0 ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            {active.forceLock ? `密码锁机 · 分心 ${active.distractionCount}` : `分心 ${active.distractionCount}`}
          </span>
        )}
      </div>

      <div className="relative flex h-[260px] w-[260px] items-center justify-center">
        <svg className="h-full w-full -rotate-90" viewBox="0 0 260 260">
          <defs>
            <linearGradient id="qxbTimerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={active?.phase === 'break' ? '#10B981' : '#1E3A8A'} />
              <stop offset="100%" stopColor={active?.phase === 'break' ? '#06B6D4' : '#0891B2'} />
            </linearGradient>
          </defs>
          <circle
            cx="130"
            cy="130"
            r={ringRadius}
            fill="none"
            strokeWidth="12"
            className="stroke-slate-100 dark:stroke-slate-800"
          />
          <circle
            cx="130"
            cy="130"
            r={ringRadius}
            fill="none"
            stroke="url(#qxbTimerGrad)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={active ? dashOffset : circumference * 0.25}
            className="transition-[stroke-dashoffset] duration-500 ease-linear"
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <div className="tabular-nums text-5xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
            {selectedMode === 'stopwatch' && !active ? '00:00' : formatTimerSeconds(displaySec)}
          </div>
          <div className="mt-2 max-w-[180px] truncate text-xs font-medium text-slate-500 dark:text-slate-400">
            {active ? (active.isRunning ? active.taskTitle : '已暂停 · 点击继续') : previewSubtitle}
          </div>
          {active && active.phase === 'focus' && active.strictMode && (
            <div className="mt-1 text-[10px] text-slate-400">
              离屏超过 {active.leaveGraceSec}s 计为 1 次分心
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 flex w-full max-w-xs items-center justify-center gap-3">
        {!active ? (
          <button
            type="button"
            onClick={onStart}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-800 to-cyan-700 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/20 transition hover:brightness-105 active:scale-[0.98]"
          >
            <Play className="h-4.5 w-4.5 translate-x-0.5" />
            开始专注
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onGuardAction('abandon')}
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:text-orange-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
              title={active.forceLock ? '需输入密码放弃本次' : '放弃本次'}
            >
              <Square className="h-4.5 w-4.5" />
            </button>
            <button
              type="button"
              onClick={() => onGuardAction('pause')}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-700 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-blue-800 active:scale-[0.98]"
            >
              {active.isRunning ? <Pause className="h-4.5 w-4.5" /> : <Play className="h-4.5 w-4.5 translate-x-0.5" />}
              {active.isRunning ? (active.forceLock ? '密码暂停' : '暂停') : '继续专注'}
            </button>
            <button
              type="button"
              onClick={() => onGuardAction('finish')}
              className="flex h-12 items-center justify-center gap-1 rounded-2xl bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
              title="提前结算本次专注"
            >
              <CheckCircle2 className="h-4 w-4" />
              结算
            </button>
          </>
        )}
      </div>
    </section>
  );
}
