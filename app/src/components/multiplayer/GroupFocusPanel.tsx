import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Grid2x2Check,
  KeyRound,
  LockKeyhole,
  Maximize2,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  StopCircle,
  Users,
} from 'lucide-react';
import { useFocusClock } from '../../context/FocusContext';
import { computeFocusTiming, formatTimerSeconds, getModeLabel } from '../../utils/dateAndStats';
import { computeGroupRoundTiming } from '../../utils/multiplayerApi';
import { ImmersiveClockModal } from '../focus/ImmersiveClockModal';
import type { ActiveFocusState } from '../../types/models';
import type { RoomActiveRound, RoomFocusConfig, RoomFocusMode, UnlockRequest } from '../../types/multiplayer';

const GROUP_MODE_TABS: Array<{ key: RoomFocusMode; label: string }> = [
  { key: 'pomodoro', label: '番茄钟' },
  { key: 'countdown', label: '倒计时' },
  { key: 'stopwatch', label: '心流' },
  { key: 'micro5', label: '5分起步' },
];
const POMODORO_PRESETS = [25, 45, 50, 60];
const COUNTDOWN_PRESETS = [15, 30, 45, 60, 90, 120];
const GRACE_OPTIONS = [5, 10, 20, 30];

interface GroupFocusPanelProps {
  isOwner: boolean;
  teamName: string;
  roomConfig: RoomFocusConfig;
  activeRound: RoomActiveRound | null;
  serverOffsetMs: number;
  activeFocus: ActiveFocusState | null;
  coopLockAvailable: boolean;
  pendingUnlockRequest: UnlockRequest | null;
  allowedAppsCount: number;
  pinReady: boolean;
  pinMode: 'custom' | 'random';
  loading: boolean;
  onSaveConfig: (cfg: RoomFocusConfig) => Promise<boolean>;
  onStartGroupFocus: (cfg: RoomFocusConfig) => Promise<void>;
  onStopGroupFocus: () => Promise<void>;
  onJoinRound: () => void;
  onGuardAction: (action: 'pause' | 'finish' | 'abandon') => void;
  onOpenAllowedApps: () => void;
  onOpenPinSetup: () => void;
  onOpenCoopUnlock: () => void;
  fallbackMotto: string;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

function getGuardLevel(cfg: Pick<RoomFocusConfig, 'mode' | 'strictMode' | 'forceLock'>): 'normal' | 'strict' | 'lock' {
  if (cfg.mode !== 'stopwatch' && cfg.forceLock) return 'lock';
  if (cfg.strictMode) return 'strict';
  return 'normal';
}

function getGuardLabel(cfg: Pick<RoomFocusConfig, 'mode' | 'strictMode' | 'forceLock' | 'leaveGraceSec'>): string {
  const level = getGuardLevel(cfg);
  if (level === 'lock') return `强制锁机 · 宽限 ${cfg.leaveGraceSec}s`;
  if (level === 'strict') return `严格专注 · 宽限 ${cfg.leaveGraceSec}s`;
  return '普通计时';
}

function formatRuleSummary(cfg: RoomFocusConfig): string {
  const modeText = getModeLabel(cfg.mode);
  const durText = cfg.mode === 'stopwatch' ? '正计时' : `${cfg.durationMin} 分钟`;
  return `${modeText} · ${durText}`;
}

export function GroupFocusPanel(props: GroupFocusPanelProps) {
  const {
    isOwner,
    teamName,
    roomConfig,
    activeRound,
    serverOffsetMs,
    activeFocus,
    coopLockAvailable,
    pendingUnlockRequest,
    allowedAppsCount,
    pinReady,
    pinMode,
    loading,
  } = props;
  const nowMs = useFocusClock();

  const [mode, setMode] = useState<RoomFocusMode>(roomConfig.mode);
  const [durationDraft, setDurationDraft] = useState<string>(
    String(roomConfig.durationMin > 0 ? roomConfig.durationMin : 25),
  );
  const [strictMode, setStrictMode] = useState<boolean>(roomConfig.strictMode);
  const [forceLock, setForceLock] = useState<boolean>(roomConfig.forceLock);
  const [leaveGraceSec, setLeaveGraceSec] = useState<number>(roomConfig.leaveGraceSec);
  const [taskTitle, setTaskTitle] = useState<string>(roomConfig.taskTitle || '');
  const [savingCfg, setSavingCfg] = useState(false);
  const [immersiveOpen, setImmersiveOpen] = useState(false);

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
  const roundTiming = activeRound ? computeGroupRoundTiming(activeRound, nowMs, serverOffsetMs) : null;
  const activeIsRunningFocus = Boolean(activeFocus && activeFocus.phase === 'focus');
  const activeRoundValid = Boolean(activeRound && roundTiming && !roundTiming.isExpired);
  const showActiveView = activeIsRunningFocus || activeRoundValid;

  const personalTiming = activeFocus ? computeFocusTiming(activeFocus, nowMs) : null;
  const displaySec =
    activeIsRunningFocus && activeFocus && personalTiming
      ? activeFocus.targetDurationSec > 0
        ? personalTiming.remainingSec
        : personalTiming.elapsedSec
      : activeRoundValid && activeRound && roundTiming
        ? activeRound.targetDurationSec > 0
          ? roundTiming.remainingSec
          : roundTiming.elapsedSec
        : 0;
  const progress =
    activeIsRunningFocus && activeFocus && personalTiming
      ? personalTiming.progress
      : activeRoundValid && activeRound && roundTiming && activeRound.targetDurationSec > 0
        ? Math.min(1, roundTiming.elapsedSec / activeRound.targetDurationSec)
        : 0.25;

  const ringRadius = 92;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - progress);
  const needPinNotice = Boolean((activeRound?.forceLock ?? roomConfig.forceLock) && !pinReady);

