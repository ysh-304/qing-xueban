import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type {
  ActiveFocusState,
  FocusFinishDraft,
  FocusMode,
} from '../types/models';
import { deleteProofImage, generateId } from '../db/imageStore';
import { DEFAULT_LOCK_MOTTO } from '../db/defaults';
import { playFocusChime, triggerHaptic } from '../utils/feedback';
import { subscribeAppActive } from '../utils/appLifecycle';
import {
  buildFocusSessionRecord,
  loadPersistedActiveFocus,
  persistActiveFocus,
  syncStartNativeGuard,
} from '../utils/focusSessionBuilder';
import { computeFocusTiming, computeRecommendedBreakMin } from '../utils/dateAndStats';
import {
  consumeNativeGuardStats,
  generateRandomPin,
  isNativeFocusGuardRunning,
  pauseNativeFocusGuard,
  resumeNativeFocusGuard,
  stopNativeFocusGuard,
  updateNativeCoopLockState,
} from '../utils/focusGuard';
import { useAppData } from './AppDataContext';

interface StartFocusOptions {
  mode: FocusMode;
  targetDurationSec: number;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  strictMode?: boolean;
  forceLock?: boolean;
  coopLockRequired?: boolean;
  leaveGraceSec?: number;
  groupRoundId?: string;
  navigateToFocus?: boolean;
  sourceMicroStep?: string;
}

interface Micro5SuccessState {
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  startedAt: number;
  endedAt: number;
  distractionCount: number;
  distractionTotalSec: number;
  strictMode: boolean;
  forceLock?: boolean;
}

export interface GuardedActionRequest {
  action: 'pause' | 'finish' | 'abandon';
  seq: number;
}

interface FocusContextValue {
  active: ActiveFocusState | null;
  pendingFinishDraft: FocusFinishDraft | null;
  pendingMicro5: Micro5SuccessState | null;
  abandonModalOpen: boolean;
  coopUnlockTriggerSeq: number;
  guardedActionRequest: GuardedActionRequest | null;
  requestGuardedAction: (action: 'pause' | 'finish' | 'abandon') => void;
  clearGuardedActionRequest: () => void;
  clearCoopUnlockTrigger: () => void;
  setActiveCoopLockRequired: (required: boolean) => void;
  unlockActiveByApproval: () => void;
  exitGroupLockOnRoomEnded: () => void;
  openAbandonModal: () => void;
  closeAbandonModal: () => void;
  startFocus: (opts: StartFocusOptions) => boolean;
  togglePause: () => void;
  finishNow: () => void;
  confirmAbandon: (reason: string) => Promise<void>;
  dismissFinishDraft: (orphanImageId?: string) => Promise<void>;
  commitFinishDraft: (payload: {
    reflection: string;
    proofImageId?: string;
    markTaskCompleted: boolean;
  }) => Promise<void>;
  upgradeMicro5ToFormal: (mode: 'pomodoro' | 'stopwatch', targetMinutes?: number) => void;
  settleMicro5Only: () => void;
  startBreakAfterSession: (minutes: number) => void;
}

const FocusContext = createContext<FocusContextValue | null>(null);
const FocusClockContext = createContext<number>(0);

