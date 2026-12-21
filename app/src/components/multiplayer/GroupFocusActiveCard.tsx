import {
  CheckCircle2,
  Clock,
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
import { formatTimerSeconds, getModeLabel } from '../../utils/dateAndStats';
import type { ActiveFocusState } from '../../types/models';
import type { RoomActiveRound, RoomFocusConfig, UnlockRequest } from '../../types/multiplayer';

interface GroupFocusActiveCardProps {
  isOwner: boolean;
  teamName: string;
  roomConfig: RoomFocusConfig;
  activeRound: RoomActiveRound | null;
  activeRoundValid: boolean;
  activeIsRunningFocus: boolean;
  activeFocus: ActiveFocusState | null;
  displaySec: number;
  progress: number;
  coopLockAvailable: boolean;
  pendingUnlockRequest: UnlockRequest | null;
  loading: boolean;
  onOpenImmersive: () => void;
  onJoinRound: () => void;
  onGuardAction: (action: 'pause' | 'finish' | 'abandon') => void;
  onOpenCoopUnlock: () => void;
  onStopGroupFocus: () => Promise<void>;
}

export function GroupFocusActiveCard(props: GroupFocusActiveCardProps) {
  const {
    isOwner,
    teamName,
    roomConfig,
    activeRound,
    activeRoundValid,
    activeIsRunningFocus,
    activeFocus,
    displaySec,
    progress,
    coopLockAvailable,
    pendingUnlockRequest,
    loading,
  } = props;

  const ringRadius = 92;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-700 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Users className="h-3 w-3" />
            {activeRoundValid ? '全队同频专注' : '专注进行中'}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {getModeLabel(activeFocus?.mode ?? activeRound?.mode ?? roomConfig.mode)}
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
            onClick={props.onOpenImmersive}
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

      {isOwner && activeRoundValid && (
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
  );
}
