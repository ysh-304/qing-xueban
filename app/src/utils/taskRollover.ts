import type { StudyTask } from '../types/models';
import { generateId } from '../db/imageStore';

/**
 * 筛选昨日未完成任务（自动跳过今日已有同名任务），按原排序返回。
 */
export function findYesterdayPendingTasks(
  tasks: StudyTask[],
  yesterdayKey: string,
  todayKey: string,
): StudyTask[] {
  const todayTitles = new Set(
    tasks.filter((t) => t.dateKey === todayKey).map((t) => t.title.trim()),
  );
  return tasks
    .filter(
      (t) =>
        t.dateKey === yesterdayKey &&
        !t.completed &&
        t.title.trim().length > 0 &&
        !todayTitles.has(t.title.trim()),
    )
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * 将昨日未完成任务直接顺延至今日（移动语义，不污染昨日记录）。
 */
export function buildRolloverUpdates(
  pendingTasks: StudyTask[],
  todayKey: string,
  now: number = Date.now(),
): StudyTask[] {
  return pendingTasks.map((t) => ({
    ...t,
    dateKey: todayKey,
    completed: false,
    completedAt: undefined,
    updatedAt: now,
  }));
}

/**
 * 扫描历史每日重复习惯任务（repeatDaily），为今日补齐缺失项。
 * 同名任务取最近日期/最新更新时间的一条作为模板；今日已存在同名则跳过。
 */
export function buildDailyHabitTasksForDate(
  tasks: StudyTask[],
  todayKey: string,
  now: number = Date.now(),
): StudyTask[] {
  const todayTitles = new Set(
    tasks.filter((t) => t.dateKey === todayKey).map((t) => t.title.trim()),
  );
  const latestByTitle = new Map<string, StudyTask>();

  for (const t of tasks) {
    if (!t.repeatDaily || t.dateKey >= todayKey) continue;
    const key = t.title.trim();
    if (!key || todayTitles.has(key)) continue;
    const prev = latestByTitle.get(key);
    if (
      !prev ||
      t.dateKey > prev.dateKey ||
      (t.dateKey === prev.dateKey && t.updatedAt > prev.updatedAt)
    ) {
      latestByTitle.set(key, t);
    }
  }

  const created: StudyTask[] = [];
  let idx = 0;
  for (const tpl of latestByTitle.values()) {
    created.push({
      id: generateId('task'),
      uuid: generateId('uuid'),
      title: tpl.title.trim(),
      subjectId: tpl.subjectId || 'other',
      dateKey: todayKey,
      estimatedMinutes: tpl.estimatedMinutes || 25,
      microStep: tpl.microStep,
      note: tpl.note,
      priority: tpl.priority,
      completed: false,
      repeatDaily: true,
      sortOrder: now + idx,
      sourceTemplateId: tpl.sourceTemplateId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    });
    idx += 1;
  }
  return created;
}
