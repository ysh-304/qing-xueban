import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { resolveEffectiveFocusRule } from '../utils/multiplayerApi';
import { TodayHeroCard } from '../components/today/TodayHeroCard';
import { TaskListSection } from '../components/today/TaskListSection';
import { CountdownCard } from '../components/today/CountdownCard';
import { TaskFormModal } from '../components/today/TaskFormModal';
import { ImportTemplateModal, SaveTemplateModal } from '../components/today/TemplateModals';
import { Micro5Modal } from '../components/today/Micro5Modal';
import { YesterdayRolloverBanner } from '../components/today/YesterdayRolloverBanner';
import { shiftDateKey } from '../utils/dateAndStats';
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

  const todayTasks = useMemo(() => tasks.filter((t) => t.dateKey === todayKey), [tasks, todayKey]);
  const viewTasks = useMemo(() => tasks.filter((t) => t.dateKey === selectedDateKey), [tasks, selectedDateKey]);
  const filteredTasks = useMemo(() => {
    const list =
      filterSubjectId === 'all' ? viewTasks : viewTasks.filter((t) => t.subjectId === filterSubjectId);
    return list.slice().sort((a, b) => Number(a.completed) - Number(b.completed) || a.sortOrder - b.sortOrder);
  }, [viewTasks, filterSubjectId]);

  const todayEffectiveMin = useMemo(() => {
    const sec = sessions
      .filter((s) => s.status === 'completed' && s.dateKey === todayKey)
      .reduce((acc, s) => acc + s.effectiveDurationSec, 0);
    return Math.round(sec / 60);
  }, [sessions, todayKey]);

  const completedCount = todayTasks.filter((t) => t.completed).length;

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
      <TodayHeroCard
        todayKey={todayKey}
        currentStreak={streakInfo.currentStreak}
        todayEffectiveMin={todayEffectiveMin}
        completedCount={completedCount}
        totalTaskCount={todayTasks.length}
        dailyGoalMin={settings.dailyGoalMin}
      />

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

      <TaskListSection
        todayKey={todayKey}
        viewOffset={viewOffset}
        selectedDateLabel={selectedDateLabel}
        filterSubjectId={filterSubjectId}
        subjects={subjects}
        subjectMap={subjectMap}
        viewTasks={viewTasks}
        filteredTasks={filteredTasks}
        onChangeViewOffset={(off) => {
          setViewOffset(off);
          setFilterSubjectId('all');
        }}
        onChangeFilterSubject={setFilterSubjectId}
        onOpenTemplates={() => setTplModalOpen(true)}
        onOpenNewTask={openNewTask}
        onOpenEditTask={openEditTask}
        onOpenSaveTemplate={() => setSaveTplOpen(true)}
        onToggleTaskComplete={(id) => void toggleTaskComplete(id)}
        onPostponeTaskToDate={(id, dateKey, msg) => void postponeTaskToDate(id, dateKey, msg)}
        onPostponeTaskToTomorrow={(id) => void postponeTaskToTomorrow(id)}
        onStartTaskFocus={(task) =>
          startWithGroupRule({
            mode: 'pomodoro',
            targetDurationSec: Math.min(180, Math.max(5, task.estimatedMinutes)) * 60,
            taskId: task.id,
            taskTitle: task.title,
            subjectId: task.subjectId,
          })
        }
      />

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
        onStartMicro5={(opts) => startWithGroupRule({ mode: 'micro5', targetDurationSec: 300, ...opts })}
      />
    </div>
  );
}
