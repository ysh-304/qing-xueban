import { useCallback, useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { Capacitor } from '@capacitor/core';
import type { ActiveFocusState } from '../types/models';
import { computeFocusTiming } from '../utils/dateAndStats';
import { playFocusChime, triggerHaptic } from '../utils/feedback';
import { subscribeAppActive } from '../utils/appLifecycle';
import { consumeNativeGuardStats, isNativeFocusGuardRunning } from '../utils/focusGuard';
import { syncStartNativeGuard } from '../utils/focusSessionBuilder';
import type { TabKey } from '../context/AppDataContext';

interface UseFocusGuardLifecycleParams {
  active: ActiveFocusState | null;
  activeRef: MutableRefObject<ActiveFocusState | null>;
  setActive: Dispatch<SetStateAction<ActiveFocusState | null>>;
  setNowMs: Dispatch<SetStateAction<number>>;
  setActiveTab: (tab: TabKey) => void;
  setCoopUnlockTriggerSeq: Dispatch<SetStateAction<number>>;
  setAbandonModalOpen: Dispatch<SetStateAction<boolean>>;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  handleSessionCompleted: (current: ActiveFocusState, finishedAt: number) => void;
  toast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

function mergeNativeDistractionStats(
  prev: ActiveFocusState | null,
  sessionId: string,
  stats: { distractionCount: number; distractionTotalMs: number },
): ActiveFocusState | null {
  if (!prev || prev.sessionId !== sessionId) return prev;
  return {
    ...prev,
    lastLeftAppAt: null,
    distractionCount: Math.max(prev.distractionCount, stats.distractionCount),
    distractionTotalMs: Math.max(prev.distractionTotalMs, stats.distractionTotalMs),
  };
}

/** 封装原生守护冷启动自愈、500ms 高频渲染时钟与双通道切屏监控副作用 */
export function useFocusGuardLifecycle(params: UseFocusGuardLifecycleParams) {
  const {
    active,
    activeRef,
    setActive,
    setNowMs,
    setActiveTab,
    setCoopUnlockTriggerSeq,
    setAbandonModalOpen,
    soundEnabled,
    vibrateEnabled,
    handleSessionCompleted,
    toast,
  } = params;

  const lastEventAtRef = useRef<number>(0);
  const webLeaveTimerRef = useRef<number | null>(null);

  const clearWebLeaveTimer = useCallback(() => {
    if (webLeaveTimerRef.current !== null) {
      window.clearTimeout(webLeaveTimerRef.current);
      webLeaveTimerRef.current = null;
    }
  }, []);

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
      syncStartNativeGuard(latest, endAtMs, soundEnabled, vibrateEnabled);
    });
  }, [active?.sessionId, active?.isRunning, activeRef, soundEnabled, vibrateEnabled]);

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
  }, [active?.sessionId, active?.isRunning, activeRef, handleSessionCompleted, setNowMs]);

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
          clearWebLeaveTimer();
          const graceMs = Math.max(5, cur.leaveGraceSec) * 1000;
          webLeaveTimerRef.current = window.setTimeout(() => {
            const latest = activeRef.current;
            if (!latest || !latest.isRunning || latest.phase !== 'focus' || !document.hidden) return;
            playFocusChime(soundEnabled);
            triggerHaptic(vibrateEnabled, [180, 90, 180]);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification('轻学伴 · 分心预警', {
                  body: `已离开「${latest.taskTitle}」超过 ${latest.leaveGraceSec} 秒，快回来吧！`,
                });
              } catch {}
            }
          }, graceMs);
        }
        return;
      }

      clearWebLeaveTimer();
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
          if (stats.coopUnlockRequested) {
            setActive((prev) => mergeNativeDistractionStats(prev, cur.sessionId, stats));
            setActiveTab('focus');
            setCoopUnlockTriggerSeq((n) => n + 1);
            toast('共学双人联锁中，请选择 1 位队友并输入双方密码解锁', 'info');
            return;
          }
          if (stats.unlockedEarlyByPin && !cur.coopLockRequired) {
            setActive((prev) => mergeNativeDistractionStats(prev, cur.sessionId, stats));
            setAbandonModalOpen(true);
            toast('已通过数字密码提前解除锁机，请选择结束原因', 'info');
            return;
          }
          if (stats.distractionCount > cur.distractionCount) {
            toast(`刚才离开专注已触发预警（累计 ${stats.distractionCount} 次分心）`, 'warning');
            setActive((prev) => mergeNativeDistractionStats(prev, cur.sessionId, stats));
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
          triggerHaptic(vibrateEnabled, [120, 70, 120]);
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
    };

    const unsub = subscribeAppActive(
      () => handleVisibility(true),
      () => handleVisibility(false),
    );

    return () => {
      unsub();
      clearWebLeaveTimer();
    };
  }, [
    activeRef,
    clearWebLeaveTimer,
    handleSessionCompleted,
    setAbandonModalOpen,
    setActive,
    setActiveTab,
    setCoopUnlockTriggerSeq,
    setNowMs,
    soundEnabled,
    toast,
    vibrateEnabled,
  ]);

  return { clearWebLeaveTimer };
}
