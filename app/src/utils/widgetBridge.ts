import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ExamCountdown, FocusSession, StudyTask, Subject } from '../types/models';
import { formatDateLabel, getDaysDiffFromToday, getLocalDateKey } from './dateAndStats';

export interface WidgetTaskItem {
  id: string;
  title: string;
  subjectName: string;
  subjectColor: string;
  estimatedMinutes: number;
  completed: boolean;
}

export interface WidgetSnapshot {
  dateKey: string;
  dateLabel: string;
  isDark: boolean;
  todayEffectiveMin: number;
  dailyGoalMin: number;
  streakDays: number;
  countdownTitle: string;
  countdownDays: number;
  countdownTargetDate?: string;
  totalTodayTasks: number;
  completedTodayTasks: number;
  tasks: WidgetTaskItem[];
}

export interface WidgetPendingToggle {
  taskId: string;
  completed: boolean;
  toggledAt: number;
}

export interface WidgetLaunchAction {
  type: 'new_task' | 'micro5' | 'start_focus';
  ts: number;
}

interface WidgetBridgeNative {
  syncSnapshot(options: { snapshot: string }): Promise<{ ok: boolean }>;
  consumePending(): Promise<{
    pendingToggles?: WidgetPendingToggle[];
    launchAction?: string;
  }>;
  addListener(
    eventName: 'widgetLaunch',
    listenerFunc: (evt: { type?: string; ts?: number }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const WidgetBridge = registerPlugin<WidgetBridgeNative>('WidgetBridge');
const LAUNCH_ACTION_MAX_AGE_MS = 120_000;

export function buildWidgetSnapshot(args: {
  todayKey?: string;
  isDark: boolean;
  tasks: StudyTask[];
  sessions: FocusSession[];
  subjects: Subject[];
  countdowns: ExamCountdown[];
  dailyGoalMin: number;
  streakDays: number;
}): WidgetSnapshot {
  const dateKey = args.todayKey ?? getLocalDateKey();
  const subMap = new Map<string, Subject>();
  for (const s of args.subjects) subMap.set(s.id, s);

  const todayTasks = args.tasks
    .filter((t) => t.dateKey === dateKey)
    .slice()
    .sort((a, b) => Number(a.completed) - Number(b.completed) || a.sortOrder - b.sortOrder);

  const todayEffectiveSec = args.sessions
    .filter((s) => s.status === 'completed' && s.dateKey === dateKey)
    .reduce((acc, s) => acc + s.effectiveDurationSec, 0);

  const pinned = args.countdowns.find((c) => c.pinned) ?? args.countdowns[0];
  const countdownDays = pinned ? Math.max(0, getDaysDiffFromToday(pinned.targetDate, dateKey)) : -1;

  return {
    dateKey,
    dateLabel: formatDateLabel(dateKey),
    isDark: args.isDark,
    todayEffectiveMin: Math.round(todayEffectiveSec / 60),
    dailyGoalMin: Math.max(1, args.dailyGoalMin),
    streakDays: args.streakDays,
    countdownTitle: pinned?.title ?? '',
    countdownDays,
    countdownTargetDate: pinned?.targetDate ?? '',
    totalTodayTasks: todayTasks.length,
    completedTodayTasks: todayTasks.filter((t) => t.completed).length,
    tasks: todayTasks.slice(0, 30).map((t) => {
      const sub = subMap.get(t.subjectId);
      return {
        id: t.id,
        title: t.title,
        subjectName: sub?.name ?? '其他',
        subjectColor: sub?.color ?? '#2563EB',
        estimatedMinutes: t.estimatedMinutes || 25,
        completed: t.completed,
      };
    }),
  };
}

export async function syncWidgetSnapshot(snapshot: WidgetSnapshot): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await WidgetBridge.syncSnapshot({ snapshot: JSON.stringify(snapshot) });
    return true;
  } catch {
    return false;
  }
}

export async function consumeWidgetPending(): Promise<{
  toggles: WidgetPendingToggle[];
  launchAction: WidgetLaunchAction | null;
}> {
  if (!Capacitor.isNativePlatform()) {
    return { toggles: [], launchAction: null };
  }
  try {
    const res = await WidgetBridge.consumePending();
    const toggles = Array.isArray(res.pendingToggles) ? res.pendingToggles : [];
    let launchAction: WidgetLaunchAction | null = null;
    if (res.launchAction) {
      try {
        const parsed = JSON.parse(res.launchAction) as { type?: string; ts?: number };
        if (parsed.type === 'new_task' || parsed.type === 'micro5' || parsed.type === 'start_focus') {
          const ts = typeof parsed.ts === 'number' ? parsed.ts : Date.now();
          if (Date.now() - ts <= LAUNCH_ACTION_MAX_AGE_MS) {
            launchAction = { type: parsed.type, ts };
          }
        }
      } catch {
        // 忽略无效动作载荷
      }
    }
    return { toggles, launchAction };
  } catch {
    return { toggles: [], launchAction: null };
  }
}

export function subscribeWidgetLaunch(
  onAction: (action: WidgetLaunchAction) => void,
): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let disposed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  void WidgetBridge.addListener('widgetLaunch', (evt) => {
    if (disposed) return;
    if (evt?.type === 'new_task' || evt?.type === 'micro5' || evt?.type === 'start_focus') {
      onAction({ type: evt.type, ts: typeof evt.ts === 'number' ? evt.ts : Date.now() });
    }
  })
    .then((h) => {
      if (disposed) void h.remove().catch(() => {});
      else handle = h;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (handle) {
      const h = handle;
      handle = null;
      void h.remove().catch(() => {});
    }
  };
}
