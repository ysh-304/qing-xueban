import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { Capacitor } from '@capacitor/core';
import type {
  AppSettings,
  ExamCountdown,
  FocusSession,
  StudyTask,
  Subject,
} from '../types/models';
import { getByKey, putOne, STORES } from '../db/database';
import { subscribeAppActive } from '../utils/appLifecycle';
import {
  buildWidgetSnapshot,
  consumeWidgetPending,
  subscribeWidgetLaunch,
  syncWidgetSnapshot,
} from '../utils/widgetBridge';

export interface WidgetLaunchSignal {
  type: 'new_task' | 'micro5';
  seq: number;
}

interface UseWidgetSyncParams {
  ready: boolean;
  todayKey: string;
  isDark: boolean;
  tasks: StudyTask[];
  sessions: FocusSession[];
  subjects: Subject[];
  countdowns: ExamCountdown[];
  dailyGoalMin: number;
  streakDays: number;
  settingsRef: MutableRefObject<AppSettings>;
  refreshAfterWrite: (recomputeGoalMin?: number, refreshStats?: boolean) => Promise<void>;
  setActiveTab: (tab: 'today' | 'focus' | 'multiplayer' | 'review' | 'profile') => void;
  toast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

/** 管理桌面小组件防覆盖 flush 顺序、快照推送与点击直达信号 */
export function useWidgetSync(params: UseWidgetSyncParams) {
  const {
    ready,
    todayKey,
    isDark,
    tasks,
    sessions,
    subjects,
    countdowns,
    dailyGoalMin,
    streakDays,
    settingsRef,
    refreshAfterWrite,
    setActiveTab,
    toast,
  } = params;

  const [widgetFlushed, setWidgetFlushed] = useState(false);
  const [widgetLaunchSignal, setWidgetLaunchSignal] = useState<WidgetLaunchSignal | null>(null);
  const launchSeqRef = useRef(0);

  const clearWidgetLaunchSignal = useCallback(() => setWidgetLaunchSignal(null), []);

  const currentWidgetSnap = useCallback(
    () =>
      buildWidgetSnapshot({
        todayKey,
        isDark,
        tasks,
        sessions,
        subjects,
        countdowns,
        dailyGoalMin,
        streakDays,
      }),
    [todayKey, isDark, tasks, sessions, subjects, countdowns, dailyGoalMin, streakDays],
  );

  const syncWidgetNow = useCallback(async () => {
    const ok = await syncWidgetSnapshot(currentWidgetSnap());
    toast(ok ? '已同步最新待办到手机桌面小组件' : '请在安卓手机版中添加桌面小组件后使用', ok ? 'success' : 'info');
  }, [currentWidgetSnap, toast]);

  useEffect(() => {
    if (!ready || !widgetFlushed) return;
    void syncWidgetSnapshot(currentWidgetSnap());
  }, [ready, widgetFlushed, currentWidgetSnap]);

  const applyWidgetLaunch = useCallback(
    (actionType: 'new_task' | 'micro5' | 'start_focus') => {
      if (actionType === 'start_focus') {
        setActiveTab('focus');
      } else {
        setActiveTab('today');
        launchSeqRef.current += 1;
        setWidgetLaunchSignal({ type: actionType, seq: launchSeqRef.current });
      }
    },
    [setActiveTab],
  );

  const flushWidgetPending = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    const { toggles, launchAction } = await consumeWidgetPending();
    if (toggles.length > 0) {
      const latestMap = new Map<string, boolean>();
      for (const evt of toggles) {
        if (evt.taskId) latestMap.set(evt.taskId, Boolean(evt.completed));
      }
      let changed = 0;
      const now = Date.now();
      for (const [taskId, completed] of latestMap.entries()) {
        const target = await getByKey<StudyTask>(STORES.tasks, taskId);
        if (!target || target.completed === completed) continue;
        await putOne<StudyTask>(STORES.tasks, {
          ...target,
          completed,
          completedAt: completed ? now : undefined,
          updatedAt: now,
        });
        changed += 1;
      }
      if (changed > 0) {
        await refreshAfterWrite(settingsRef.current.dailyGoalMin);
        toast(`已同步桌面小组件勾选的 ${changed} 项待办`, 'success');
      }
    }
    if (launchAction) {
      applyWidgetLaunch(launchAction.type);
    }
  }, [applyWidgetLaunch, refreshAfterWrite, settingsRef, toast]);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void flushWidgetPending().finally(() => {
      if (alive) setWidgetFlushed(true);
    });
    if (!Capacitor.isNativePlatform()) {
      return () => {
        alive = false;
      };
    }
    const unsubActive = subscribeAppActive(() => {
      void flushWidgetPending();
    });
    const unsubLaunch = subscribeWidgetLaunch((action) => {
      applyWidgetLaunch(action.type);
    });
    return () => {
      alive = false;
      unsubActive();
      unsubLaunch();
    };
  }, [ready, flushWidgetPending, applyWidgetLaunch]);

  return {
    widgetLaunchSignal,
    clearWidgetLaunchSignal,
    syncWidgetNow,
  };
}