export function FocusProvider({ children }: { children: React.ReactNode }) {
  const { settings, setActiveTab, saveSession, toggleTaskComplete, tasks, toast } =
    useAppData();

  const [active, setActive] = useState<ActiveFocusState | null>(() => loadPersistedActiveFocus());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [pendingFinishDraft, setPendingFinishDraft] = useState<FocusFinishDraft | null>(null);
  const [pendingMicro5, setPendingMicro5] = useState<Micro5SuccessState | null>(null);
  const [abandonModalOpen, setAbandonModalOpen] = useState(false);
  const [coopUnlockTriggerSeq, setCoopUnlockTriggerSeq] = useState(0);
  const [guardedActionRequest, setGuardedActionRequest] = useState<GuardedActionRequest | null>(null);

  const activeRef = useRef<ActiveFocusState | null>(active);
  const lastEventAtRef = useRef<number>(0);
  const completedGuardRef = useRef<string | null>(null);
  const committingRef = useRef(false);
  const guardSeqRef = useRef(0);
  const webLeaveTimerRef = useRef<number | null>(null);
  const pomodoroRoundRef = useRef<number>(0);

  useEffect(() => {
    activeRef.current = active;
    persistActiveFocus(active);
  }, [active]);

  const handleSessionCompleted = useCallback(
    (current: ActiveFocusState, finishedAt: number) => {
      if (completedGuardRef.current === current.sessionId) return;
      completedGuardRef.current = current.sessionId;
      if (webLeaveTimerRef.current !== null) {
        window.clearTimeout(webLeaveTimerRef.current);
        webLeaveTimerRef.current = null;
      }
      void stopNativeFocusGuard();
      playFocusChime(settings.soundEnabled);
      triggerHaptic(settings.vibrateEnabled, [120, 80, 120]);

      if (current.phase === 'break') {
        setActive(null);
        toast('休息结束，随时可以开启下一轮专注', 'success');
        return;
      }

      const timing = computeFocusTiming(current, finishedAt);
      const effectiveSec =
        current.targetDurationSec > 0
          ? Math.max(timing.elapsedSec, current.isRunning ? Math.min(current.targetDurationSec, timing.elapsedSec) : timing.elapsedSec)
          : timing.elapsedSec;

      setActive(null);

      if (current.mode === 'micro5' && timing.isTimeUp) {
        setPendingMicro5({
          taskId: current.taskId,
          taskTitle: current.taskTitle,
          subjectId: current.subjectId,
          startedAt: current.startedAt,
          endedAt: finishedAt,
          distractionCount: current.distractionCount,
          distractionTotalSec: Math.round(current.distractionTotalMs / 1000),
          strictMode: current.strictMode,
          forceLock: current.forceLock,
        });
        return;
      }

      let completedRound = current.completedPomodoroRound;
      if (current.mode === 'pomodoro' && timing.isTimeUp) {
        pomodoroRoundRef.current += 1;
        completedRound = pomodoroRoundRef.current;
      }
      const recommendedBreakMin = computeRecommendedBreakMin({
        mode: current.mode,
        targetDurationSec: current.targetDurationSec,
        completedPomodoroRound: completedRound,
        shortBreakMin: settings.pomodoroShortBreakMin,
        longBreakMin: settings.pomodoroLongBreakMin,
      });

      setPendingFinishDraft({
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
      });
    },
    [
      settings.soundEnabled,
      settings.vibrateEnabled,
      settings.pomodoroShortBreakMin,
      settings.pomodoroLongBreakMin,
      toast,
    ],
  );

  // 冷启动恢复运行中会话时，自动核查并补拉起原生守护/计时通知服务
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!active || !active.isRunning) return;
    if (!active.strictMode && !active.forceLock && active.targetDurationSec <= 0) return;

    const now = Date.now();
    const timing = computeFocusTiming(active, now);
    if (active.targetDurationSec > 0 && timing.isTimeUp) return;

    void isNativeFocusGuardRunning(active.sessionId).then((running) => {
      if (running) return;
      const latest = activeRef.current;
      if (!latest || latest.sessionId !== active.sessionId || !latest.isRunning) return;
      const endAtMs =
        latest.targetDurationSec > 0 ? Date.now() + Math.max(1, timing.remainingSec) * 1000 : 0;
      syncStartNativeGuard(latest, endAtMs, settings.soundEnabled, settings.vibrateEnabled);
    });
  }, [active?.sessionId, active?.isRunning, settings.soundEnabled, settings.vibrateEnabled]);

  // 高频刷新 UI 显示（仅驱动渲染，真实时间始终由系统时间戳算出）
  useEffect(() => {
    if (!active || !active.isRunning) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const cur = activeRef.current;
      if (!cur || !cur.isRunning || cur.targetDurationSec <= 0) return;
      const timing = computeFocusTiming(cur, now);
      if (timing.isTimeUp) {
        handleSessionCompleted(cur, now);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [active?.sessionId, active?.isRunning, handleSessionCompleted]);

  // 双通道监听切屏/退后台（合并防抖避免 Web 与 Capacitor 重复记分心）
  useEffect(() => {
    const handleVisibility = (isVisible: boolean) => {
      const now = Date.now();
      if (now - lastEventAtRef.current < 400) return;
      lastEventAtRef.current = now;

      const cur = activeRef.current;
      if (!cur || !cur.isRunning || cur.phase !== 'focus') return;

      if (!isVisible) {
        if (cur.lastLeftAppAt === null) {
          setActive((prev) => (prev ? { ...prev, lastLeftAppAt: now } : null));
        }
        // Web 浏览器端实时定时响铃提醒（原生安卓端由 FocusGuardService 后台负责）
        if (!Capacitor.isNativePlatform() && cur.strictMode) {
          if (webLeaveTimerRef.current !== null) window.clearTimeout(webLeaveTimerRef.current);
          const graceMs = Math.max(5, cur.leaveGraceSec) * 1000;
          webLeaveTimerRef.current = window.setTimeout(() => {
            const latest = activeRef.current;
            if (!latest || !latest.isRunning || latest.phase !== 'focus' || !document.hidden) return;
            playFocusChime(settings.soundEnabled);
            triggerHaptic(settings.vibrateEnabled, [180, 90, 180]);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification('轻学伴 · 分心预警', {
                  body: `已离开「${latest.taskTitle}」超过 ${latest.leaveGraceSec} 秒，快回来吧！`,
                });
              } catch {}
            }
          }, graceMs);
        }
      } else {
        if (webLeaveTimerRef.current !== null) {
          window.clearTimeout(webLeaveTimerRef.current);
          webLeaveTimerRef.current = null;
        }
        setNowMs(now);
        const timing = computeFocusTiming(cur, now);
        if (cur.targetDurationSec > 0 && timing.isTimeUp) {
          handleSessionCompleted(cur, now);
          return;
        }

        // 原生安卓端同步 FocusGuardService 统计与密码提前解锁状态
        if (Capacitor.isNativePlatform()) {
          void consumeNativeGuardStats().then((stats) => {
            if (!stats || stats.sessionId !== cur.sessionId) return;
            const hasNewDistraction = stats.distractionCount > cur.distractionCount;
            if (stats.coopUnlockRequested) {
              setActive((prev) =>
                prev && prev.sessionId === cur.sessionId
                  ? {
                      ...prev,
                      lastLeftAppAt: null,
                      distractionCount: Math.max(prev.distractionCount, stats.distractionCount),
                      distractionTotalMs: Math.max(prev.distractionTotalMs, stats.distractionTotalMs),
                    }
                  : prev,
              );
              setActiveTab('focus');
              setCoopUnlockTriggerSeq((n) => n + 1);
              toast('共学双人联锁中，请选择 1 位队友并输入双方密码解锁', 'info');
              return;
            }
            if (stats.unlockedEarlyByPin && !cur.coopLockRequired) {
              setActive((prev) =>
                prev && prev.sessionId === cur.sessionId
                  ? {
                      ...prev,
                      lastLeftAppAt: null,
                      distractionCount: Math.max(prev.distractionCount, stats.distractionCount),
                      distractionTotalMs: Math.max(prev.distractionTotalMs, stats.distractionTotalMs),
                    }
                  : prev,
              );
              setAbandonModalOpen(true);
              toast('已通过数字密码提前解除锁机，请选择结束原因', 'info');
              return;
            }
            if (hasNewDistraction) {
              toast(`刚才离开专注已触发预警（累计 ${stats.distractionCount} 次分心）`, 'warning');
              setActive((prev) =>
                prev && prev.sessionId === cur.sessionId
                  ? {
                      ...prev,
                      lastLeftAppAt: null,
                      distractionCount: Math.max(prev.distractionCount, stats.distractionCount),
                      distractionTotalMs: Math.max(prev.distractionTotalMs, stats.distractionTotalMs),
                    }
                  : prev,
              );
              return;
            }
            setActive((prev) => (prev ? { ...prev, lastLeftAppAt: null } : null));
          });
          return;
        }

        if (cur.lastLeftAppAt !== null) {
          const leftMs = Math.max(0, now - cur.lastLeftAppAt);
          const graceMs = Math.max(5, cur.leaveGraceSec) * 1000;
          if (cur.strictMode && leftMs >= graceMs) {
            triggerHaptic(settings.vibrateEnabled, [120, 70, 120]);
            toast(`离开专注 ${Math.round(leftMs / 1000)} 秒，已记录 1 次分心`, 'warning');
            setActive((prev) =>
              prev
                ? {
                    ...prev,
                    lastLeftAppAt: null,
                    distractionCount: prev.distractionCount + 1,
                    distractionTotalMs: prev.distractionTotalMs + leftMs,
                  }
                : null,
            );
          } else {
            setActive((prev) => (prev ? { ...prev, lastLeftAppAt: null } : null));
          }
        }
      }
    };

    const unsub = subscribeAppActive(
      () => handleVisibility(true),
      () => handleVisibility(false),
    );

    return () => {
      unsub();
      if (webLeaveTimerRef.current !== null) {
        window.clearTimeout(webLeaveTimerRef.current);
      }
    };
  }, [handleSessionCompleted, setActiveTab, settings.soundEnabled, settings.vibrateEnabled, toast]);

  const startFocus = useCallback(
    (opts: StartFocusOptions): boolean => {
      const existing = activeRef.current;
      if (existing) {
        if (existing.forceLock && existing.phase === 'focus') {
          toast('强制锁机专注进行中，请先完成或解锁当前会话', 'warning');
          setActiveTab('focus');
          return false;
        }
        if (existing.phase === 'focus') {
          toast('当前已有进行中的专注，请先暂停或结算', 'info');
          setActiveTab('focus');
          return false;
        }
      }
      const now = Date.now();
      completedGuardRef.current = null;
      const requestedForceLock = opts.forceLock ?? Boolean(settings.forceLockDefault);
      const canForceLock = Boolean(requestedForceLock && opts.targetDurationSec > 0);
      if (requestedForceLock && opts.targetDurationSec <= 0) {
        toast('正计时模式暂不锁机，已保留强制锁机记忆供下次定时专注使用', 'warning');
      }
      const pinMode: 'custom' | 'random' = settings.focusLockPinMode ?? 'custom';
      const activeLockPin = canForceLock
        ? pinMode === 'random'
          ? generateRandomPin(6)
          : settings.focusLockPin || generateRandomPin(6)
        : '';
      const strictEnabled = Boolean(canForceLock || (opts.strictMode ?? settings.strictModeDefault));
      const effectiveLockMotto = (settings.focusLockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO;
      const effectiveAllowedApps = canForceLock ? (settings.focusAllowedApps ?? []) : [];
      const sessionId = generateId('ses');
      const taskTitle = opts.taskTitle.trim() || '自由专注';

      const effectiveLeaveGraceSec =
        opts.leaveGraceSec !== undefined
          ? Math.min(60, Math.max(5, Math.round(opts.leaveGraceSec)))
          : settings.leaveGraceSec;
      const next: ActiveFocusState = {
        sessionId,
        phase: 'focus',
        mode: opts.mode,
        taskId: opts.taskId,
        taskTitle,
        subjectId: opts.subjectId || 'other',
        targetDurationSec: opts.targetDurationSec,
        startedAt: now,
        segmentStartedAt: now,
        accumulatedMs: 0,
        pausedTotalMs: 0,
        pauseStartedAt: null,
        strictMode: strictEnabled,
        forceLock: canForceLock,
        coopLockRequired: Boolean(canForceLock && opts.coopLockRequired),
        groupRoundId: opts.groupRoundId,
        activeLockPin: canForceLock ? activeLockPin : undefined,
        activeLockPinMode: canForceLock ? pinMode : undefined,
        lockMotto: effectiveLockMotto,
        allowedApps: effectiveAllowedApps,
        leaveGraceSec: effectiveLeaveGraceSec,
        distractionCount: 0,
        distractionTotalMs: 0,
        lastLeftAppAt: null,
        isRunning: true,
        completedPomodoroRound: 0,
        sourceMicroStep: opts.sourceMicroStep,
      };
      setNowMs(now);
      setActive(next);
      if (opts.navigateToFocus !== false) {
        setActiveTab('focus');
      }
      if (strictEnabled || canForceLock || opts.targetDurationSec > 0) {
        syncStartNativeGuard(
          next,
          opts.targetDurationSec > 0 ? now + opts.targetDurationSec * 1000 : 0,
          settings.soundEnabled,
          settings.vibrateEnabled,
          pinMode === 'custom' && !settings.focusLockPin ? 'random' : pinMode,
        );
      }
      triggerHaptic(settings.vibrateEnabled, 35);
      return true;
    },
    [
      settings.strictModeDefault,
      settings.forceLockDefault,
      settings.focusLockMotto,
      settings.focusAllowedApps,
      settings.leaveGraceSec,
      settings.focusLockPinMode,
      settings.focusLockPin,
      settings.soundEnabled,
      settings.vibrateEnabled,
      setActiveTab,
      toast,
    ],
  );

  const startBreakAfterSession = useCallback(
    (minutes: number) => {
      const now = Date.now();
      completedGuardRef.current = null;
      setPendingFinishDraft(null);
      const safeMin = Math.max(1, minutes);
      const breakState: ActiveFocusState = {
        sessionId: generateId('brk'),
        phase: 'break',
        mode: 'pomodoro',
        taskTitle: '短暂休息',
        subjectId: 'other',
        targetDurationSec: safeMin * 60,
        startedAt: now,
        segmentStartedAt: now,
        accumulatedMs: 0,
        pausedTotalMs: 0,
        pauseStartedAt: null,
        strictMode: false,
        forceLock: false,
        leaveGraceSec: 60,
        distractionCount: 0,
        distractionTotalMs: 0,
        lastLeftAppAt: null,
        isRunning: true,
        completedPomodoroRound: pomodoroRoundRef.current,
      };
      setNowMs(now);
      setActive(breakState);
      syncStartNativeGuard(
        breakState,
        now + safeMin * 60 * 1000,
        settings.soundEnabled,
        settings.vibrateEnabled,
      );
      setActiveTab('focus');
    },
    [setActiveTab, settings.soundEnabled, settings.vibrateEnabled],
  );

  const togglePause = useCallback(() => {
    const now = Date.now();
    setNowMs(now);
    setActive((prev) => {
      if (!prev) return null;
      if (prev.isRunning) {
        void pauseNativeFocusGuard();
        const extra = prev.segmentStartedAt ? Math.max(0, now - prev.segmentStartedAt) : 0;
        return {
          ...prev,
          isRunning: false,
          accumulatedMs: prev.accumulatedMs + extra,
          segmentStartedAt: null,
          pauseStartedAt: now,
          lastLeftAppAt: null,
        };
      }
      const pausedExtra = prev.pauseStartedAt ? Math.max(0, now - prev.pauseStartedAt) : 0;
      const remainMs =
        prev.targetDurationSec > 0
          ? Math.max(0, prev.targetDurationSec * 1000 - prev.accumulatedMs)
          : 0;
      void resumeNativeFocusGuard(remainMs > 0 ? now + remainMs : 0);
      return {
        ...prev,
        isRunning: true,
        segmentStartedAt: now,
        pauseStartedAt: null,
        pausedTotalMs: prev.pausedTotalMs + pausedExtra,
      };
    });
  }, []);

  const finishNow = useCallback(() => {
    const cur = activeRef.current;
    if (!cur) return;
    const now = Date.now();
    if (cur.phase === 'break') {
      void stopNativeFocusGuard();
      setActive(null);
      return;
    }
    const timing = computeFocusTiming(cur, now);
    if (timing.elapsedSec < 10) {
      setAbandonModalOpen(true);
      return;
    }
    handleSessionCompleted(cur, now);
  }, [handleSessionCompleted]);

  const confirmAbandon = useCallback(
    async (reason: string) => {
      const cur = activeRef.current;
      setAbandonModalOpen(false);
      void stopNativeFocusGuard();
      if (!cur) return;
      const now = Date.now();
      const timing = computeFocusTiming(cur, now);
      setActive(null);

      if (cur.phase === 'focus' && timing.elapsedSec >= 10) {
        await saveSession(
          buildFocusSessionRecord(
            {
              mode: cur.mode,
              taskId: cur.taskId,
              taskTitle: cur.taskTitle,
              subjectId: cur.subjectId,
              targetDurationSec: cur.targetDurationSec,
              effectiveDurationSec: timing.elapsedSec,
              startedAt: cur.startedAt,
              endedAt: now,
              pausedTotalSec: Math.round(cur.pausedTotalMs / 1000),
              strictMode: cur.strictMode,
              distractionCount: cur.distractionCount,
              distractionTotalSec: Math.round(cur.distractionTotalMs / 1000),
              status: 'abandoned',
              abandonReason: reason,
            },
            now,
          ),
        );
        toast('已记录本次专注（未计入已完成统计）', 'info');
      } else {
        toast('已取消本次专注', 'info');
      }
    },
    [saveSession, toast],
  );

  const dismissFinishDraft = useCallback(
    async (orphanImageId?: string) => {
      const draft = pendingFinishDraft;
      setPendingFinishDraft(null);
      if (orphanImageId) {
        await deleteProofImage(orphanImageId).catch(() => {});
      }
      if (!draft) return;
      await saveSession(buildFocusSessionRecord(draft));
      toast('专注记录已自动保存', 'success');
    },
    [pendingFinishDraft, saveSession, toast],
  );

  const commitFinishDraft = useCallback(
    async (payload: { reflection: string; proofImageId?: string; markTaskCompleted: boolean }) => {
      const draft = pendingFinishDraft;
      if (!draft || committingRef.current) return;
      committingRef.current = true;
      setPendingFinishDraft(null);
      try {
        await saveSession(
          buildFocusSessionRecord({
            ...draft,
            reflection: payload.reflection,
            proofImageId: payload.proofImageId,
          }),
        );
        if (payload.markTaskCompleted && draft.taskId) {
          const target = tasks.find((t) => t.id === draft.taskId);
          if (target && !target.completed) {
            await toggleTaskComplete(draft.taskId);
          }
        }
        toast('太棒了！本次专注已留痕保存', 'success');
      } catch (err) {
        setPendingFinishDraft(draft);
        toast(err instanceof Error ? err.message : '保存失败，请重试', 'warning');
      } finally {
        committingRef.current = false;
      }
    },
    [pendingFinishDraft, saveSession, tasks, toggleTaskComplete, toast],
  );

  const settleMicro5Only = useCallback(() => {
    const m = pendingMicro5;
    if (!m) return;
    setPendingMicro5(null);
    setPendingFinishDraft({
      mode: 'micro5',
      taskId: m.taskId,
      taskTitle: m.taskTitle,
      subjectId: m.subjectId,
      targetDurationSec: 300,
      effectiveDurationSec: 300,
      startedAt: m.startedAt,
      endedAt: m.endedAt,
      pausedTotalSec: 0,
      strictMode: m.strictMode,
      distractionCount: m.distractionCount,
      distractionTotalSec: m.distractionTotalSec,
      status: 'completed',
      recommendedBreakMin: settings.pomodoroShortBreakMin,
    });
  }, [pendingMicro5, settings.pomodoroShortBreakMin]);

  const upgradeMicro5ToFormal = useCallback(
    (mode: 'pomodoro' | 'stopwatch', targetMinutes?: number) => {
      const m = pendingMicro5;
      if (!m) return;
      setPendingMicro5(null);
      // 先把刚完成的 5 分钟悄悄记下来，确保每一分钟都算数
      void saveSession(
        buildFocusSessionRecord({
          mode: 'micro5',
          taskId: m.taskId,
          taskTitle: `${m.taskTitle}（5分钟起步）`,
          subjectId: m.subjectId,
          targetDurationSec: 300,
          effectiveDurationSec: 300,
          startedAt: m.startedAt,
          endedAt: m.endedAt,
          pausedTotalSec: 0,
          strictMode: m.strictMode,
          distractionCount: m.distractionCount,
          distractionTotalSec: m.distractionTotalSec,
          status: 'completed',
          reflection: '通过 5 分钟微起步顺利进入状态',
        }),
      );
      startFocus({
        mode,
        targetDurationSec: mode === 'pomodoro' ? (targetMinutes ?? settings.pomodoroFocusMin) * 60 : 0,
        taskId: m.taskId,
        taskTitle: m.taskTitle,
        subjectId: m.subjectId,
        strictMode: m.strictMode,
        forceLock: m.forceLock ?? Boolean(settings.forceLockDefault),
      });
      toast('已先为你记下 5 分钟，乘胜追击！', 'success');
    },
    [pendingMicro5, saveSession, settings.pomodoroFocusMin, settings.forceLockDefault, startFocus, toast],
  );

  const clearCoopUnlockTrigger = useCallback(() => setCoopUnlockTriggerSeq(0), []);

  const requestGuardedAction = useCallback(
    (action: 'pause' | 'finish' | 'abandon') => {
      guardSeqRef.current += 1;
      setGuardedActionRequest({ action, seq: guardSeqRef.current });
      setActiveTab('focus');
    },
    [setActiveTab],
  );

  const clearGuardedActionRequest = useCallback(() => setGuardedActionRequest(null), []);

  const setActiveCoopLockRequired = useCallback((required: boolean) => {
    setActive((prev) => {
      if (!prev || Boolean(prev.coopLockRequired) === required) return prev;
      void updateNativeCoopLockState(required);
      return { ...prev, coopLockRequired: required };
    });
  }, []);

  // 队友批准 abandon 后立即停用原生守护并解除锁定，防止用户在放弃原因弹窗误点取消造成审批白费
  const unlockActiveByApproval = useCallback(() => {
    void stopNativeFocusGuard();
    const now = Date.now();
    setActive((prev) => {
      if (!prev) return null;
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
    });
  }, []);

  // 关房、被踢、双人退房获批或房主结束全队轮次时，立即停守护并妥善收尾当前会话
  const exitGroupLockOnRoomEnded = useCallback(() => {
    void stopNativeFocusGuard();
    const cur = activeRef.current;
    if (!cur) return;
    const now = Date.now();
    if (cur.groupRoundId && cur.phase === 'focus') {
      const timing = computeFocusTiming(cur, now);
      if (timing.elapsedSec >= 10) {
        handleSessionCompleted(cur, now);
      } else {
        setActive(null);
      }
      return;
    }
    if (cur.coopLockRequired || cur.forceLock) {
      setActive((prev) => {
        if (!prev) return null;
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
      });
    }
  }, [handleSessionCompleted]);

  const openAbandonModal = useCallback(() => setAbandonModalOpen(true), []);
  const closeAbandonModal = useCallback(() => setAbandonModalOpen(false), []);

  const value = useMemo<FocusContextValue>(
    () => ({
      active,
      pendingFinishDraft,
      pendingMicro5,
      abandonModalOpen,
      coopUnlockTriggerSeq,
      guardedActionRequest,
      requestGuardedAction,
      clearGuardedActionRequest,
      clearCoopUnlockTrigger,
      setActiveCoopLockRequired,
      unlockActiveByApproval,
      exitGroupLockOnRoomEnded,
      openAbandonModal,
      closeAbandonModal,
      startFocus,
      togglePause,
      finishNow,
      confirmAbandon,
      dismissFinishDraft,
      commitFinishDraft,
      upgradeMicro5ToFormal,
      settleMicro5Only,
      startBreakAfterSession,
    }),
    [
      active,
      pendingFinishDraft,
      pendingMicro5,
      abandonModalOpen,
      coopUnlockTriggerSeq,
      guardedActionRequest,
      requestGuardedAction,
      clearGuardedActionRequest,
      clearCoopUnlockTrigger,
      setActiveCoopLockRequired,
      unlockActiveByApproval,
      exitGroupLockOnRoomEnded,
      openAbandonModal,
      closeAbandonModal,
      startFocus,
      togglePause,
      finishNow,
      confirmAbandon,
      dismissFinishDraft,
      commitFinishDraft,
      upgradeMicro5ToFormal,
      settleMicro5Only,
      startBreakAfterSession,
    ],
  );

  return (
    <FocusContext.Provider value={value}>
      <FocusClockContext.Provider value={nowMs}>{children}</FocusClockContext.Provider>
    </FocusContext.Provider>
  );
}

export function useFocus(): FocusContextValue {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error('useFocus 必须在 FocusProvider 内使用');
  return ctx;
}

/** 仅订阅高频计时时钟（500ms），避免无关页面 2Hz 重渲染 */
export function useFocusClock(): number {
  return useContext(FocusClockContext);
}
