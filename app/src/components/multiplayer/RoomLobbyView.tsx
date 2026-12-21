import { useState } from 'react';
import { KeyRound, Loader2, Users } from 'lucide-react';

interface RoomLobbyViewProps {
  loading: boolean;
  onJoin: (code: string) => Promise<boolean>;
  onCreate: (payload: { name: string; maxMembers: number; weeklyGoalMin: number }) => Promise<boolean>;
}

export function RoomLobbyView({ loading, onJoin, onCreate }: RoomLobbyViewProps) {
  const [joinCode, setJoinCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [maxMembers, setMaxMembers] = useState(4);
  const [weeklyGoalHours, setWeeklyGoalHours] = useState(12);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) return;
    await onJoin(cleaned);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    await onCreate({
      name: roomName.trim(),
      maxMembers,
      weeklyGoalMin: Math.max(1, weeklyGoalHours) * 60,
    });
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleJoin(e)}
        className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <KeyRound className="h-4 w-4 text-blue-700 dark:text-sky-400" />
          输入 6 位邀请码加入小队
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          向同桌、室友或研友索要 6 位大写字母数字邀请码，加入后实时共享学习状态。
        </p>
        <div className="mt-3 flex gap-2">
          <input
            type="text"
            maxLength={6}
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="例：K7M4P9"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center font-mono text-base font-bold tracking-[0.2em] uppercase outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={loading || joinCode.length !== 6}
            className="shrink-0 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"
          >
            加入
          </button>
        </div>
      </form>

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="space-y-3.5 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <Users className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
          新建 1v1 搭子或备考小队
        </div>
        <input
          type="text"
          maxLength={20}
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          placeholder="例：304宿舍期末自习队 / 考研同桌"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              人数上限
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[2, 4, 6].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setMaxMembers(cnt)}
                  className={`rounded-xl py-1.5 text-xs font-semibold transition ${
                    maxMembers === cnt
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {cnt === 2 ? '1v1' : `${cnt}人`}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              全队周目标（小时）
            </div>
            <input
              type="number"
              min={1}
              max={168}
              value={weeklyGoalHours}
              onChange={(e) => setWeeklyGoalHours(Math.min(168, Math.max(1, Number(e.target.value) || 1)))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-center text-sm font-semibold tabular-nums outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || !roomName.trim()}
          className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-cyan-700 py-3 text-sm font-semibold text-white transition hover:bg-cyan-800 disabled:opacity-50"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          创建并生成 6 位邀请码
        </button>
      </form>
    </div>
  );
}
