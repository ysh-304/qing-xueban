import { Pause, Play, ArrowUpRight } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus, useFocusClock } from '../context/FocusContext';
import { computeFocusTiming, formatTimerSeconds } from '../utils/dateAndStats';

export function FloatingFocusPill() {
  const { activeTab, setActiveTab, subjectMap } = useAppData();
  const { active, togglePause, requestGuardedAction } = useFocus();
  const nowMs = useFocusClock();

  if (!active || activeTab === 'focus') return null;

  const timing = computeFocusTiming(active, nowMs);
  const displaySec = active.targetDurationSec > 0 ? timing.remainingSec : timing.elapsedSec;
  const subject = subjectMap.get(active.subjectId);
  const isLockedRunning = active.isRunning && Boolean(active.forceLock) && active.phase === 'focus';

  const handleActionClick = () => {
    if (isLockedRunning) {
      requestGuardedAction('pause');
      return;
    }
    togglePause();
  };

  return (
    <div className="sticky top-0 z-30 mx-auto max-w-2xl px-4 pt-2">
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-blue-900 via-blue-800 to-cyan-800 px-3.5 py-2.5 text-white shadow-lg shadow-blue-950/20">
        <button
          type="button"
          onClick={() => setActiveTab('focus')}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/40"
            style={{ backgroundColor: active.phase === 'break' ? '#34D399' : subject?.color ?? '#38BDF8' }}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-blue-100">
              {active.phase === 'break' ? '短暂休息中' : active.taskTitle}
            </div>
            <div className="tabular-nums text-sm font-bold tracking-wide">
              {formatTimerSeconds(displaySec)}
              {!active.isRunning && <span className="ml-1.5 text-[11px] font-normal text-amber-200">已暂停</span>}
            </div>
          </div>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-blue-200" />
        </button>
        <button
          type="button"
          onClick={handleActionClick}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 transition hover:bg-white/25"
          aria-label={isLockedRunning ? '跳转验证后暂停' : active.isRunning ? '暂停计时' : '继续计时'}
        >
          {active.isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
        </button>
      </div>
    </div>
  );
}
