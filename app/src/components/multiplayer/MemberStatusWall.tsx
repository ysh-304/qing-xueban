import { useEffect, useState } from 'react';
import { BellRing, Coffee, Crown, Flame, Lock, ShieldCheck, ThumbsUp, UserMinus } from 'lucide-react';
import type { InteractionKind, RoomInteraction, RoomMemberView } from '../../types/multiplayer';
import { ModalShell } from '../ModalShell';

const NUDGE_PRESETS = [
  '快放下手机，该开工学习啦',
  '同桌已就位，等你一起来卷',
  '先启动 5 分钟微任务也行呀',
  '今日目标还没满，冲一轮吧',
];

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

function formatTimeAgo(ts: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return `${Math.floor(diffSec / 86400)} 天前`;
}

interface MemberStatusWallProps {
  members: RoomMemberView[];
  interactions: RoomInteraction[];
  currentUserId: string;
  isOwner: boolean;
  onInteract: (params: {
    toUserId?: string | null;
    kind: InteractionKind;
    message?: string;
  }) => Promise<boolean>;
  onKick: (userId: string) => Promise<boolean>;
}

export function MemberStatusWall({
  members,
  interactions,
  currentUserId,
  isOwner,
  onInteract,
  onKick,
}: MemberStatusWallProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [nudgeTarget, setNudgeTarget] = useState<RoomMemberView | null>(null);
  const [nudgeText, setNudgeText] = useState(NUDGE_PRESETS[0]);
  const [expandedAppsUserIds, setExpandedAppsUserIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const hasActive = members.some((m) => m.presence.status === 'focusing' || m.presence.status === 'break');
    if (!hasActive) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [members]);

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {members.map((m) => {
          const isMe = m.userId === currentUserId;
          const p = m.presence;
          const isBgFocusKeepAlive =
            !m.online && p.status === 'focusing' && (p.forceLock || p.strictMode);
          const statusMeta =
            p.status === 'focusing'
              ? isBgFocusKeepAlive
                ? { label: '锁屏专注中（保活）', cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300' }
                : { label: '专注中', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' }
              : p.status === 'break'
                ? { label: '休息中', cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300' }
                : p.status === 'paused'
                  ? { label: '已暂停', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' }
                  : { label: '空闲中', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' };
          return (
            <div
              key={m.userId}
              className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="relative shrink-0">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-2xl text-sm font-bold text-white"
                      style={{ backgroundColor: m.avatarColor }}
                    >
                      {Array.from(m.nickname)[0] || '学'}
                    </div>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                        m.online
                          ? 'bg-emerald-500'
                          : isBgFocusKeepAlive
                            ? 'bg-indigo-500'
                            : 'bg-slate-400'
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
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
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">今日 {p.todayMinutes} 分</span>
                      <span className="tabular-nums">自律 {p.todayScore}</span>
                      <span className="inline-flex items-center gap-0.5 tabular-nums text-amber-600 dark:text-amber-400">
                        <Flame className="h-3 w-3" />
                        {p.streakDays}天
                      </span>
                    </div>
                  </div>
                </div>

                {p.status !== 'idle' && (
                  <div className="shrink-0 text-right">
                    {p.status === 'paused' ? (
                      <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        已暂停
                      </div>
                    ) : !m.online && !isBgFocusKeepAlive ? (
                      <div className="text-xs font-medium text-slate-400">已离线</div>
                    ) : (
                      <div className="font-mono text-sm font-bold tabular-nums text-blue-700 dark:text-sky-400">
                        {formatLiveDuration(p.startedAt, p.targetDurationSec, nowMs)}
                      </div>
                    )}
                    {p.targetDurationSec > 0 && (
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        目标 {Math.round(p.targetDurationSec / 60)} 分
                      </div>
                    )}
                  </div>
                )}
              </div>

              {(p.status !== 'idle' || p.forceLock || p.strictMode) && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] dark:bg-slate-800/70">
                  {p.subjectName && (
                    <span
                      className="rounded px-1.5 py-0.5 font-medium text-white"
                      style={{ backgroundColor: p.subjectColor || '#2563EB' }}
                    >
                      {p.subjectName}
                    </span>
                  )}
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {p.taskTitle || '正在沉浸专注'}
                  </span>
                  {p.forceLock && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                      <Lock className="h-2.5 w-2.5" />
                      强制锁机
                    </span>
                  )}
                  {!p.forceLock && p.strictMode && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      严格专注
                    </span>
                  )}
                </div>
              )}

              {/* 学习规则透明互监区：公开展示切屏提醒时间与可用应用白名单 */}
              {(() => {
                const apps = Array.isArray(p.allowedAppNames) ? p.allowedAppNames : [];
                const expanded = Boolean(expandedAppsUserIds[m.userId]);
                const shownApps = expanded ? apps : apps.slice(0, 3);
                const hiddenCount = apps.length - shownApps.length;
                return (
                  <div className="mt-2 rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-800/40">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300">
                      <span>
                        切屏提醒 <strong className="tabular-nums text-slate-900 dark:text-slate-100">{p.leaveGraceSec ?? 20}s</strong>
                      </span>
                      <span className={p.forceLockEnabled || p.forceLock ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-400'}>
                        {p.forceLockEnabled || p.forceLock ? '已开强制锁机' : '未开强制锁机'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-slate-400">可用应用：</span>
                      {apps.length === 0 ? (
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-700/70 dark:text-slate-300">
                          无（全屏禁切）
                        </span>
                      ) : (
                        <>
                          {shownApps.map((appName) => (
                            <span
                              key={appName}
                              className="rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-medium text-cyan-800 ring-1 ring-cyan-200/70 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800/60"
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
                              className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-200"
                            >
                              +{hiddenCount} 个
                            </button>
                          )}
                          {expanded && apps.length > 3 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedAppsUserIds((prev) => ({ ...prev, [m.userId]: false }))
                              }
                              className="text-[10px] font-semibold text-blue-700 dark:text-sky-400"
                            >
                              收起
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {!isMe && (
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNudgeTarget(m);
                        setNudgeText(NUDGE_PRESETS[0]);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      催学
                    </button>
                    <button
                      type="button"
                      onClick={() => void onInteract({ toUserId: m.userId, kind: 'cheer' })}
                      className="inline-flex items-center gap-1 rounded-xl bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100 dark:bg-blue-950/40 dark:text-sky-300"
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                      加油
                    </button>
                    <button
                      type="button"
                      onClick={() => void onInteract({ toUserId: m.userId, kind: 'coffee' })}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                    >
                      <Coffee className="h-3.5 w-3.5" />
                      咖啡
                    </button>
                  </div>
                  {isOwner && (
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
              )}
            </div>
          );
        })}
      </div>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">小队督学动态</h4>
          <button
            type="button"
            onClick={() => void onInteract({ toUserId: null, kind: 'cheer', message: '大家今天一起稳住专注！' })}
            className="text-[11px] font-semibold text-blue-700 hover:underline dark:text-sky-400"
          >
            全队加油
          </button>
        </div>
        {interactions.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-400">暂无互动，点上方按钮给队友打个气吧</p>
        ) : (
          <div className="space-y-2">
            {interactions.slice(0, 10).map((it) => {
              const badge =
                it.kind === 'nudge' ? '催学' : it.kind === 'coffee' ? '咖啡' : '加油';
              return (
                <div
                  key={it.id}
                  className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {it.fromNickname}
                    </span>
                    <span className="mx-1 text-slate-400">
                      {it.toNickname ? `→ ${it.toNickname}` : '· 全队'}
                    </span>
                    <span className="rounded bg-blue-100 px-1 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-sky-300">
                      {badge}
                    </span>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-300">{it.message}</p>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {formatTimeAgo(it.createdAt, nowMs)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ModalShell
        open={Boolean(nudgeTarget)}
        onClose={() => setNudgeTarget(null)}
        title={nudgeTarget ? `催学「${nudgeTarget.nickname}」` : '发送催学提醒'}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {NUDGE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setNudgeText(preset)}
                className={`rounded-xl px-2.5 py-1.5 text-xs transition ${
                  nudgeText === preset
                    ? 'bg-amber-500 font-semibold text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            type="text"
            maxLength={40}
            value={nudgeText}
            onChange={(e) => setNudgeText(e.target.value)}
            placeholder="自定义一句督学短语（最多 40 字）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={async () => {
              if (!nudgeTarget) return;
              const ok = await onInteract({
                toUserId: nudgeTarget.userId,
                kind: 'nudge',
                message: nudgeText.trim() || NUDGE_PRESETS[0],
              });
              if (ok) setNudgeTarget(null);
            }}
            className="w-full rounded-2xl bg-amber-500 py-2.5 text-sm font-semibold text-white hover:bg-amber-600"
          >
            发送催学提醒（同一人 60 秒冷却）
          </button>
        </div>
      </ModalShell>
    </div>
  );
}
