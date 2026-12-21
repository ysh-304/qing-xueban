import { useMemo, useState } from 'react';
import { Flame, Target, Trophy } from 'lucide-react';
import type { RoomInfo, RoomMemberView } from '../../types/multiplayer';

interface RoomLeaderboardTabProps {
  room: RoomInfo;
  weekKey: string;
  teamWeekMinutes: number;
  members: RoomMemberView[];
  currentUserId: string;
  isOwner: boolean;
  onUpdateGoal: (weeklyGoalMin: number) => Promise<boolean>;
}

export function RoomLeaderboardTab({
  room,
  weekKey,
  teamWeekMinutes,
  members,
  currentUserId,
  isOwner,
  onUpdateGoal,
}: RoomLeaderboardTabProps) {
  const [mode, setMode] = useState<'today' | 'week'>('today');
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalHoursInput, setGoalHoursInput] = useState(
    String(Math.max(1, Math.round(room.weeklyGoalMin / 60))),
  );

  const sorted = useMemo(() => {
    const list = members.slice();
    list.sort((a, b) => {
      const av = mode === 'today' ? a.presence.todayMinutes : a.presence.weekMinutes;
      const bv = mode === 'today' ? b.presence.todayMinutes : b.presence.weekMinutes;
      return bv - av || b.presence.todayScore - a.presence.todayScore;
    });
    return list;
  }, [members, mode]);

  const maxVal = Math.max(
    1,
    ...sorted.map((m) => (mode === 'today' ? m.presence.todayMinutes : m.presence.weekMinutes)),
  );
  const progressPct = Math.min(100, Math.round((teamWeekMinutes / Math.max(1, room.weeklyGoalMin)) * 100));

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-gradient-to-br from-blue-900 via-blue-800 to-cyan-700 p-4 text-white shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4.5 w-4.5 text-cyan-200" />
            <div>
              <div className="text-xs font-medium text-blue-100">全队共同周目标 · {weekKey}</div>
              <div className="mt-0.5 tabular-nums text-lg font-bold">
                {(teamWeekMinutes / 60).toFixed(1)} / {(room.weeklyGoalMin / 60).toFixed(0)} 小时
              </div>
            </div>
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setGoalHoursInput(String(Math.max(1, Math.round(room.weeklyGoalMin / 60))));
                setEditingGoal((v) => !v);
              }}
              className="rounded-xl bg-white/15 px-2.5 py-1 text-xs font-semibold hover:bg-white/25"
            >
              {editingGoal ? '收起' : '调整'}
            </button>
          )}
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-amber-300 transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-blue-100">
          <span>已完成 {progressPct}%</span>
          <span>
            {progressPct >= 100
              ? '本周目标已达成！'
              : `还差 ${Math.max(0, Math.round((room.weeklyGoalMin - teamWeekMinutes) / 60 * 10) / 10)} 小时`}
          </span>
        </div>

        {editingGoal && (
          <div className="mt-3 flex items-center gap-2 border-t border-white/15 pt-3">
            <input
              type="number"
              min={1}
              max={168}
              value={goalHoursInput}
              onChange={(e) => setGoalHoursInput(e.target.value)}
              className="w-24 rounded-xl bg-white/15 px-3 py-1.5 text-center text-sm font-bold text-white outline-none"
            />
            <span className="text-xs text-blue-100">小时 / 周</span>
            <button
              type="button"
              onClick={async () => {
                const clamped = Math.min(168, Math.max(1, Math.round(Number(goalHoursInput) || 10)));
                setGoalHoursInput(String(clamped));
                const ok = await onUpdateGoal(clamped * 60);
                if (ok) setEditingGoal(false);
              }}
              className="ml-auto rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-blue-900"
            >
              保存
            </button>
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
            <Trophy className="h-4 w-4 text-amber-500" />
            专注时长榜
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
            {([
              ['today', '今日'],
              ['week', '本周'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  mode === k
                    ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {sorted.map((m, idx) => {
            const val = mode === 'today' ? m.presence.todayMinutes : m.presence.weekMinutes;
            const pct = Math.max(4, Math.round((val / maxVal) * 100));
            const rankColor =
              idx === 0
                ? 'bg-amber-500 text-white'
                : idx === 1
                  ? 'bg-slate-400 text-white'
                  : idx === 2
                    ? 'bg-orange-400 text-white'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
            return (
              <div key={m.userId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${rankColor}`}>
                      {idx + 1}
                    </span>
                    <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {m.nickname}
                      {m.userId === currentUserId ? '（我）' : ''}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                      <Flame className="h-3 w-3" />
                      {m.presence.streakDays}
                    </span>
                  </div>
                  <span className="shrink-0 font-bold tabular-nums text-blue-800 dark:text-sky-300">
                    {mode === 'week' && val >= 60 ? `${(val / 60).toFixed(1)}h` : `${val} 分钟`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: m.avatarColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
