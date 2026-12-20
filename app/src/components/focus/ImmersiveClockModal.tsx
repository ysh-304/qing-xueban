import { useEffect, useState } from 'react';
import { ExternalLink, Minimize2, Pause, Play, Quote } from 'lucide-react';
import { formatTimerSeconds } from '../../utils/dateAndStats';
import { setNativeKeepScreenOn } from '../../utils/focusGuard';
import type { ActiveFocusState } from '../../types/models';

interface ImmersiveClockModalProps {
  open: boolean;
  active: ActiveFocusState | null;
  displaySec: number;
  progress: number;
  fallbackMotto: string;
  onClose: () => void;
  onTogglePause: () => void;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

/** 自习室 OLED 纯黑极简常亮桌钟（带 60 秒微移防烧屏，退出或结束自动恢复息屏） */
export function ImmersiveClockModal({
  open,
  active,
  displaySec,
  progress,
  fallbackMotto,
  onClose,
  onTogglePause,
  onLaunchAllowedApp,
}: ImmersiveClockModalProps) {
  const [shiftIdx, setShiftIdx] = useState(0);

  useEffect(() => {
    if (!open || !active) return;
    void setNativeKeepScreenOn(true);
    const id = window.setInterval(() => setShiftIdx((n) => (n + 1) % 4), 60_000);
    return () => {
      window.clearInterval(id);
      void setNativeKeepScreenOn(false);
    };
  }, [open, active?.sessionId]);

  if (!open || !active) return null;

  const offsets = [
    'translate(0px, 0px)',
    'translate(3px, -3px)',
    'translate(-3px, 2px)',
    'translate(2px, 3px)',
  ];
  const motto = (active.lockMotto ?? '').trim() || fallbackMotto;

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black px-6 py-10 text-slate-100 select-none">
      <div className="flex w-full max-w-md items-center justify-between">
        <span className="truncate text-xs font-medium text-slate-400">
          {active.phase === 'break' ? '短暂休息' : active.taskTitle}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          退出桌钟
        </button>
      </div>

      <div
        className="flex flex-col items-center text-center transition-transform duration-1000"
        style={{ transform: offsets[shiftIdx] }}
      >
        <div className="tabular-nums text-[76px] font-bold leading-none tracking-tight text-white sm:text-[96px]">
          {formatTimerSeconds(displaySec)}
        </div>

        <div className="mt-6 h-1 w-56 overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-sky-500 transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
          />
        </div>

        <p className="mt-5 max-w-xs inline-flex items-center gap-1.5 text-xs leading-relaxed text-slate-400">
          <Quote className="h-3.5 w-3.5 shrink-0 text-sky-400/80" />
          <span>{motto}</span>
        </p>

        {active.forceLock && (active.allowedApps?.length ?? 0) > 0 && (
          <div className="mt-5 flex max-w-xs flex-wrap justify-center gap-2">
            {(active.allowedApps ?? []).map((app) => (
              <button
                key={app.packageName}
                type="button"
                onClick={() => onLaunchAllowedApp(app.packageName, app.appName)}
                className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] text-sky-200 hover:border-sky-500"
              >
                <span>{app.appName}</span>
                <ExternalLink className="h-3 w-3 opacity-70" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={onTogglePause}
          className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-5 py-2.5 text-xs font-semibold text-slate-100 transition hover:bg-slate-800"
        >
          {active.isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          {active.isRunning ? (active.forceLock ? '密码暂停' : '暂停计时') : '继续专注'}
        </button>
        <span className="text-[10px] text-slate-600">屏幕常亮中 · 退出桌钟自动恢复息屏</span>
      </div>
    </div>
  );
}
