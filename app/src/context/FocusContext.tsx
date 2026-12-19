import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type {
  ActiveFocusState,
  FocusFinishDraft,
  FocusMode,
  FocusSession,
  WhiteNoiseType,
} from '../types/models';
import { generateId } from '../db/imageStore';
import { triggerHaptic, whiteNoiseEngine } from '../audio/whiteNoise';
import { computeFocusTiming, getLocalDateKey } from '../utils/dateAndStats';
import {
  consumeNativeGuardStats,
  generateRandomPin,
  pauseNativeFocusGuard,
  resumeNativeFocusGuard,
  startNativeFocusGuard,
  stopNativeFocusGuard,
} from '../utils/focusGuard';
import { useAppData } from './AppDataContext';

const ACTIVE_STORAGE_KEY = 'qxb_active_session';

interface StartFocusOptions {
  mode: FocusMode;
  targetDurationSec: number;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  strictMode?: boolean;
  forceLock?: boolean;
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
}

interface FocusContextValue {
  active: ActiveFocusState | null;
  nowMs: number;
  whiteNoise: WhiteNoiseType;
  whiteNoiseVolume: number;
  setWhiteNoise: (type: WhiteNoiseType) => void;
  setWhiteNoiseVolume: (vol: number) => void;
  pendingFinishDraft: FocusFinishDraft | null;
  pendingMicro5: Micro5SuccessState | null;
  abandonModalOpen: boolean;
  openAbandonModal: () => void;
  closeAbandonModal: () => void;
  startFocus: (opts: StartFocusOptions) => void;
  togglePause: () => void;
  finishNow: () => void;
  confirmAbandon: (reason: string) => Promise<void>;
  dismissFinishDraft: () => void;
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

function loadPersistedActive(): ActiveFocusState | null {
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

function persistActive(state: ActiveFocusState | null): void {
  try {
    if (state) localStorage.setItem(ACTIVE_STORAGE_KEY, JSON.stringify(state));
    else localStorage.removeItem(ACTIVE_STORAGE_KEY);
  } catch {
    // 忽略本地存储异常
  }
}

export function FocusProvider({ children }: { children: React.ReactNode }) {
  const { settings, setActiveTab, saveSession, toggleTaskComplete, tasks, toast, updateSettings } =
    useAppData();

  const [active, setActive] = useState<ActiveFocusState | null>(() => loadPersistedActive());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [whiteNoise, setWhiteNoiseState] = useState<WhiteNoiseType>(settings.defaultWhiteNoise);
  const [whiteNoiseVolume, setWhiteNoiseVolumeState] = useState<number>(settings.whiteNoiseVolume);
  const [pendingFinishDraft, setPendingFinishDraft] = useState<FocusFinishDraft | null>(null);
  const [pendingMicro5, setPendingMicro5] = useState<Micro5SuccessState | null>(null);
  const [abandonModalOpen, setAbandonModalOpen] = useState(false);

  const activeRef = useRef<ActiveFocusState | null>(active);
  const lastEventAtRef = useRef<number>(0);
  const completedGuardRef = useRef<string | null>(null);
  const webLeaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activeRef.current = active;
    persistActive(active);
  }, [active]);

  useEffect(() => {
    setWhiteNoiseState(settings.defaultWhiteNoise);
    setWhiteNoiseVolumeState(settings.whiteNoiseVolume);
  }, [settings.defaultWhiteNoise, settings.whiteNoiseVolume]);

  // 驱动白噪音跟随专注运行/暂停自动启停
  useEffect(() => {
    if (active && active.isRunning && active.phase === 'focus' && whiteNoise !== 'none') {
      whiteNoiseEngine.start(whiteNoise, whiteNoiseVolume);
    } else {
      whiteNoiseEngine.stop();
    }
  }, [active?.sessionId, active?.isRunning, active?.phase, whiteNoise, whiteNoiseVolume]);

  const setWhiteNoise = useCallback(
    (type: WhiteNoiseType) => {
      setWhiteNoiseState(type);
      if (activeRef.current?.isRunning && activeRef.current.phase === 'focus') {
        whiteNoiseEngine.start(type, whiteNoiseVolume);
      } else if (type === 'none') {
        whiteNoiseEngine.stop();
      }
      void updateSettings({ defaultWhiteNoise: type });
    },
    [whiteNoiseVolume, updateSettings],
  );

  const setWhiteNoiseVolume = useCallback(
    (vol: number) => {
      const clamped = Math.min(1, Math.max(0, vol));
      setWhiteNoiseVolumeState(clamped);
      whiteNoiseEngine.setVolume(clamped);
      void updateSettings({ whiteNoiseVolume: clamped });
    },
    [updateSettings],
  );

