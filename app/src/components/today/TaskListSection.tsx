import {
  ArrowLeftToLine,
  ArrowRight,
  Check,
  LayoutTemplate,
  Play,
  Plus,
  Repeat,
} from 'lucide-react';
import { SubjectIcon } from '../SubjectIcon';
import type { StudyTask, Subject } from '../../types/models';

interface TaskListSectionProps {
  todayKey: string;
  viewOffset: -1 | 0 | 1;
  selectedDateLabel: string;
  filterSubjectId: string;
  subjects: Subject[];
  subjectMap: Map<string, Subject>;
  viewTasks: StudyTask[];
  filteredTasks: StudyTask[];
  onChangeViewOffset: (offset: -1 | 0 | 1) => void;
  onChangeFilterSubject: (subjectId: string) => void;
  onOpenTemplates: () => void;
  onOpenNewTask: () => void;
  onOpenEditTask: (task: StudyTask) => void;
  onOpenSaveTemplate: () => void;
  onToggleTaskComplete: (taskId: string) => void;
  onPostponeTaskToDate: (taskId: string, targetDateKey: string, msg: string) => void;
  onPostponeTaskToTomorrow: (taskId: string) => void;
  onStartTaskFocus: (task: StudyTask) => void;
}

export function TaskListSection(props: TaskListSectionProps) {
  const {
    todayKey,
    viewOffset,
    selectedDateLabel,
    filterSubjectId,
    subjects,
    subjectMap,
    viewTasks,
    filteredTasks,
  } = props;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-slate-200/70 p-0.5 dark:bg-slate-800/80">
          {([
            [-1, '昨天'],
            [0, '今天'],
            [1, '明天'],
          ] as Array<[-1 | 0 | 1, string]>).map(([off, label]) => (
            <button
              key={off}
              type="button"
              onClick={() => props.onChangeViewOffset(off)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                viewOffset === off
                  ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onOpenTemplates}
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <LayoutTemplate className="h-3.5 w-3.5 text-blue-700 dark:text-sky-400" />
            模板
          </button>
          <button
            type="button"
            onClick={props.onOpenNewTask}
            className="flex items-center gap-1 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            加待办
          </button>
        </div>
      </div>

      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => props.onChangeFilterSubject('all')}
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
            filterSubjectId === 'all'
              ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
          }`}
        >
          全部 ({viewTasks.length})
        </button>
        {subjects.map((sub) => {
          const cnt = viewTasks.filter((t) => t.subjectId === sub.id).length;
          if (cnt === 0 && filterSubjectId !== sub.id) return null;
          const active = filterSubjectId === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => props.onChangeFilterSubject(sub.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                active
                  ? 'text-white shadow-sm'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
              }`}
              style={active ? { backgroundColor: sub.color } : undefined}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: active ? '#FFFFFF' : sub.color }}
              />
              {sub.name} ({cnt})
            </button>
          );
        })}
      </div>

      {filteredTasks.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-slate-700 dark:bg-slate-900/50">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {selectedDateLabel}还没有安排任务
          </p>
          <p className="mt-1 text-xs text-slate-400">
            可以点右上角「模板」一键导入大学生日常节奏，或直接新建一条待办
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={props.onOpenTemplates}
              className="rounded-xl bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-sky-300"
            >
              导入模板
            </button>
            <button
              type="button"
              onClick={props.onOpenNewTask}
              className="rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white"
            >
              新建待办
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredTasks.map((task) => {
            const sub = subjectMap.get(task.subjectId);
            return (
              <div
                key={task.id}
                className={`rounded-2xl border bg-white p-3.5 shadow-sm transition dark:bg-slate-900 ${
                  task.completed
                    ? 'border-slate-100 opacity-70 dark:border-slate-800/80'
                    : 'border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => props.onToggleTaskComplete(task.id)}
                    className={`mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      task.completed
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-300 hover:border-blue-500 dark:border-slate-600'
                    }`}
                    aria-label={task.completed ? '标记未完成' : '标记已完成'}
                  >
                    {task.completed && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </button>

                  <div className="min-w-0 flex-1" onClick={() => props.onOpenEditTask(task)}>
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-sm font-semibold ${
                          task.completed
                            ? 'text-slate-400 line-through dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {task.title}
                      </span>
                      {task.priority === 'high' && !task.completed && (
                        <span className="shrink-0 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:bg-orange-950/60 dark:text-orange-300">
                          重点
                        </span>
                      )}
                      {task.repeatDaily && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-medium text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300">
                          <Repeat className="h-2.5 w-2.5" />
                          每日
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {task.subjectId !== 'other' && sub && (
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-white"
                          style={{ backgroundColor: sub.color }}
                        >
                          <SubjectIcon name={sub.icon} className="h-3 w-3" />
                          {sub.name}
                        </span>
                      )}
                      <span className="tabular-nums">约 {task.estimatedMinutes} 分钟</span>
                      {task.microStep && (
                        <span className="truncate text-cyan-700 dark:text-cyan-400">
                          起步：{task.microStep}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {!task.completed && (
                      <>
                        {viewOffset === -1 ? (
                          <button
                            type="button"
                            onClick={() => props.onPostponeTaskToDate(task.id, todayKey, '已移到今天待办')}
                            className="flex h-8 w-8 items-center justify-center rounded-xl text-amber-600 transition hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/40"
                            title="移到今天"
                          >
                            <ArrowLeftToLine className="h-4 w-4" />
                          </button>
                        ) : viewOffset === 0 ? (
                          <button
                            type="button"
                            onClick={() => props.onPostponeTaskToTomorrow(task.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                            title="顺延到明天"
                          >
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => props.onPostponeTaskToDate(task.id, todayKey, '已提前到今天待办')}
                            className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                            title="提前到今天"
                          >
                            <ArrowLeftToLine className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => props.onStartTaskFocus(task)}
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-700 text-white shadow-sm transition hover:bg-blue-800 active:scale-95"
                          title="立即开始专注"
                        >
                          <Play className="h-4 w-4 translate-x-0.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {viewTasks.length > 0 && viewOffset === 0 && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={props.onOpenSaveTemplate}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-sky-400"
              >
                把今日清单另存为模板 →
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
