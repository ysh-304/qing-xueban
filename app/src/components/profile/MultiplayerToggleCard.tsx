import { ChevronRight, Users, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../../types/multiplayer';

interface MultiplayerToggleCardProps {
  enabled: boolean;
  roomCode: string;
  connectionState: ConnectionState;
  disableReason?: string;
  onToggle: (next: boolean) => void;
  onEnterMultiplayer: () => void;
}

export function MultiplayerToggleCard({
  enabled,
  roomCode,
  connectionState,
  disableReason,
  onToggle,
  onEnterMultiplayer,
}: MultiplayerToggleCardProps) {
  const statusLabel = !enabled
    ? '单人纯净离线中'
    : connectionState === 'connected'
      ? roomCode
        ? `已连入小队 ${roomCode}`
        : '服务端已连接'
      : roomCode
        ? `小队 ${roomCode} · 待重连`
        : '尚未连接服务端';

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              enabled
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            <Users className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              多人共学模式（可选）
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {enabled
                ? '已开启「共学」入口。断网或未填服务器时自动静默退回单人离线体验，不影响计时与锁机。'
                : '当前处于 100% 纯净单人离线模式，零联机流量；开启后可通过 6 位邀请码与好友/室友实时共学。'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="切换多人共学模式"
          disabled={Boolean(disableReason)}
          onClick={() => onToggle(!enabled)}
          className={`relative mt-1 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
            enabled ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {disableReason && (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {disableReason}
        </p>
      )}

      {enabled && (
        <button
          type="button"
          onClick={onEnterMultiplayer}
          className="mt-3 flex w-full items-center justify-between rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-800 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-blue-950/50 dark:hover:text-sky-300"
        >
          <span className="flex items-center gap-1.5">
            {connectionState === 'connected' ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-500" />
            )}
            <span>{statusLabel}</span>
          </span>
          <span className="flex items-center gap-0.5 text-blue-700 dark:text-sky-400">
            进入共学
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}
    </section>
  );
}
