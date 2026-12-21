import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type {
  AppSettings,
  DailySummary,
  ExamCountdown,
  FocusSession,
  PlanTemplate,
  StorageStats,
  StudyTask,
  Subject,
} from '../types/models';
import {
  deleteOne,
  deleteSubjectSafely,
  getByKey,
  getStorageStats,
  initDatabase,
  loadAllData,
  pruneOldProofImages,
  putMany,
  putOne,
  recomputeDailySummaries,
  removeProofImageFromSession,
  STORES,
} from '../db/database';
import { createDefaultSettings, getLocalMonthKey } from '../db/defaults';
import {
  buildCountdownRecord,
  buildImportedTasks,
  buildSubjectRecord,
  buildTaskRecord,
  buildTemplateRecord,
} from '../utils/appDataBuilders';
import {
  buildDailyHabitTasksForDate,
  buildRolloverUpdates,
  findYesterdayPendingTasks,
} from '../utils/taskRollover';
import { useTodayDateKey } from '../hooks/useTodayDateKey';
import {
  calculateFocusScore,
  calculateStreaks,
  shiftDateKey,
  type StreakInfo,
} from '../utils/dateAndStats';
import {
  buildWidgetSnapshot,
  consumeWidgetPending,
  subscribeWidgetLaunch,
  syncWidgetSnapshot,
} from '../utils/widgetBridge';
import { subscribeAppActive } from '../utils/appLifecycle';
import { ToastOverlay, type ToastItem } from '../components/ToastOverlay';

export type TabKey = 'today' | 'focus' | 'multiplayer' | 'review' | 'profile';

export interface WidgetLaunchSignal {
  type: 'new_task' | 'micro5';
  seq: number;
}

