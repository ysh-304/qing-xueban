import { useState } from 'react';
import { KeyRound, Loader2, Users } from 'lucide-react';
import type { RoomFocusConfig } from '../../types/multiplayer';

const INITIAL_FOCUS_PRESETS: Array<{ label: string; cfg: RoomFocusConfig }> = [
  {
    label: '25分番茄 · 严格',
    cfg: { mode: 'pomodoro', durationMin: 25, strictMode: true, forceLock: false, leaveGraceSec: 20, taskTitle: '' },
  },
  {
    label: '45分番茄 · 强锁',
    cfg: { mode: 'pomodoro', durationMin: 45, strictMode: true, forceLock: true, leaveGraceSec: 20, taskTitle: '' },
  },
  {
    label: '60分倒计时 · 强锁',
    cfg: { mode: 'countdown', durationMin: 60, strictMode: true, forceLock: true, leaveGraceSec: 20, taskTitle: '' },
  },
  {
    label: '心流正计时',
    cfg: { mode: 'stopwatch', durationMin: 0, strictMode: true, forceLock: false, leaveGraceSec: 20, taskTitle: '' },
  },
];

interface RoomLobbyViewProps {
  loading: boolean;
  onJoin: (code: string) => Promise<boolean>;
  onCreate: (payload: {
    name: string;
    maxMembers: number;
    focusConfig: RoomFocusConfig;
  }) => Promise<boolean>;
}

export function RoomLobbyView({ loading, onJoin, onCreate }: RoomLobbyViewProps) {
  const [joinCode, setJoinCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [maxMembers, setMaxMembers] = useState(4);
  const [presetIdx, setPresetIdx] = useState(0);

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
      focusConfig: INITIAL_FOCUS_PRESETS[presetIdx].cfg,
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
          加入后将自动沿用队长设定的全组统一专注模式，无需单独配置。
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
          新建共学小队（统一专注模式）
        </div>
        <input
          type="text"
          maxLength={20}
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          placeholder="例：304宿舍期末自习队 / 考研同桌"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />

        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            人数上限
          </div>
          <div className="grid grid-cols-3 gap-1.5">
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
            初始全组专注模式（进房后可随时调整）
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {INITIAL_FOCUS_PRESETS.map((item, idx) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setPresetIdx(idx)}
                className={`rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
                  presetIdx === idx
                    ? 'bg-cyan-700 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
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
