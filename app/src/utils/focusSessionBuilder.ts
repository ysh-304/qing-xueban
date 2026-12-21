import type { ActiveFocusState, FocusFinishDraft, FocusMode, FocusSession } from '../types/models';
import { DEFAULT_LOCK_MOTTO } from '../db/defaults';
import { generateId } from '../db/imageStore';
import { getLocalDateKey } from './dateAndStats';
import { startNativeFocusGuard } from './focusGuard';

const ACTIVE_STORAGE_KEY = 'qxb_active_session';

export function loadPersistedActiveFocus(): ActiveFocusState | null {
  try {
    const raw = localStorage.getItem(ACTIVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveFocusState;
    if (!parsed || !parsed.sessionId || !parsed.mode) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function persistActiveFocus(state: ActiveFocusState | null): void {
  try {
    if (state) localStorage.setItem(ACTIVE_STORAGE_KEY, JSON.stringify(state));
    else localStorage.removeItem(ACTIVE_STORAGE_KEY);
  } catch {
    // 忽略本地存储异常
  }
}

/** 统一拼装并拉起原生专注守护服务，消除恢复与启动两处的重复参数代码 */
export function syncStartNativeGuard(
  state: ActiveFocusState,
  endAtMs: number,
  soundEnabled: boolean,
  vibrateEnabled: boolean,
  pinModeOverride?: 'custom' | 'random',
): void {
  const allowed = state.forceLock ? (state.allowedApps ?? []) : [];
  void startNativeFocusGuard({
    sessionId: state.sessionId,
    taskTitle: state.taskTitle,
    startedAtMs: state.startedAt,
    endAtMs,
    strictMode: state.strictMode,
    forceLock: Boolean(state.forceLock),
    coopLockRequired: Boolean(state.coopLockRequired),
    leaveGraceSec: state.leaveGraceSec,
    lockPin: state.activeLockPin ?? '',
    pinMode: pinModeOverride ?? state.activeLockPinMode ?? 'custom',
    lockMotto: (state.lockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO,
    allowedPackages: allowed.map((a) => a.packageName),
    allowedAppNames: allowed.map((a) => a.appName),
    soundEnabled,
    vibrateEnabled,
  });
}

/** 将当前专注会话转为暂停且已解除强制锁机与联锁的状态 */
export function buildPausedUnlockedState(
  prev: ActiveFocusState,
  now: number = Date.now(),
): ActiveFocusState {
  const extra =
    prev.isRunning && prev.segmentStartedAt ? Math.max(0, now - prev.segmentStartedAt) : 0;
  return {
    ...prev,
    isRunning: false,
    accumulatedMs: prev.accumulatedMs + extra,
    segmentStartedAt: null,
    pauseStartedAt: prev.isRunning ? now : prev.pauseStartedAt,
    lastLeftAppAt: null,
    forceLock: false,
    coopLockRequired: false,
  };
}

/** 从进行中的专注状态构建结算草稿 */
export function buildFinishDraftFromActive(params: {
  current: ActiveFocusState;
  finishedAt: number;
  effectiveSec: number;
  recommendedBreakMin: number;
}): FocusFinishDraft {
  const { current, finishedAt, effectiveSec, recommendedBreakMin } = params;
  return {
    mode: current.mode,
    taskId: current.taskId,
    taskTitle: current.taskTitle,
    subjectId: current.subjectId,
    targetDurationSec: current.targetDurationSec,
    effectiveDurationSec: Math.max(1, effectiveSec),
    startedAt: current.startedAt,
    endedAt: finishedAt,
    pausedTotalSec: Math.round(current.pausedTotalMs / 1000),
    strictMode: current.strictMode,
    distractionCount: current.distractionCount,
    distractionTotalSec: Math.round(current.distractionTotalMs / 1000),
    status: 'completed',
    recommendedBreakMin,
  };
}

/** 从刚完成的 5 分钟微起步构建结算草稿 */
export function buildMicro5FinishDraft(
  micro5: {
    taskId?: string;
    taskTitle: string;
    subjectId: string;
    startedAt: number;
    endedAt: number;
    distractionCount: number;
    distractionTotalSec: number;
    strictMode: boolean;
  },
  recommendedBreakMin: number,
): FocusFinishDraft {
  return {
    mode: 'micro5',
    taskId: micro5.taskId,
    taskTitle: micro5.taskTitle,
    subjectId: micro5.subjectId,
    targetDurationSec: 300,
    effectiveDurationSec: 300,
    startedAt: micro5.startedAt,
    endedAt: micro5.endedAt,
    pausedTotalSec: 0,
    strictMode: micro5.strictMode,
    distractionCount: micro5.distractionCount,
    distractionTotalSec: micro5.distractionTotalSec,
    status: 'completed',
    recommendedBreakMin,
  };
}

export interface BuildFocusSessionInput {
  mode: FocusMode;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  targetDurationSec: number;
  effectiveDurationSec: number;
  startedAt: number;
  endedAt: number;
  pausedTotalSec: number;
  strictMode: boolean;
  distractionCount: number;
  distractionTotalSec: number;
  status: 'completed' | 'abandoned';
  abandonReason?: string;
  reflection?: string;
  proofImageId?: string;
}

/** 统一构造专注记录实体，消除各结束分支中的重复对象拼装 */
export function buildFocusSessionRecord(
  input: BuildFocusSessionInput,
  now: number = Date.now(),
): FocusSession {
  return {
    id: generateId('ses'),
    uuid: generateId('uuid'),
    taskId: input.taskId,
    taskTitleSnapshot: input.taskTitle,
    subjectId: input.subjectId,
    dateKey: getLocalDateKey(new Date(input.startedAt)),
    mode: input.mode,
    targetDurationSec: input.targetDurationSec,
    effectiveDurationSec: input.effectiveDurationSec,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    pausedTotalSec: input.pausedTotalSec,
    strictMode: input.strictMode,
    distractionCount: input.distractionCount,
    distractionTotalSec: input.distractionTotalSec,
    status: input.status,
    abandonReason: input.abandonReason,
    reflection: input.reflection?.trim() || undefined,
    proofImageId: input.proofImageId,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'local',
    peerReviewStatus: 'none',
  };
}
