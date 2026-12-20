import type { ExamCountdown, PlanTemplate, StudyTask, Subject } from '../types/models';
import { generateId } from '../db/imageStore';

/** 纯函数记录构造器：与 React 状态解耦，便于复用与单元测试 */
export function buildSubjectRecord(
  input: Omit<Subject, 'createdAt' | 'updatedAt' | 'id'> & { id?: string },
  existing: Subject | undefined,
  now: number = Date.now(),
): Subject {
  return {
    id: input.id ?? generateId('sub'),
    name: input.name.trim(),
    color: input.color,
    icon: input.icon,
    sortOrder: input.sortOrder,
    isDefault: existing?.isDefault,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    syncStatus: 'local',
  };
}

export function buildTaskRecord(
  input: Partial<StudyTask> & { title: string; subjectId: string; dateKey: string },
  existing: StudyTask | undefined,
  now: number = Date.now(),
): StudyTask {
  return {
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
    repeatDaily: input.repeatDaily ?? existing?.repeatDaily ?? false,
    sortOrder: input.sortOrder ?? existing?.sortOrder ?? now,
    sourceTemplateId: input.sourceTemplateId ?? existing?.sourceTemplateId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    syncStatus: 'local',
  };
}

export function buildCountdownRecord(
  input: Partial<ExamCountdown> & { title: string; targetDate: string; color: string },
  existing: ExamCountdown | undefined,
  isFirst: boolean,
  now: number = Date.now(),
): ExamCountdown {
  return {
    id: existing?.id ?? generateId('cd'),
    title: input.title.trim(),
    targetDate: input.targetDate,
    color: input.color,
    note: input.note?.trim() || undefined,
    pinned: input.pinned ?? existing?.pinned ?? isFirst,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    syncStatus: 'local',
  };
}

export function buildTemplateRecord(
  input: Partial<PlanTemplate> & { name: string; category: string; items: PlanTemplate['items'] },
  existing: PlanTemplate | undefined,
  now: number = Date.now(),
): PlanTemplate {
  return {
    id: existing?.id ?? generateId('tpl'),
    name: input.name.trim(),
    category: input.category.trim() || '自定义',
    description: input.description?.trim() || undefined,
    isBuiltin: existing?.isBuiltin ?? false,
    items: input.items,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    syncStatus: 'local',
  };
}

export function buildImportedTasks(
  tpl: PlanTemplate,
  dateKey: string,
  existingTitles: Set<string>,
  validSubjectIds: Set<string>,
  now: number = Date.now(),
): StudyTask[] {
  const toAdd: StudyTask[] = [];
  tpl.items.forEach((item, idx) => {
    const title = item.title.trim();
    if (!title || existingTitles.has(title)) return;
    toAdd.push({
      id: generateId('task'),
      uuid: generateId('uuid'),
      title,
      subjectId: validSubjectIds.has(item.subjectId) ? item.subjectId : 'other',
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
  return toAdd;
}
