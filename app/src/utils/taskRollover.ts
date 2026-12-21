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
 * 先按任务标题找出历史中日期/更新时间最新的一条（无论 repeatDaily 真假），
 * 仅当最新一条仍为 repeatDaily === true 且今日尚无同名任务时才生成，防止关闭习惯后死灰复燃。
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
    if (t.dateKey >= todayKey) continue;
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
    if (!tpl.repeatDaily) continue;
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