  return (
    <section className="space-y-3.5 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {showActiveView ? (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-700 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <Users className="h-3 w-3" />
                {activeRoundValid ? '全队同频专注' : '专注进行中'}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {getModeLabel((activeFocus?.mode ?? activeRound?.mode ?? roomConfig.mode))}
              </span>
              {(activeFocus?.forceLock || activeRound?.forceLock) ? (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                  <LockKeyhole className="h-3 w-3" />
                  强制锁机
                </span>
              ) : (activeFocus?.strictMode || activeRound?.strictMode) ? (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  严格专注
                </span>
              ) : null}
            </div>
            {activeIsRunningFocus && (
              <button
                type="button"
                onClick={() => setImmersiveOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <Maximize2 className="h-3 w-3" />
                桌钟
              </button>
            )}
          </div>

          <div className="relative mx-auto flex h-[212px] w-[212px] items-center justify-center">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 212 212">
              <defs>
                <linearGradient id="qxbGroupTimerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#1E3A8A" />
                  <stop offset="100%" stopColor="#0891B2" />
                </linearGradient>
              </defs>
              <circle
                cx="106"
                cy="106"
                r={ringRadius}
                fill="none"
                strokeWidth="10"
                className="stroke-slate-100 dark:stroke-slate-800"
              />
              <circle
                cx="106"
                cy="106"
                r={ringRadius}
                fill="none"
                stroke="url(#qxbGroupTimerGrad)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-linear"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
              <div className="tabular-nums text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
                {formatTimerSeconds(displaySec)}
              </div>
              <div className="mt-1.5 max-w-[150px] truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {activeIsRunningFocus && activeFocus
                  ? activeFocus.isRunning
                    ? activeFocus.taskTitle
                    : '已暂停 · 点击继续'
                  : (activeRound?.taskTitle || `${teamName} · 同频专注`)}
              </div>
              <div className="mt-1 text-[10px] text-slate-400 tabular-nums">
                宽限 {activeFocus?.leaveGraceSec ?? activeRound?.leaveGraceSec ?? roomConfig.leaveGraceSec}s
                {activeIsRunningFocus && activeFocus?.strictMode ? ` · 分心 ${activeFocus.distractionCount}` : ''}
              </div>
            </div>
          </div>

          {activeIsRunningFocus && activeFocus ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => props.onGuardAction('abandon')}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:text-orange-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                title={activeFocus.forceLock ? '需验证密码放弃' : '放弃本次'}
              >
                <Square className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => props.onGuardAction('pause')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-blue-700 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800"
              >
                {activeFocus.isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
                {activeFocus.isRunning ? (activeFocus.forceLock ? '密码暂停' : '暂停') : '继续专注'}
              </button>
              <button
                type="button"
                onClick={() => props.onGuardAction('finish')}
                className="flex h-11 shrink-0 items-center justify-center gap-1 rounded-2xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                结算
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={props.onJoinRound}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-800 to-cyan-700 py-3 text-sm font-bold text-white shadow-md hover:brightness-105"
            >
              <Play className="h-4 w-4 translate-x-0.5" />
              {activeRound && activeRound.targetDurationSec > 0
                ? `一键加入本轮（同步剩余 ${formatTimerSeconds(displaySec)}）`
                : '一键加入心流同频专注'}
            </button>
          )}

          {activeIsRunningFocus && activeFocus?.coopLockRequired && coopLockAvailable && (
            <div
              onClick={props.onOpenCoopUnlock}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                {pendingUnlockRequest ? (
                  <>
                    <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span className="truncate">等待「{pendingUnlockRequest.targetNickname}」输密码协助解锁…</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span className="truncate">双人联锁生效中：提前退出需你 + 1 名队友验证</span>
                  </>
                )}
              </span>
              <span className="shrink-0 font-bold text-amber-700 dark:text-amber-300">
                {pendingUnlockRequest ? '查看' : '解锁'}
              </span>
            </div>
          )}

          {isOwner && activeRoundValid && !(activeRound?.forceLock && coopLockAvailable) && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void props.onStopGroupFocus()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
            >
              <StopCircle className="h-3.5 w-3.5" />
              结束本轮全队专注
            </button>
          )}
        </div>
      ) : (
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
                    await props.onSaveConfig(buildDraftConfig());
                    setSavingCfg(false);
                  }}
                  className="rounded-2xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
                >
                  {savingCfg ? '保存中…' : '保存规则'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void props.onStartGroupFocus(buildDraftConfig())}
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
      )}

      {/* 个人本机专属工具栏（白名单 App 与纯数字密码各自保存在本地） */}
      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={props.onOpenAllowedApps}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
        >
          <Grid2x2Check className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
          我的白名单 ({allowedAppsCount})
        </button>
        <button
          type="button"
          onClick={props.onOpenPinSetup}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold ${
            needPinNotice
              ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/60 dark:text-amber-300'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          {pinMode === 'random'
            ? '锁机口令：随机'
            : pinReady
              ? '个人密码：已设'
              : '请先设锁机密码'}
        </button>
      </div>

      <ImmersiveClockModal
        open={immersiveOpen && Boolean(activeIsRunningFocus && activeFocus)}
        active={activeFocus}
        displaySec={displaySec}
        progress={progress}
        fallbackMotto={props.fallbackMotto}
        onClose={() => setImmersiveOpen(false)}
        onTogglePause={() => props.onGuardAction('pause')}
        onLaunchAllowedApp={props.onLaunchAllowedApp}
      />
    </section>
  );
}
