import type { ActiveFocusState, FocusMode, FocusSession } from '../types/models';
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