interface AppDataContextValue {
  ready: boolean;
  todayKey: string;
  activeTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  subjects: Subject[];
  subjectMap: Map<string, Subject>;
  tasks: StudyTask[];
  sessions: FocusSession[];
  countdowns: ExamCountdown[];
  templates: PlanTemplate[];
  dailySummaries: DailySummary[];
  settings: AppSettings;
  storageStats: StorageStats;
  streakInfo: StreakInfo;
  isDark: boolean;
  widgetLaunchSignal: WidgetLaunchSignal | null;
  clearWidgetLaunchSignal: () => void;
  syncWidgetNow: () => Promise<void>;
  toast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
  reloadAll: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  saveSubject: (subject: Omit<Subject, 'createdAt' | 'updatedAt' | 'id'> & { id?: string }) => Promise<Subject>;
  removeSubject: (subjectId: string) => Promise<void>;
  saveTask: (task: Partial<StudyTask> & { title: string; subjectId: string; dateKey: string }) => Promise<StudyTask>;
  toggleTaskComplete: (taskId: string) => Promise<void>;
  postponeTaskToDate: (taskId: string, targetDateKey: string, successMessage?: string) => Promise<void>;
  postponeTaskToTomorrow: (taskId: string) => Promise<void>;
  rolloverYesterdayTasks: () => Promise<number>;
  removeTask: (taskId: string) => Promise<void>;
  saveCountdown: (item: Partial<ExamCountdown> & { title: string; targetDate: string; color: string }) => Promise<void>;
  removeCountdown: (id: string) => Promise<void>;
  pinCountdown: (id: string) => Promise<void>;
  saveTemplate: (tpl: Partial<PlanTemplate> & { name: string; category: string; items: PlanTemplate['items'] }) => Promise<void>;
  removeTemplate: (id: string) => Promise<void>;
  importTemplateToDate: (templateId: string, dateKey: string) => Promise<number>;
  saveSession: (session: FocusSession) => Promise<void>;
  updateSessionReflection: (sessionId: string, reflection: string) => Promise<void>;
  removeSession: (sessionId: string) => Promise<void>;
  removeSessionImage: (sessionId: string, imageId: string) => Promise<void>;
  pruneImagesOlderThan: (days: number) => Promise<number>;
  useProtectCardForDate: (dateKey: string) => Promise<boolean>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

function resolveIsDark(theme: AppSettings['theme']): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function mirrorTheme(theme: AppSettings['theme']): void {
  try {
    localStorage.setItem('qxb_theme', theme);
  } catch {
    // 忽略本地镜像异常
  }
}

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const todayKey = useTodayDateKey();
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [countdowns, setCountdowns] = useState<ExamCountdown[]>([]);
  const [templates, setTemplates] = useState<PlanTemplate[]>([]);
  const [dailySummaries, setDailySummaries] = useState<DailySummary[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const settingsWriteChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const [widgetFlushed, setWidgetFlushed] = useState(false);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    dataBytesEstimate: 0,
    imageBytes: 0,
    imageCount: 0,
    sessionCount: 0,
    taskCount: 0,
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [systemDarkTick, setSystemDarkTick] = useState(0);
  const [widgetLaunchSignal, setWidgetLaunchSignal] = useState<WidgetLaunchSignal | null>(null);
  const launchSeqRef = useRef(0);

  const toast = useCallback((message: string, tone: 'info' | 'success' | 'warning' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((item) => item.id !== id)), 2600);
  }, []);

  const applyLoadedData = useCallback(
    (
      data: Awaited<ReturnType<typeof loadAllData>>,
      stats: StorageStats,
      summariesOverride?: DailySummary[],
    ) => {
      setSubjects(data.subjects);
      setTasks(data.tasks);
      setSessions(data.sessions);
      setCountdowns(data.countdowns);
      setTemplates(data.templates);
      setDailySummaries(summariesOverride ?? data.dailySummaries);
      setSettings(data.settings);
      setStorageStats(stats);
      mirrorTheme(data.settings.theme);
    },
    [],
  );

  // 合并写后刷新与汇总重算；常规任务/计时写跳过全量图片统计扫描
  const refreshAfterWrite = useCallback(
    async (recomputeGoalMin?: number, refreshStats = false) => {
      const summaries =
        recomputeGoalMin !== undefined
          ? await recomputeDailySummaries(recomputeGoalMin, calculateFocusScore)
          : undefined;
      const [data, stats] = await Promise.all([
        loadAllData(),
        refreshStats ? getStorageStats() : Promise.resolve(undefined),
      ]);
      if (stats) {
        applyLoadedData(data, stats, summaries);
      } else {
        setSubjects(data.subjects);
        setTasks(data.tasks);
        setSessions(data.sessions);
        setCountdowns(data.countdowns);
        setTemplates(data.templates);
        setDailySummaries(summaries ?? data.dailySummaries);
        setSettings(data.settings);
        mirrorTheme(data.settings.theme);
        setStorageStats((prev) => ({
          ...prev,
          sessionCount: data.sessions.length,
          taskCount: data.tasks.length,
        }));
      }
    },
    [applyLoadedData],
  );

  const reloadAll = useCallback(() => refreshAfterWrite(undefined, true), [refreshAfterWrite]);

  useEffect(() => {
    let alive = true;
    (async () => {
      await initDatabase();
      const loaded = await loadAllData();
      const [summaries, stats] = await Promise.all([
        recomputeDailySummaries(loaded.settings.dailyGoalMin, calculateFocusScore),
        getStorageStats(),
      ]);
      if (!alive) return;
      applyLoadedData(loaded, stats, summaries);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [applyLoadedData]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => setSystemDarkTick((n) => n + 1);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const isDark = useMemo(() => {
    void systemDarkTick;
    return resolveIsDark(settings.theme);
  }, [settings.theme, systemDarkTick]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#0F172A' : '#1E3A8A');
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: isDark ? '#0F172A' : '#1E3A8A' }).catch(() => {});
    }
  }, [isDark]);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const streakInfo = useMemo(() => calculateStreaks(dailySummaries, todayKey), [dailySummaries, todayKey]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const run = async () => {
      const prev = settingsRef.current;
      const next: AppSettings = { ...prev, ...patch, id: 'singleton' };
      settingsRef.current = next;
      await putOne(STORES.settings, next);
      setSettings(next);
      if (patch.theme) mirrorTheme(patch.theme);
      if (patch.dailyGoalMin !== undefined && patch.dailyGoalMin !== prev.dailyGoalMin) {
        setDailySummaries(await recomputeDailySummaries(next.dailyGoalMin, calculateFocusScore));
      }
    };
    const nextPromise = settingsWriteChainRef.current.then(run, run);
    settingsWriteChainRef.current = nextPromise.catch(() => {});
    await nextPromise;
  }, []);

  // 常驻跨月时自动刷新每月 2 张保护卡
  useEffect(() => {
    if (!ready) return;
    const monthKey = getLocalMonthKey();
    if (settings.protectCardMonthKey && settings.protectCardMonthKey !== monthKey) {
      void updateSettings({ protectCardMonthKey: monthKey, protectCardsRemaining: 2 });
    }
  }, [ready, todayKey, settings.protectCardMonthKey, updateSettings]);

  const saveSubject = useCallback(
    async (input: Omit<Subject, 'createdAt' | 'updatedAt' | 'id'> & { id?: string }): Promise<Subject> => {
      const existing = input.id ? subjects.find((s) => s.id === input.id) : undefined;
      const saved = buildSubjectRecord(input, existing);
      await putOne(STORES.subjects, saved);
      await refreshAfterWrite();
      return saved;
    },
    [subjects, refreshAfterWrite],
  );

  const removeSubject = useCallback(
    async (subjectId: string) => {
      await deleteSubjectSafely(subjectId);
      await refreshAfterWrite();
    },
    [refreshAfterWrite],
  );

  const saveTask = useCallback(
    async (input: Partial<StudyTask> & { title: string; subjectId: string; dateKey: string }): Promise<StudyTask> => {
      const existing = input.id ? tasks.find((t) => t.id === input.id) : undefined;
      const task = buildTaskRecord(input, existing);
      await putOne(STORES.tasks, task);
      await refreshAfterWrite(settings.dailyGoalMin);
      return task;
    },
    [tasks, refreshAfterWrite, settings.dailyGoalMin],
  );

  const toggleTaskComplete = useCallback(
    async (taskId: string) => {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      const nextDone = !target.completed;
      const now = Date.now();
      await putOne<StudyTask>(STORES.tasks, {
        ...target,
        completed: nextDone,
        completedAt: nextDone ? now : undefined,
        updatedAt: now,
      });
      await refreshAfterWrite(settings.dailyGoalMin);
    },
    [tasks, refreshAfterWrite, settings.dailyGoalMin],
  );

  const postponeTaskToDate = useCallback(
    async (taskId: string, targetDateKey: string, successMessage?: string) => {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      await putOne<StudyTask>(STORES.tasks, {
        ...target,
        dateKey: targetDateKey,
        completed: false,
        completedAt: undefined,
        updatedAt: Date.now(),
      });
      await refreshAfterWrite(settings.dailyGoalMin);
      if (successMessage) toast(successMessage, 'success');
    },
    [tasks, refreshAfterWrite, settings.dailyGoalMin, toast],
  );

  const postponeTaskToTomorrow = useCallback(
    async (taskId: string) => {
      await postponeTaskToDate(taskId, shiftDateKey(todayKey, 1), '已顺延至明天待办');
    },
    [postponeTaskToDate, todayKey],
  );

  const rolloverYesterdayTasks = useCallback(async (): Promise<number> => {
    const yesterdayKey = shiftDateKey(todayKey, -1);
    const pending = findYesterdayPendingTasks(tasks, yesterdayKey, todayKey);
    if (pending.length === 0) return 0;
    const updates = buildRolloverUpdates(pending, todayKey);
    await putMany(STORES.tasks, updates);
    await refreshAfterWrite(settings.dailyGoalMin);
    toast(`已将 ${updates.length} 项昨日未完成任务顺延到今天`, 'success');
    return updates.length;
  }, [tasks, todayKey, refreshAfterWrite, settings.dailyGoalMin, toast]);

  // 每天首次进入或跨零点时自动补齐每日重复习惯任务（写入成功后再落盘当日已同步标记）
  useEffect(() => {
    if (!ready) return;
    const syncKey = 'qxb_daily_habits_synced_date';
    try {
      if (localStorage.getItem(syncKey) === todayKey) return;
    } catch {
      return;
    }
    const toCreate = buildDailyHabitTasksForDate(tasks, todayKey);
    if (toCreate.length === 0) {
      try {
        localStorage.setItem(syncKey, todayKey);
      } catch {}
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await putMany(STORES.tasks, toCreate);
        try {
          localStorage.setItem(syncKey, todayKey);
        } catch {}
        if (!cancelled) {
          await refreshAfterWrite(settingsRef.current.dailyGoalMin);
          toast(`已自动生成 ${toCreate.length} 项每日习惯待办`, 'info');
        }
      } catch {
        // 写库失败不写入标记，下次进入自动重试
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, todayKey, tasks, refreshAfterWrite, toast]);

  const removeTask = useCallback(
    async (taskId: string) => {
      const target = tasks.find((t) => t.id === taskId);
      await deleteOne(STORES.tasks, taskId);
      // 删除每日习惯任务时，同步关闭历史同名记录的 repeatDaily，防次日复活
      if (target?.repeatDaily) {
        const titleKey = target.title.trim();
        const now = Date.now();
        const related = tasks
          .filter((t) => t.id !== taskId && t.repeatDaily && t.title.trim() === titleKey)
          .map((t) => ({ ...t, repeatDaily: false, updatedAt: now }));
        if (related.length > 0) {
          await putMany(STORES.tasks, related);
        }
      }
      await refreshAfterWrite(settingsRef.current.dailyGoalMin);
    },
    [tasks, refreshAfterWrite],
  );

  const saveCountdown = useCallback(
    async (input: Partial<ExamCountdown> & { title: string; targetDate: string; color: string }) => {
      const existing = input.id ? countdowns.find((c) => c.id === input.id) : undefined;
      await putOne(STORES.countdowns, buildCountdownRecord(input, existing, countdowns.length === 0));
      await refreshAfterWrite();
    },
    [countdowns, refreshAfterWrite],
  );

  const removeCountdown = useCallback(
    async (id: string) => {
      await deleteOne(STORES.countdowns, id);
      await refreshAfterWrite();
    },
    [refreshAfterWrite],
  );

  const pinCountdown = useCallback(
    async (id: string) => {
      const now = Date.now();
      await putMany(STORES.countdowns, countdowns.map((c) => ({ ...c, pinned: c.id === id, updatedAt: now })));
      await refreshAfterWrite();
      toast('已置顶到今日卡片', 'success');
    },
    [countdowns, refreshAfterWrite, toast],
  );

  const saveTemplate = useCallback(
    async (input: Partial<PlanTemplate> & { name: string; category: string; items: PlanTemplate['items'] }) => {
      const existing = input.id ? templates.find((t) => t.id === input.id) : undefined;
      await putOne(STORES.templates, buildTemplateRecord(input, existing));
      await refreshAfterWrite();
    },
    [templates, refreshAfterWrite],
  );

  const removeTemplate = useCallback(
    async (id: string) => {
      await deleteOne(STORES.templates, id);
      await refreshAfterWrite();
    },
    [refreshAfterWrite],
  );

  const importTemplateToDate = useCallback(
    async (templateId: string, dateKey: string): Promise<number> => {
      const tpl = templates.find((t) => t.id === templateId);
      if (!tpl) return 0;
      const existingTitles = new Set(tasks.filter((t) => t.dateKey === dateKey).map((t) => t.title.trim()));
      const validIds = new Set(subjectMap.keys());
      const toAdd = buildImportedTasks(tpl, dateKey, existingTitles, validIds);
      if (toAdd.length > 0) {
        await putMany(STORES.tasks, toAdd);
        await refreshAfterWrite(settings.dailyGoalMin);
      }
      return toAdd.length;
    },
    [templates, tasks, subjectMap, refreshAfterWrite, settings.dailyGoalMin],
  );

  const saveSession = useCallback(
    async (session: FocusSession) => {
      await putOne(STORES.sessions, session);
      await refreshAfterWrite(settings.dailyGoalMin);
    },
    [refreshAfterWrite, settings.dailyGoalMin],
  );

  const updateSessionReflection = useCallback(
    async (sessionId: string, reflection: string) => {
      const target = await getByKey<FocusSession>(STORES.sessions, sessionId);
      if (!target) return;
      await putOne<FocusSession>(STORES.sessions, {
        ...target,
        reflection: reflection.trim() || undefined,
        updatedAt: Date.now(),
      });
      await refreshAfterWrite();
      toast('心得已更新', 'success');
    },
    [refreshAfterWrite, toast],
  );

  const removeSession = useCallback(
    async (sessionId: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      if (target?.proofImageId) await removeProofImageFromSession(sessionId, target.proofImageId);
      await deleteOne(STORES.sessions, sessionId);
      await refreshAfterWrite(settingsRef.current.dailyGoalMin, Boolean(target?.proofImageId));
      toast('已删除该条学习记录', 'info');
    },
    [sessions, refreshAfterWrite, toast],
  );

  const removeSessionImage = useCallback(
    async (sessionId: string, imageId: string) => {
      await removeProofImageFromSession(sessionId, imageId);
      await refreshAfterWrite(undefined, true);
      toast('已移除留痕图片（文字记录已保留）', 'info');
    },
    [refreshAfterWrite, toast],
  );

  const pruneImagesOlderThan = useCallback(
    async (days: number): Promise<number> => {
      const count = await pruneOldProofImages(days);
      await refreshAfterWrite(undefined, true);
      return count;
    },
    [refreshAfterWrite],
  );

  const useProtectCardForDate = useCallback(
    async (dateKey: string): Promise<boolean> => {
      if (settings.protectCardsRemaining <= 0) {
        toast('本月保护卡已用完，下月 1 日自动刷新', 'warning');
        return false;
      }
      const existing = await getByKey<DailySummary>(STORES.dailySummaries, dateKey);
      if (existing?.goalMet || existing?.protectedByCard) {
        toast('该日期已达标或已受保护', 'info');
        return false;
      }
      await putOne<DailySummary>(STORES.dailySummaries, {
        dateKey,
        totalEffectiveSec: existing?.totalEffectiveSec ?? 0,
        completedSessions: existing?.completedSessions ?? 0,
        completedTasks: existing?.completedTasks ?? 0,
        distractionCount: existing?.distractionCount ?? 0,
        focusScore: existing?.focusScore ?? 0,
        goalMet: false,
        protectedByCard: true,
        updatedAt: Date.now(),
        syncStatus: 'local',
      });
      await updateSettings({ protectCardsRemaining: settings.protectCardsRemaining - 1 });
      setDailySummaries(await recomputeDailySummaries(settings.dailyGoalMin, calculateFocusScore));
      toast(`已使用 1 张保护卡护住 ${dateKey}`, 'success');
      return true;
    },
    [settings, toast, updateSettings],
  );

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
        dailyGoalMin: settings.dailyGoalMin,
        streakDays: streakInfo.currentStreak,
      }),
    [todayKey, isDark, tasks, sessions, subjects, countdowns, settings.dailyGoalMin, streakInfo.currentStreak],
  );

  const syncWidgetNow = useCallback(async () => {
    const ok = await syncWidgetSnapshot(currentWidgetSnap());
    toast(ok ? '已同步最新待办到手机桌面小组件' : '请在安卓手机版中添加桌面小组件后使用', ok ? 'success' : 'info');
  }, [currentWidgetSnap, toast]);

  useEffect(() => {
    if (!ready || !widgetFlushed) return;
    void syncWidgetSnapshot(currentWidgetSnap());
  }, [ready, widgetFlushed, currentWidgetSnap]);

  const applyWidgetLaunch = useCallback((actionType: 'new_task' | 'micro5' | 'start_focus') => {
    if (actionType === 'start_focus') {
      setActiveTab('focus');
    } else {
      setActiveTab('today');
      launchSeqRef.current += 1;
      setWidgetLaunchSignal({ type: actionType, seq: launchSeqRef.current });
    }
  }, []);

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
  }, [applyWidgetLaunch, refreshAfterWrite, toast]);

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

  const value = useMemo<AppDataContextValue>(
    () => ({
      ready,
      todayKey,
      activeTab,
      setActiveTab,
      subjects,
      subjectMap,
      tasks,
      sessions,
      countdowns,
      templates,
      dailySummaries,
      settings,
      storageStats,
      streakInfo,
      isDark,
      widgetLaunchSignal,
      clearWidgetLaunchSignal,
      syncWidgetNow,
      toast,
      reloadAll,
      updateSettings,
      saveSubject,
      removeSubject,
      saveTask,
      toggleTaskComplete,
      postponeTaskToDate,
      postponeTaskToTomorrow,
      rolloverYesterdayTasks,
      removeTask,
      saveCountdown,
      removeCountdown,
      pinCountdown,
      saveTemplate,
      removeTemplate,
      importTemplateToDate,
      saveSession,
      updateSessionReflection,
      removeSession,
      removeSessionImage,
      pruneImagesOlderThan,
      useProtectCardForDate,
    }),
    [
      ready,
      todayKey,
      activeTab,
      subjects,
      subjectMap,
      tasks,
      sessions,
      countdowns,
      templates,
      dailySummaries,
      settings,
      storageStats,
      streakInfo,
      isDark,
      widgetLaunchSignal,
      clearWidgetLaunchSignal,
      syncWidgetNow,
      toast,
      reloadAll,
      updateSettings,
      saveSubject,
      removeSubject,
      saveTask,
      toggleTaskComplete,
      postponeTaskToDate,
      postponeTaskToTomorrow,
      rolloverYesterdayTasks,
      removeTask,
      saveCountdown,
      removeCountdown,
      pinCountdown,
      saveTemplate,
      removeTemplate,
      importTemplateToDate,
      saveSession,
      updateSessionReflection,
      removeSession,
      removeSessionImage,
      pruneImagesOlderThan,
      useProtectCardForDate,
    ],
  );

  return (
    <AppDataContext.Provider value={value}>
      {children}
      <ToastOverlay items={toasts} />
    </AppDataContext.Provider>
  );
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData 必须在 AppDataProvider 内使用');
  return ctx;
}
