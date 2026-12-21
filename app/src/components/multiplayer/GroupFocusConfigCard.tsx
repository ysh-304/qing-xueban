import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import type { RoomFocusConfig, RoomFocusMode } from '../../types/multiplayer';
import {
  COUNTDOWN_PRESETS,
  formatRuleSummary,
  getGuardLabel,
  getGuardLevel,
  GRACE_OPTIONS,
  GROUP_MODE_TABS,
  POMODORO_PRESETS,
} from './groupFocusHelpers';

interface GroupFocusConfigCardProps {
  isOwner: boolean;
  roomConfig: RoomFocusConfig;
  loading: boolean;
  onSaveConfig: (cfg: RoomFocusConfig) => Promise<boolean>;
  onStartGroupFocus: (cfg: RoomFocusConfig) => Promise<void>;
}

export function GroupFocusConfigCard({
  isOwner,
  roomConfig,
  loading,
  onSaveConfig,
  onStartGroupFocus,
}: GroupFocusConfigCardProps) {
  const [mode, setMode] = useState<RoomFocusMode>(roomConfig.mode);
  const [durationDraft, setDurationDraft] = useState<string>(
    String(roomConfig.durationMin > 0 ? roomConfig.durationMin : 25),
  );
  const [strictMode, setStrictMode] = useState<boolean>(roomConfig.strictMode);
  const [forceLock, setForceLock] = useState<boolean>(roomConfig.forceLock);
  const [leaveGraceSec, setLeaveGraceSec] = useState<number>(roomConfig.leaveGraceSec);
  const [taskTitle, setTaskTitle] = useState<string>(roomConfig.taskTitle || '');
  const [savingCfg, setSavingCfg] = useState(false);

  // 仅当远端已保存的全组规则真正变化时同步本地编辑草稿，防止打字时被快照覆盖
  useEffect(() => {
    setMode(roomConfig.mode);
    setDurationDraft(String(roomConfig.durationMin > 0 ? roomConfig.durationMin : 25));
    setStrictMode(roomConfig.strictMode);
    setForceLock(roomConfig.mode === 'stopwatch' ? false : roomConfig.forceLock);
    setLeaveGraceSec(roomConfig.leaveGraceSec);
    setTaskTitle(roomConfig.taskTitle || '');
  }, [
    roomConfig.mode,
    roomConfig.durationMin,
    roomConfig.strictMode,
    roomConfig.forceLock,
    roomConfig.leaveGraceSec,
    roomConfig.taskTitle,
  ]);

  const buildDraftConfig = (): RoomFocusConfig => {
    const parsedMin = Math.round(Number(durationDraft));
    const safeMin =
      mode === 'micro5'
        ? 5
        : mode === 'stopwatch'
          ? 0
          : Math.min(240, Math.max(1, Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : 25));
    const safeForceLock = mode === 'stopwatch' ? false : forceLock;
    const safeStrict = safeForceLock ? true : strictMode;
    return {
      mode,
      durationMin: safeMin,
      strictMode: safeStrict,
      forceLock: safeForceLock,
      leaveGraceSec,
      taskTitle: taskTitle.trim().slice(0, 40),
    };
  };

  const guardLevel = getGuardLevel({ mode, strictMode, forceLock });

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            全组共用专注模式
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isOwner
              ? '队长设定全队统一规则，点开始后全员同步进入同一轮倒计时'
              : '由队长统一设定 · 组内不可私自降级，开始后自动同频进入'}
          </p>
        </div>
      </div>

      {isOwner ? (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
            {GROUP_MODE_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setMode(tab.key);
                  if (tab.key === 'stopwatch') setForceLock(false);
                  if (tab.key === 'micro5') setDurationDraft('5');
                  if (tab.key === 'pomodoro' && (Number(durationDraft) <= 0 || mode === 'micro5')) {
                    setDurationDraft('25');
                  }
                  if (tab.key === 'countdown' && (Number(durationDraft) <= 0 || mode === 'micro5')) {
                    setDurationDraft('45');
                  }
                }}
                className={`rounded-xl py-1.5 text-xs font-semibold transition ${
                  mode === tab.key
                    ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(mode === 'pomodoro' || mode === 'countdown') && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(mode === 'pomodoro' ? POMODORO_PRESETS : COUNTDOWN_PRESETS).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDurationDraft(String(m))}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold tabular-nums transition ${
                    Number(durationDraft) === m
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {m} 分
                </button>
              ))}
              <label className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={durationDraft}
                  onChange={(e) => setDurationDraft(e.target.value)}
                  className="w-11 rounded bg-white px-1 py-0.5 text-center text-xs font-semibold tabular-nums text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
                />
                <span>分</span>
              </label>
            </div>
          )}

          <div className="space-y-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/70">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              全队守护强度
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                ['normal', '普通计时'],
                ['strict', '严格专注'],
                ['lock', '强制锁机'],
              ] as const).map(([key, label]) => {
                const disabled = key === 'lock' && mode === 'stopwatch';
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (key === 'normal') {
                        setStrictMode(false);
                        setForceLock(false);
                      } else if (key === 'strict') {
                        setStrictMode(true);
                        setForceLock(false);
                      } else {
                        setStrictMode(true);
                        setForceLock(true);
                      }
                    }}
                    className={`rounded-xl py-1.5 text-xs font-semibold transition disabled:opacity-40 ${
                      guardLevel === key
                        ? key === 'lock'
                          ? 'bg-violet-600 text-white'
                          : key === 'strict'
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900'
                        : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {mode === 'stopwatch' && (
              <p className="text-[10px] text-slate-400">正计时无固定终点，暂不支持强制锁机</p>
            )}
            {(strictMode || forceLock) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">切屏宽限：</span>
                {GRACE_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setLeaveGraceSec(sec)}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                      leaveGraceSec === sec
                        ? 'bg-blue-700 text-white'
                        : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            )}
          </div>

          <input
            type="text"
            maxLength={40}
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder="本轮共学主题（可选，如：晚自习刷真题）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={savingCfg || loading}
              onClick={async () => {
                setSavingCfg(true);
                await onSaveConfig(buildDraftConfig());
                setSavingCfg(false);
              }}
              className="rounded-2xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
            >
              {savingCfg ? '保存中…' : '保存规则'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void onStartGroupFocus(buildDraftConfig())}
              className="col-span-2 flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-blue-800 to-cyan-700 py-2.5 text-sm font-bold text-white shadow-md hover:brightness-105 disabled:opacity-50"
            >
              <Play className="h-4 w-4 translate-x-0.5" />
              全队同步开始专注
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50/60 p-3.5 dark:border-blue-900/50 dark:bg-blue-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-blue-950 dark:text-sky-200">
              {formatRuleSummary(roomConfig)}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                getGuardLevel(roomConfig) === 'lock'
                  ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300'
                  : getGuardLevel(roomConfig) === 'strict'
                    ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-sky-200'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
              }`}
            >
              {getGuardLabel(roomConfig)}
            </span>
          </div>
          {roomConfig.taskTitle && (
            <p className="text-xs text-slate-700 dark:text-slate-200">
              本轮主题：{roomConfig.taskTitle}
            </p>
          )}
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            等待队长点击「全队同步开始专注」后，你的手机将自动同步倒计时。
          </p>
        </div>
      )}
    </div>
  );
}
