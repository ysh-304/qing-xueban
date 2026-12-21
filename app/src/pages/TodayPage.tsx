import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftToLine,
  ArrowRight,
  Check,
  Flame,
  LayoutTemplate,
  Play,
  Plus,
  Repeat,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { resolveEffectiveFocusRule } from '../utils/multiplayerApi';
import { SubjectIcon } from '../components/SubjectIcon';
import { CountdownCard } from '../components/today/CountdownCard';
import { TaskFormModal } from '../components/today/TaskFormModal';
import { ImportTemplateModal, SaveTemplateModal } from '../components/today/TemplateModals';
import { Micro5Modal } from '../components/today/Micro5Modal';
import { YesterdayRolloverBanner } from '../components/today/YesterdayRolloverBanner';
import { formatDateLabel, shiftDateKey } from '../utils/dateAndStats';
import { findYesterdayPendingTasks } from '../utils/taskRollover';
import type { StudyTask } from '../types/models';

export function TodayPage() {
  const {
    todayKey,
    subjects,
    subjectMap,
    tasks,
    sessions,
    countdowns,
    templates,
    settings,
    streakInfo,
    saveTask,
    toggleTaskComplete,
    postponeTaskToDate,
    postponeTaskToTomorrow,
    rolloverYesterdayTasks,
    removeTask,
    saveCountdown,
    removeCountdown,
    pinCountdown,
    importTemplateToDate,
    saveTemplate,
    useProtectCardForDate,
    widgetLaunchSignal,
    clearWidgetLaunchSignal,
    setActiveTab,
    toast,
  } = useAppData();
  const { startFocus } = useFocus();
  const mp = useMultiplayer();

  const startWithGroupRule = (opts: {
    mode: 'pomodoro' | 'micro5';
    targetDurationSec: number;
    taskId?: string;
    taskTitle: string;
    subjectId: string;
    sourceMicroStep?: string;
  }) => {
    if (!mp.roomFocusConfig) {
      startFocus(opts);
      return;
    }
    const rule = resolveEffectiveFocusRule(
      {
        mode: opts.mode,
        durationMin: Math.round(opts.targetDurationSec / 60),
        strictMode: Boolean(settings.strictModeDefault),
        forceLock: Boolean(settings.forceLockDefault),
        leaveGraceSec: settings.leaveGraceSec,
      },
      mp.roomFocusConfig,
    );
    if (rule.forceLock && (settings.focusLockPinMode ?? 'custom') === 'custom' && !settings.focusLockPin) {
      toast('全组开启了强制锁机，请先设置 4~6 位纯数字解锁密码', 'warning');
      setActiveTab('focus');
      return;
    }
    startFocus({
      mode: rule.mode,
      targetDurationSec: rule.targetDurationSec,
      taskId: opts.taskId,
      taskTitle: opts.taskTitle,
      subjectId: opts.subjectId,
      strictMode: rule.strictMode,
      forceLock: rule.forceLock,
      coopLockRequired: Boolean(rule.forceLock && mp.coopLockAvailable),
      leaveGraceSec: rule.leaveGraceSec,
      sourceMicroStep: opts.sourceMicroStep,
    });
  };

  const [viewOffset, setViewOffset] = useState<-1 | 0 | 1>(0);
  const [filterSubjectId, setFilterSubjectId] = useState<string>('all');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [microModalOpen, setMicroModalOpen] = useState(false);

  const selectedDateKey = useMemo(() => shiftDateKey(todayKey, viewOffset), [todayKey, viewOffset]);
  const selectedDateLabel = viewOffset === -1 ? '昨日' : viewOffset === 1 ? '明日' : '今日';
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);

  const yesterdayPending = useMemo(
    () => findYesterdayPendingTasks(tasks, yesterdayKey, todayKey),
    [tasks, yesterdayKey, todayKey],
  );

  useEffect(() => {
    if (!widgetLaunchSignal) return;
    if (widgetLaunchSignal.type === 'new_task') {
      setEditingTask(null);
      setTaskModalOpen(true);
    } else if (widgetLaunchSignal.type === 'micro5') {
      setMicroModalOpen(true);
    }
    clearWidgetLaunchSignal();
  }, [widgetLaunchSignal, clearWidgetLaunchSignal]);

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === todayKey),
    [tasks, todayKey],
  );
  const viewTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === selectedDateKey),
    [tasks, selectedDateKey],
  );
  const filteredTasks = useMemo(() => {
    const list =
      filterSubjectId === 'all'
        ? viewTasks
        : viewTasks.filter((t) => t.subjectId === filterSubjectId);
    return list.slice().sort((a, b) => Number(a.completed) - Number(b.completed) || a.sortOrder - b.sortOrder);
  }, [viewTasks, filterSubjectId]);

  const todayEffectiveMin = useMemo(() => {
    const sec = sessions
      .filter((s) => s.status === 'completed' && s.dateKey === todayKey)
      .reduce((acc, s) => acc + s.effectiveDurationSec, 0);
    return Math.round(sec / 60);
  }, [sessions, todayKey]);

  const completedCount = todayTasks.filter((t) => t.completed).length;

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 6) return '夜深了，注意早点休息';
    if (h < 12) return '早安，开启清醒的一天';
    if (h < 14) return '午安，小憩后继续出发';
    if (h < 18) return '下午好，稳住专注节奏';
    return '晚上好，今晚也向前一小步';
  })();

  const openNewTask = () => {
    setEditingTask(null);
    setTaskModalOpen(true);
  };

  const openEditTask = (task: StudyTask) => {
    setEditingTask(task);
    setTaskModalOpen(true);
  };

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-blue-900 via-blue-800 to-cyan-700 p-5 text-white shadow-lg shadow-blue-950/15">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-blue-100">{formatDateLabel(todayKey)}</p>
            <h1 className="mt-1 text-xl font-bold tracking-tight">{greeting}</h1>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold backdrop-blur-sm">
            <Flame className="h-3.5 w-3.5 text-amber-300" />
            <span className="tabular-nums">{streakInfo.currentStreak} 天</span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-white/12 px-3 py-2.5 backdrop-blur-sm">
            <div className="text-[11px] text-blue-100">今日专注</div>
            <div className="mt-0.5 tabular-nums text-lg font-bold">
              {todayEffectiveMin}
              <span className="ml-0.5 text-xs font-normal text-blue-100">分</span>
            </div>
          </div>
          <div className="rounded-2xl bg-white/12 px-3 py-2.5 backdrop-blur-sm">
            <div className="text-[11px] text-blue-100">今日任务</div>
            <div className="mt-0.5 tabular-nums text-lg font-bold">
              {completedCount}
              <span className="text-xs font-normal text-blue-100">/{todayTasks.length}</span>
            </div>
          </div>
          <div className="rounded-2xl bg-white/12 px-3 py-2.5 backdrop-blur-sm">
            <div className="text-[11px] text-blue-100">达标目标</div>
            <div className="mt-0.5 tabular-nums text-lg font-bold">
              {Math.min(100, Math.round((todayEffectiveMin / Math.max(1, settings.dailyGoalMin)) * 100))}
              <span className="text-xs font-normal text-blue-100">%</span>
            </div>
          </div>
        </div>
      </section>

      {streakInfo.canProtectYesterday && settings.protectCardsRemaining > 0 && (
        <section className="flex items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 dark:border-violet-900/60 dark:bg-violet-950/40">
          <div className="flex items-center gap-2.5 text-xs text-violet-900 dark:text-violet-200">
            <ShieldCheck className="h-5 w-5 shrink-0 text-violet-600 dark:text-violet-400" />
            <span>
              昨天差一点没达标，要消耗 1 张保护卡（余 {settings.protectCardsRemaining} 张）护住火苗吗？
            </span>
          </div>
          <button
            type="button"
            onClick={() => void useProtectCardForDate(streakInfo.yesterdayKey)}
            className="shrink-0 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-700"
          >
            护住火苗
          </button>
        </section>
      )}

      <CountdownCard
        countdowns={countdowns}
        todayKey={todayKey}
        onSave={saveCountdown}
        onRemove={removeCountdown}
        onPin={pinCountdown}
        onToast={toast}
      />

      <section
        onClick={() => setMicroModalOpen(true)}
        className="flex cursor-pointer items-center justify-between gap-3 rounded-3xl border border-cyan-200/80 bg-gradient-to-r from-cyan-50 to-blue-50 p-4 transition hover:shadow-md dark:border-cyan-900/50 dark:from-cyan-950/40 dark:to-blue-950/40"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cyan-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              有点学不动？先做 5 分钟
            </div>
            <p className="truncate text-xs text-slate-600 dark:text-slate-300">
              拆一个零阻力微动作起步，结束后一键转正式专注
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white">
          起步
        </span>
      </section>

      {viewOffset === 0 && (
        <YesterdayRolloverBanner
          pendingCount={yesterdayPending.length}
          onRollover={() => void rolloverYesterdayTasks()}
        />
      )}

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
                onClick={() => {
                  setViewOffset(off);
                  setFilterSubjectId('all');
                }}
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
              onClick={() => setTplModalOpen(true)}
              className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <LayoutTemplate className="h-3.5 w-3.5 text-blue-700 dark:text-sky-400" />
              模板
            </button>
            <button
              type="button"
              onClick={openNewTask}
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
            onClick={() => setFilterSubjectId('all')}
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
                onClick={() => setFilterSubjectId(sub.id)}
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
                onClick={() => setTplModalOpen(true)}
                className="rounded-xl bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-sky-300"
              >
                导入模板
              </button>
              <button
                type="button"
                onClick={openNewTask}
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
                      onClick={() => void toggleTaskComplete(task.id)}
                      className={`mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                        task.completed
                          ? 'border-emerald-500 bg-emerald-500 text-white'
                          : 'border-slate-300 hover:border-blue-500 dark:border-slate-600'
                      }`}
                      aria-label={task.completed ? '标记未完成' : '标记已完成'}
                    >
                      {task.completed && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                    </button>

                    <div className="min-w-0 flex-1" onClick={() => openEditTask(task)}>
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
                              onClick={() => void postponeTaskToDate(task.id, todayKey, '已移到今天待办')}
                              className="flex h-8 w-8 items-center justify-center rounded-xl text-amber-600 transition hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/40"
                              title="移到今天"
                            >
                              <ArrowLeftToLine className="h-4 w-4" />
                            </button>
                          ) : viewOffset === 0 ? (
                            <button
                              type="button"
                              onClick={() => void postponeTaskToTomorrow(task.id)}
                              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                              title="顺延到明天"
                            >
                              <ArrowRight className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void postponeTaskToDate(task.id, todayKey, '已提前到今天待办')}
                              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                              title="提前到今天"
                            >
                              <ArrowLeftToLine className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              startWithGroupRule({
                                mode: 'pomodoro',
                                targetDurationSec: Math.min(180, Math.max(5, task.estimatedMinutes)) * 60,
                                taskId: task.id,
                                taskTitle: task.title,
                                subjectId: task.subjectId,
                              })
                            }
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
                  onClick={() => setSaveTplOpen(true)}
                  className="text-xs font-medium text-blue-700 hover:underline dark:text-sky-400"
                >
                  把今日清单另存为模板 →
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <TaskFormModal
        open={taskModalOpen}
        editingTask={editingTask}
        defaultMinutes={settings.pomodoroFocusMin || 25}
        targetDateKey={selectedDateKey}
        targetDateLabel={selectedDateLabel}
        onClose={() => setTaskModalOpen(false)}
        onSave={saveTask}
        onRemove={removeTask}
        onToast={toast}
      />

      <ImportTemplateModal
        open={tplModalOpen}
        templates={templates}
        todayKey={selectedDateKey}
        onClose={() => setTplModalOpen(false)}
        onImport={importTemplateToDate}
        onSaveSharedTemplate={saveTemplate}
        onToast={toast}
      />

      <SaveTemplateModal
        open={saveTplOpen}
        todayTasks={todayTasks}
        todayKey={todayKey}
        onClose={() => setSaveTplOpen(false)}
        onSave={saveTemplate}
        onToast={toast}
      />

      <Micro5Modal
        open={microModalOpen}
        todayTasks={todayTasks}
        subjects={subjects}
        subjectMap={subjectMap}
        onClose={() => setMicroModalOpen(false)}
        onStartMicro5={(opts) =>
          startWithGroupRule({ mode: 'micro5', targetDurationSec: 300, ...opts })
        }
      />
    </div>
  );
}
