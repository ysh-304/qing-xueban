import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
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
import { createDefaultSettings } from '../db/defaults';
import { generateId } from '../db/imageStore';
import { calculateFocusScore, calculateStreaks, getLocalDateKey, type StreakInfo } from '../utils/dateAndStats';
import { buildWidgetSnapshot, consumeWidgetPending, syncWidgetSnapshot } from '../utils/widgetBridge';

export type TabKey = 'today' | 'focus' | 'review' | 'profile';

export interface WidgetLaunchSignal {
  type: 'new_task' | 'micro5';
  seq: number;
}

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning';
}

interface AppDataContextValue {
  ready: boolean;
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
  postponeTaskToTomorrow: (taskId: string) => Promise<void>;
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

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [countdowns, setCountdowns] = useState<ExamCountdown[]>([]);
  const [templates, setTemplates] = useState<PlanTemplate[]>([]);
  const [dailySummaries, setDailySummaries] = useState<DailySummary[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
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
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2600);
  }, []);

  const reloadAll = useCallback(async () => {
    const data = await loadAllData();
    const stats = await getStorageStats();
    setSubjects(data.subjects);
    setTasks(data.tasks);
    setSessions(data.sessions);
    setCountdowns(data.countdowns);
    setTemplates(data.templates);
    setDailySummaries(data.dailySummaries);
    setSettings(data.settings);
    setStorageStats(stats);
    try {
      localStorage.setItem('qxb_theme', data.settings.theme);
    } catch {
      // 忽略本地镜像异常
    }
  }, []);

  const refreshSummaries = useCallback(async (goalMin: number) => {
    const next = await recomputeDailySummaries(goalMin, calculateFocusScore);
    setDailySummaries(next);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      await initDatabase();
      const loaded = await loadAllData();
      const summaries = await recomputeDailySummaries(loaded.settings.dailyGoalMin, calculateFocusScore);
      const stats = await getStorageStats();
      if (!alive) return;
      setSubjects(loaded.subjects);
      setTasks(loaded.tasks);
      setSessions(loaded.sessions);
      setCountdowns(loaded.countdowns);
      setTemplates(loaded.templates);
      setDailySummaries(summaries);
      setSettings(loaded.settings);
      setStorageStats(stats);
      try {
        localStorage.setItem('qxb_theme', loaded.settings.theme);
      } catch {
        // 忽略
      }
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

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
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#0F172A' : '#1E3A8A');
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: isDark ? '#0F172A' : '#1E3A8A' }).catch(() => {});
    }
  }, [isDark]);

  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>();
    for (const s of subjects) map.set(s.id, s);
    return map;
  }, [subjects]);

  const streakInfo = useMemo(
    () => calculateStreaks(dailySummaries, getLocalDateKey()),
    [dailySummaries],
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next: AppSettings = { ...settings, ...patch, id: 'singleton' };
      await putOne(STORES.settings, next);
      setSettings(next);
      try {
        if (patch.theme) localStorage.setItem('qxb_theme', patch.theme);
      } catch {
        // 忽略
      }
      if (patch.dailyGoalMin !== undefined && patch.dailyGoalMin !== settings.dailyGoalMin) {
        await refreshSummaries(next.dailyGoalMin);
      }
    },
    [settings, refreshSummaries],
  );

  const saveSubject = useCallback(
    async (input: Omit<Subject, 'createdAt' | 'updatedAt' | 'id'> & { id?: string }): Promise<Subject> => {
      const now = Date.now();
      let saved: Subject;
      if (input.id) {
        const existing = subjects.find((s) => s.id === input.id);
        saved = {
          id: input.id,
          name: input.name.trim(),
          color: input.color,
          icon: input.icon,
          sortOrder: input.sortOrder,
          isDefault: existing?.isDefault,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          syncStatus: 'local',
        };
      } else {
        saved = {
          id: generateId('sub'),
          name: input.name.trim(),
          color: input.color,
          icon: input.icon,
          sortOrder: input.sortOrder,
          createdAt: now,
          updatedAt: now,
          syncStatus: 'local',
        };
      }
      await putOne<Subject>(STORES.subjects, saved);
      await reloadAll();
      return saved;
    },
    [subjects, reloadAll],
  );

  const removeSubject = useCallback(
    async (subjectId: string) => {
      await deleteSubjectSafely(subjectId);
      await reloadAll();
    },
    [reloadAll],
  );

  const saveTask = useCallback(
    async (
      input: Partial<StudyTask> & { title: string; subjectId: string; dateKey: string },
    ): Promise<StudyTask> => {
      const now = Date.now();
      const existing = input.id ? tasks.find((t) => t.id === input.id) : undefined;
      const task: StudyTask = {
        id: existing?.id ?? generateId('task'),
        uuid: existing?.uuid ?? generateId('uuid'),
        title: input.title.trim(),
        subjectId: input.subjectId || 'other',
        dateKey: input.dateKey,
        estimatedMinutes: Math.max(5, Number(input.estimatedMinutes ?? existing?.estimatedMinutes ?? 25)),
        microStep: input.microStep?.trim() || undefined,
        note: input.note?.trim() || undefined,
        priority: input.priority ?? existing?.priority ?? 'medium',
        completed: input.completed ?? existing?.completed ?? false,
        completedAt: input.completedAt ?? existing?.completedAt,
        sortOrder: input.sortOrder ?? existing?.sortOrder ?? now,
        sourceTemplateId: input.sourceTemplateId ?? existing?.sourceTemplateId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        syncStatus: 'local',
      };
      await putOne(STORES.tasks, task);
      await reloadAll();
      await refreshSummaries(settings.dailyGoalMin);
      return task;
    },
    [tasks, reloadAll, refreshSummaries, settings.dailyGoalMin],
  );

  const toggleTaskComplete = useCallback(
    async (taskId: string) => {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      const nextDone = !target.completed;
      const updated: StudyTask = {
        ...target,
        completed: nextDone,
        completedAt: nextDone ? Date.now() : undefined,
        updatedAt: Date.now(),
      };
      await putOne(STORES.tasks, updated);
      await reloadAll();
      await refreshSummaries(settings.dailyGoalMin);
    },
    [tasks, reloadAll, refreshSummaries, settings.dailyGoalMin],
  );

  const postponeTaskToTomorrow = useCallback(
    async (taskId: string) => {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      const d = new Date();
      d.setDate(d.getDate() + 1);
      const tomorrow = getLocalDateKey(d);
      await putOne<StudyTask>(STORES.tasks, {
        ...target,
        dateKey: tomorrow,
        completed: false,
        completedAt: undefined,
        updatedAt: Date.now(),
      });
      await reloadAll();
      await refreshSummaries(settings.dailyGoalMin);
      toast('已顺延至明天待办', 'success');
    },
    [tasks, reloadAll, refreshSummaries, settings.dailyGoalMin, toast],
  );

  const removeTask = useCallback(
    async (taskId: string) => {
      await deleteOne(STORES.tasks, taskId);
      await reloadAll();
      await refreshSummaries(settings.dailyGoalMin);
    },
    [reloadAll, refreshSummaries, settings.dailyGoalMin],
  );

  const saveCountdown = useCallback(
    async (input: Partial<ExamCountdown> & { title: string; targetDate: string; color: string }) => {
      const now = Date.now();
      const existing = input.id ? countdowns.find((c) => c.id === input.id) : undefined;
      const item: ExamCountdown = {
        id: existing?.id ?? generateId('cd'),
        title: input.title.trim(),
        targetDate: input.targetDate,
        color: input.color,
        note: input.note?.trim() || undefined,
        pinned: input.pinned ?? existing?.pinned ?? countdowns.length === 0,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        syncStatus: 'local',
      };
      await putOne(STORES.countdowns, item);
      await reloadAll();
    },
    [countdowns, reloadAll],
  );

  const removeCountdown = useCallback(
    async (id: string) => {
      await deleteOne(STORES.countdowns, id);
      await reloadAll();
    },
    [reloadAll],
  );

  const pinCountdown = useCallback(
    async (id: string) => {
      const now = Date.now();
      const next = countdowns.map((c) => ({ ...c, pinned: c.id === id, updatedAt: now }));
      await putMany(STORES.countdowns, next);
      await reloadAll();
      toast('已置顶到今日卡片', 'success');
    },
    [countdowns, reloadAll, toast],
  );

  const saveTemplate = useCallback(
    async (
      input: Partial<PlanTemplate> & { name: string; category: string; items: PlanTemplate['items'] },
    ) => {
      const now = Date.now();
      const existing = input.id ? templates.find((t) => t.id === input.id) : undefined;
      await putOne<PlanTemplate>(STORES.templates, {
        id: existing?.id ?? generateId('tpl'),
        name: input.name.trim(),
        category: input.category.trim() || '自定义',
        description: input.description?.trim() || undefined,
        isBuiltin: existing?.isBuiltin ?? false,
        items: input.items,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        syncStatus: 'local',
      });
      await reloadAll();
    },
    [templates, reloadAll],
  );

  const removeTemplate = useCallback(
    async (id: string) => {
      await deleteOne(STORES.templates, id);
      await reloadAll();
    },
    [reloadAll],
  );

  const importTemplateToDate = useCallback(
    async (templateId: string, dateKey: string): Promise<number> => {
      const tpl = templates.find((t) => t.id === templateId);
      if (!tpl) return 0;
      const existingTitles = new Set(
        tasks.filter((t) => t.dateKey === dateKey).map((t) => t.title.trim()),
      );
      const now = Date.now();
      const toAdd: StudyTask[] = [];
      tpl.items.forEach((item, idx) => {
        if (existingTitles.has(item.title.trim())) return;
        toAdd.push({
          id: generateId('task'),
          uuid: generateId('uuid'),
          title: item.title.trim(),
          subjectId: subjectMap.has(item.subjectId) ? item.subjectId : 'other',
          dateKey,
          estimatedMinutes: item.estimatedMinutes || 25,
          microStep: item.microStep,
          priority: 'medium',
          completed: false,
          sortOrder: now + idx,
          sourceTemplateId: tpl.id,
          createdAt: now,
          updatedAt: now,
          syncStatus: 'local',
        });
      });
      if (toAdd.length > 0) {
        await putMany(STORES.tasks, toAdd);
        await reloadAll();
        await refreshSummaries(settings.dailyGoalMin);
      }
      return toAdd.length;
    },
    [templates, tasks, subjectMap, reloadAll, refreshSummaries, settings.dailyGoalMin],
  );

  const saveSession = useCallback(
    async (session: FocusSession) => {
      await putOne(STORES.sessions, session);
      await reloadAll();
      await refreshSummaries(settings.dailyGoalMin);
    },
    [reloadAll, refreshSummaries, settings.dailyGoalMin],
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
      await reloadAll();
      toast('心得已更新', 'success');
    },
    [reloadAll, toast],
  );

  const removeSession = useCallback(
    async (sessionId: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      if (target?.proofImageId) {
        await removeProofImageFromSession(sessionId, target.proofImageId);
      }
      await deleteOne(STORES.sessions, sessionId);
      await reloadAll();
      await refreshSummaries(settings.dailyGoalMin);
      toast('已删除该条学习记录', 'info');
    },
    [sessions, reloadAll, refreshSummaries, settings.dailyGoalMin, toast],
  );

  const removeSessionImage = useCallback(
    async (sessionId: string, imageId: string) => {
      await removeProofImageFromSession(sessionId, imageId);
      await reloadAll();
      toast('已移除留痕图片（文字记录已保留）', 'info');
    },
    [reloadAll, toast],
  );

  const pruneImagesOlderThan = useCallback(
    async (days: number): Promise<number> => {
      const count = await pruneOldProofImages(days);
      await reloadAll();
      return count;
    },
    [reloadAll],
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
      const now = Date.now();
      await putOne<DailySummary>(STORES.dailySummaries, {
        dateKey,
        totalEffectiveSec: existing?.totalEffectiveSec ?? 0,
        completedSessions: existing?.completedSessions ?? 0,
        completedTasks: existing?.completedTasks ?? 0,
        distractionCount: existing?.distractionCount ?? 0,
        focusScore: existing?.focusScore ?? 0,
        goalMet: false,
        protectedByCard: true,
        updatedAt: now,
        syncStatus: 'local',
      });
      await updateSettings({ protectCardsRemaining: settings.protectCardsRemaining - 1 });
      await refreshSummaries(settings.dailyGoalMin);
      toast(`已使用 1 张保护卡护住 ${dateKey}`, 'success');
      return true;
    },
    [settings, toast, updateSettings, refreshSummaries],
  );

  const clearWidgetLaunchSignal = useCallback(() => {
    setWidgetLaunchSignal(null);
  }, []);

  const syncWidgetNow = useCallback(async () => {
    const snap = buildWidgetSnapshot({
      isDark,
      tasks,
      sessions,
      subjects,
      countdowns,
      dailyGoalMin: settings.dailyGoalMin,
      streakDays: streakInfo.currentStreak,
    });
    const ok = await syncWidgetSnapshot(snap);
    if (ok) toast('已同步最新待办到手机桌面小组件', 'success');
    else toast('请在安卓手机版中添加桌面小组件后使用', 'info');
  }, [isDark, tasks, sessions, subjects, countdowns, settings.dailyGoalMin, streakInfo.currentStreak, toast]);

  useEffect(() => {
    if (!ready) return;
    const snap = buildWidgetSnapshot({
      isDark,
      tasks,
      sessions,
      subjects,
      countdowns,
      dailyGoalMin: settings.dailyGoalMin,
      streakDays: streakInfo.currentStreak,
    });
    void syncWidgetSnapshot(snap);
  }, [ready, isDark, tasks, sessions, subjects, countdowns, settings.dailyGoalMin, streakInfo.currentStreak]);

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
        await reloadAll();
        await refreshSummaries(settings.dailyGoalMin);
        toast(`已同步桌面小组件勾选的 ${changed} 项待办`, 'success');
      }
    }
    if (launchAction) {
      setActiveTab('today');
      launchSeqRef.current += 1;
      setWidgetLaunchSignal({ type: launchAction.type, seq: launchSeqRef.current });
    }
  }, [reloadAll, refreshSummaries, settings.dailyGoalMin, toast]);

  useEffect(() => {
    if (!ready) return;
    void flushWidgetPending();
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void flushWidgetPending();
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, [ready, flushWidgetPending]);

  const value: AppDataContextValue = {
    ready,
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
    postponeTaskToTomorrow,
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
  };

  return (
    <AppDataContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-[80] flex flex-col items-center gap-2 px-4">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`animate-fade-in rounded-full px-4 py-2 text-xs font-medium text-white shadow-lg ${
                t.tone === 'success'
                  ? 'bg-emerald-600'
                  : t.tone === 'warning'
                    ? 'bg-amber-600'
                    : 'bg-slate-900 dark:bg-blue-700'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </AppDataContext.Provider>
  );
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData 必须在 AppDataProvider 内使用');
  return ctx;
}