  const handleSessionCompleted = useCallback(
    (current: ActiveFocusState, finishedAt: number) => {
      if (completedGuardRef.current === current.sessionId) return;
      completedGuardRef.current = current.sessionId;
      if (webLeaveTimerRef.current !== null) {
        window.clearTimeout(webLeaveTimerRef.current);
        webLeaveTimerRef.current = null;
      }
      void stopNativeFocusGuard();
      whiteNoiseEngine.stop();
      whiteNoiseEngine.playChime(settings.soundEnabled);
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
        });
        return;
      }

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
      });
    },
    [settings.soundEnabled, settings.vibrateEnabled, toast],
  );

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
            whiteNoiseEngine.playChime(settings.soundEnabled);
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
            if (stats.unlockedEarlyByPin) {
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
            if (stats.distractionCount > cur.distractionCount) {
              const delta = stats.distractionCount - cur.distractionCount;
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
              void delta;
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

    const onDomVis = () => handleVisibility(!document.hidden);
    document.addEventListener('visibilitychange', onDomVis);

    let capHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        handleVisibility(isActive);
      }).then((h) => {
        capHandle = h;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', onDomVis);
      void capHandle?.remove();
      if (webLeaveTimerRef.current !== null) {
        window.clearTimeout(webLeaveTimerRef.current);
      }
    };
  }, [handleSessionCompleted, settings.soundEnabled, settings.vibrateEnabled, toast]);

  const startFocus = useCallback(
    (opts: StartFocusOptions) => {
      const now = Date.now();
      completedGuardRef.current = null;
      const canForceLock = Boolean(opts.forceLock && opts.targetDurationSec > 0);
      if (opts.forceLock && opts.targetDurationSec <= 0) {
        toast('为防止无限锁机，强制锁手机仅支持有定时长的模式', 'warning');
      }
      const pinMode: 'custom' | 'random' = settings.focusLockPinMode ?? 'custom';
      const activeLockPin = canForceLock
        ? pinMode === 'random'
          ? generateRandomPin(6)
          : settings.focusLockPin || generateRandomPin(6)
        : '';
      const strictEnabled = Boolean(canForceLock || (opts.strictMode ?? settings.strictModeDefault));
      const sessionId = generateId('ses');
      const taskTitle = opts.taskTitle.trim() || '自由专注';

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
        activeLockPin: canForceLock ? activeLockPin : undefined,
        activeLockPinMode: canForceLock ? pinMode : undefined,
        leaveGraceSec: settings.leaveGraceSec,
        distractionCount: 0,
        distractionTotalMs: 0,
        lastLeftAppAt: null,
        isRunning: true,
        completedPomodoroRound: 0,
        sourceMicroStep: opts.sourceMicroStep,
      };
      setNowMs(now);
      setActive(next);
      setActiveTab('focus');
      if (strictEnabled || canForceLock) {
        void startNativeFocusGuard({
          sessionId,
          taskTitle,
          endAtMs: opts.targetDurationSec > 0 ? now + opts.targetDurationSec * 1000 : 0,
          strictMode: strictEnabled,
          forceLock: canForceLock,
          leaveGraceSec: settings.leaveGraceSec,
          lockPin: activeLockPin,
          pinMode: pinMode === 'custom' && !settings.focusLockPin ? 'random' : pinMode,
          soundEnabled: settings.soundEnabled,
          vibrateEnabled: settings.vibrateEnabled,
        });
      }
      if (whiteNoise !== 'none') {
        whiteNoiseEngine.start(whiteNoise, whiteNoiseVolume);
      }
      triggerHaptic(settings.vibrateEnabled, 35);
    },
    [
      settings.strictModeDefault,
      settings.leaveGraceSec,
      settings.focusLockPinMode,
      settings.focusLockPin,
      settings.soundEnabled,
      settings.vibrateEnabled,
      setActiveTab,
      toast,
      whiteNoise,
      whiteNoiseVolume,
    ],
  );

  const startBreakAfterSession = useCallback(
    (minutes: number) => {
      const now = Date.now();
      completedGuardRef.current = null;
      setPendingFinishDraft(null);
      setNowMs(now);
      setActive({
        sessionId: generateId('brk'),
        phase: 'break',
        mode: 'pomodoro',
        taskTitle: '短暂休息',
        subjectId: 'other',
        targetDurationSec: Math.max(1, minutes) * 60,
        startedAt: now,
        segmentStartedAt: now,
        accumulatedMs: 0,
        pausedTotalMs: 0,
        pauseStartedAt: null,
        strictMode: false,
        leaveGraceSec: 60,
        distractionCount: 0,
        distractionTotalMs: 0,
        lastLeftAppAt: null,
        isRunning: true,
        completedPomodoroRound: 0,
      });
      setActiveTab('focus');
    },
    [setActiveTab],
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
      whiteNoiseEngine.stop();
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
      whiteNoiseEngine.stop();
      if (!cur) return;
      const now = Date.now();
      const timing = computeFocusTiming(cur, now);
      setActive(null);

      if (cur.phase === 'focus' && timing.elapsedSec >= 10) {
        const session: FocusSession = {
          id: generateId('ses'),
          uuid: generateId('uuid'),
          taskId: cur.taskId,
          taskTitleSnapshot: cur.taskTitle,
          subjectId: cur.subjectId,
          dateKey: getLocalDateKey(new Date(cur.startedAt)),
          mode: cur.mode,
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
          createdAt: now,
          updatedAt: now,
          syncStatus: 'local',
          peerReviewStatus: 'none',
        };
        await saveSession(session);
        toast('已记录本次专注（未计入已完成统计）', 'info');
      } else {
        toast('已取消本次专注', 'info');
      }
    },
    [saveSession, toast],
  );

  const dismissFinishDraft = useCallback(async () => {
    const draft = pendingFinishDraft;
    setPendingFinishDraft(null);
    if (!draft) return;
    const now = Date.now();
    await saveSession({
      id: generateId('ses'),
      uuid: generateId('uuid'),
      taskId: draft.taskId,
      taskTitleSnapshot: draft.taskTitle,
      subjectId: draft.subjectId,
      dateKey: getLocalDateKey(new Date(draft.startedAt)),
      mode: draft.mode,
      targetDurationSec: draft.targetDurationSec,
      effectiveDurationSec: draft.effectiveDurationSec,
      startedAt: draft.startedAt,
      endedAt: draft.endedAt,
      pausedTotalSec: draft.pausedTotalSec,
      strictMode: draft.strictMode,
      distractionCount: draft.distractionCount,
      distractionTotalSec: draft.distractionTotalSec,
      status: draft.status,
      abandonReason: draft.abandonReason,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      peerReviewStatus: 'none',
    });
    toast('专注记录已自动保存', 'success');
  }, [pendingFinishDraft, saveSession, toast]);

  const commitFinishDraft = useCallback(
    async (payload: { reflection: string; proofImageId?: string; markTaskCompleted: boolean }) => {
      const draft = pendingFinishDraft;
      if (!draft) return;
      const now = Date.now();
      await saveSession({
        id: generateId('ses'),
        uuid: generateId('uuid'),
        taskId: draft.taskId,
        taskTitleSnapshot: draft.taskTitle,
        subjectId: draft.subjectId,
        dateKey: getLocalDateKey(new Date(draft.startedAt)),
        mode: draft.mode,
        targetDurationSec: draft.targetDurationSec,
        effectiveDurationSec: draft.effectiveDurationSec,
        startedAt: draft.startedAt,
        endedAt: draft.endedAt,
        pausedTotalSec: draft.pausedTotalSec,
        strictMode: draft.strictMode,
        distractionCount: draft.distractionCount,
        distractionTotalSec: draft.distractionTotalSec,
        status: draft.status,
        abandonReason: draft.abandonReason,
        reflection: payload.reflection.trim() || undefined,
        proofImageId: payload.proofImageId,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'local',
        peerReviewStatus: 'none',
      });
      if (payload.markTaskCompleted && draft.taskId) {
        const target = tasks.find((t) => t.id === draft.taskId);
        if (target && !target.completed) {
          await toggleTaskComplete(draft.taskId);
        }
      }
      setPendingFinishDraft(null);
      toast('太棒了！本次专注已留痕保存', 'success');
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
    });
  }, [pendingMicro5]);

  const upgradeMicro5ToFormal = useCallback(
    (mode: 'pomodoro' | 'stopwatch', targetMinutes?: number) => {
      const m = pendingMicro5;
      if (!m) return;
      setPendingMicro5(null);
      // 先把刚完成的 5 分钟悄悄记下来，确保每一分钟都算数
      const now = Date.now();
      void saveSession({
        id: generateId('ses'),
        uuid: generateId('uuid'),
        taskId: m.taskId,
        taskTitleSnapshot: `${m.taskTitle}（5分钟起步）`,
        subjectId: m.subjectId,
        dateKey: getLocalDateKey(new Date(m.startedAt)),
        mode: 'micro5',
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
        createdAt: now,
        updatedAt: now,
        syncStatus: 'local',
        peerReviewStatus: 'none',
      });
      startFocus({
        mode,
        targetDurationSec: mode === 'pomodoro' ? (targetMinutes ?? settings.pomodoroFocusMin) * 60 : 0,
        taskId: m.taskId,
        taskTitle: m.taskTitle,
        subjectId: m.subjectId,
        strictMode: m.strictMode,
      });
      toast('已先为你记下 5 分钟，乘胜追击！', 'success');
    },
    [pendingMicro5, saveSession, settings.pomodoroFocusMin, startFocus, toast],
  );

  return (
    <FocusContext.Provider
      value={{
        active,
        nowMs,
        whiteNoise,
        whiteNoiseVolume,
        setWhiteNoise,
        setWhiteNoiseVolume,
        pendingFinishDraft,
        pendingMicro5,
        abandonModalOpen,
        openAbandonModal: () => setAbandonModalOpen(true),
        closeAbandonModal: () => setAbandonModalOpen(false),
        startFocus,
        togglePause,
        finishNow,
        confirmAbandon,
        dismissFinishDraft,
        commitFinishDraft,
        upgradeMicro5ToFormal,
        settleMicro5Only,
        startBreakAfterSession,
      }}
    >
      {children}
    </FocusContext.Provider>
  );
}

export function useFocus(): FocusContextValue {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error('useFocus 必须在 FocusProvider 内使用');
  return ctx;
}
