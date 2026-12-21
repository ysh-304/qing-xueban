import { useEffect, useState } from 'react';
import { Crown, Lock, ShieldCheck, UserMinus } from 'lucide-react';
import type { RoomMemberView } from '../../types/multiplayer';

function formatLiveDuration(
  startedAt: number | null,
  targetDurationSec: number,
  nowMs: number,
): string {
  if (!startedAt) return '00:00';
  const rawSec = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const sec = targetDurationSec > 0 ? Math.min(rawSec, targetDurationSec) : rawSec;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface MemberStatusWallProps {
  members: RoomMemberView[];
  currentUserId: string;
  isOwner: boolean;
  onKick: (userId: string) => Promise<boolean>;
}

export function MemberStatusWall({
  members,
  currentUserId,
  isOwner,
  onKick,
}: MemberStatusWallProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [expandedAppsUserIds, setExpandedAppsUserIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const hasActive = members.some(
      (m) => m.presence.status === 'focusing' || m.presence.status === 'break',
    );
    if (!hasActive) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [members]);

  return (
    <section className="space-y-2.5">
      <div className="px-1 text-xs font-bold text-slate-600 dark:text-slate-300">
        小队成员（{members.length} 人）
      </div>

      {members.map((m) => {
        const isMe = m.userId === currentUserId;
        const p = m.presence;
        const isBgFocusKeepAlive =
          !m.online && p.status === 'focusing' && (p.forceLock || p.strictMode);
        const statusMeta =
          p.status === 'focusing'
            ? isBgFocusKeepAlive
              ? {
                  label: '锁屏专注中（保活）',
                  cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
                }
              : {
                  label: '同频专注中',
                  cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
                }
            : p.status === 'break'
              ? {
                  label: '休息中',
                  cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
                }
              : p.status === 'paused'
                ? {
                    label: '已暂停',
                    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
                  }
                : {
                    label: m.online ? '待机中' : '离线',
                    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                  };

        const apps = Array.isArray(p.allowedAppNames) ? p.allowedAppNames : [];
        const expanded = Boolean(expandedAppsUserIds[m.userId]);
        const shownApps = expanded ? apps : apps.slice(0, 3);
        const hiddenCount = apps.length - shownApps.length;

        return (
          <div
            key={m.userId}
            className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="relative shrink-0">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-sm font-bold text-white"
                    style={{ backgroundColor: m.avatarColor }}
                  >
                    {Array.from(m.nickname)[0] || '学'}
                  </div>
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                      m.online
                        ? 'bg-emerald-500'
                        : isBgFocusKeepAlive
                          ? 'bg-indigo-500'
                          : 'bg-slate-400'
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                      {m.nickname}
                      {isMe ? '（我）' : ''}
                    </span>
                    {m.role === 'owner' && (
                      <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${statusMeta.cls}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                  {p.status !== 'idle' && p.taskTitle && (
                    <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {p.taskTitle}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {p.status !== 'idle' && (
                  <div className="text-right">
                    {p.status === 'paused' ? (
                      <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        已暂停
                      </div>
                    ) : !m.online && !isBgFocusKeepAlive ? (
                      <div className="text-[11px] text-slate-400">已离线</div>
                    ) : (
                      <div className="font-mono text-xs font-bold tabular-nums text-blue-700 dark:text-sky-400">
                        {formatLiveDuration(p.startedAt, p.targetDurationSec, nowMs)}
                      </div>
                    )}
                    {p.targetDurationSec > 0 && (
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        /{Math.round(p.targetDurationSec / 60)}分
                      </div>
                    )}
                  </div>
                )}

                {!isMe && isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`确定将「${m.nickname}」移出小队吗？`)) {
                        void onKick(m.userId);
                      }
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    title="移出小队"
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2 text-[10px] dark:border-slate-800">
              {p.forceLock && (
                <span className="inline-flex items-center gap-0.5 rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                  <Lock className="h-2.5 w-2.5" />
                  强锁
                </span>
              )}
              {!p.forceLock && p.strictMode && (
                <span className="inline-flex items-center gap-0.5 rounded bg-blue-100 px-1.5 py-0.5 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                  <ShieldCheck className="h-2.5 w-2.5" />
                  严格
                </span>
              )}
              <span className="text-slate-400">可用应用：</span>
              {apps.length === 0 ? (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  无（全屏禁切）
                </span>
              ) : (
                <>
                  {shownApps.map((appName) => (
                    <span
                      key={appName}
                      className="rounded bg-cyan-50 px-1.5 py-0.5 font-medium text-cyan-800 ring-1 ring-cyan-200/70 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800/60"
                    >
                      {appName}
                    </span>
                  ))}
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAppsUserIds((prev) => ({ ...prev, [m.userId]: true }))
                      }
                      className="rounded bg-slate-200/80 px-1.5 py-0.5 font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-200"
                    >
                      +{hiddenCount}
                    </button>
                  )}
                  {expanded && apps.length > 3 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAppsUserIds((prev) => ({ ...prev, [m.userId]: false }))
                      }
                      className="font-semibold text-blue-700 dark:text-sky-400"
                    >
                      收起
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
