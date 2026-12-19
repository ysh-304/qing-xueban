import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  LayoutTemplate,
  Pin,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  ArrowRight,
  Pencil,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { ModalShell } from '../components/ModalShell';
import { SubjectIcon } from '../components/SubjectIcon';
import { MICRO_STEP_PRESETS, SUBJECT_COLOR_PRESETS } from '../db/defaults';
import { formatDateLabel, getDaysDiffFromToday, getLocalDateKey } from '../utils/dateAndStats';
import type { ExamCountdown, StudyTask } from '../types/models';

export function TodayPage() {
  const {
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
    postponeTaskToTomorrow,
    removeTask,
    saveCountdown,
    removeCountdown,
    pinCountdown,
    importTemplateToDate,
    saveTemplate,
    useProtectCardForDate,
    widgetLaunchSignal,
    clearWidgetLaunchSignal,
    toast,
  } = useAppData();
  const { startFocus } = useFocus();

  const todayKey = getLocalDateKey();
  const [countdownExpanded, setCountdownExpanded] = useState(false);
  const [filterSubjectId, setFilterSubjectId] = useState<string>('all');

  // 待办弹窗状态
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubjectId, setTaskSubjectId] = useState('math');
  const [taskMinutes, setTaskMinutes] = useState(25);
  const [taskMicroStep, setTaskMicroStep] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskNote, setTaskNote] = useState('');

  // 倒计时弹窗状态
  const [cdModalOpen, setCdModalOpen] = useState(false);
  const [editingCd, setEditingCd] = useState<ExamCountdown | null>(null);
  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState(todayKey);
  const [cdColor, setCdColor] = useState('#2563EB');
  const [cdNote, setCdNote] = useState('');

  // 模板弹窗状态
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplCategory, setNewTplCategory] = useState('日常自习');

  // 5分钟微任务弹窗
  const [microModalOpen, setMicroModalOpen] = useState(false);
  const [customMicroText, setCustomMicroText] = useState('');
  const [customMicroSubject, setCustomMicroSubject] = useState('math');

  useEffect(() => {
    if (!widgetLaunchSignal) return;
    if (widgetLaunchSignal.type === 'new_task') {
      setEditingTask(null);
      setTaskTitle('');
      setTaskSubjectId(subjects[0]?.id ?? 'other');
      setTaskMinutes(settings.pomodoroFocusMin || 25);
      setTaskMicroStep('');
      setTaskPriority('medium');
      setTaskNote('');
      setTaskModalOpen(true);
    } else if (widgetLaunchSignal.type === 'micro5') {
      setMicroModalOpen(true);
    }
    clearWidgetLaunchSignal();
  }, [widgetLaunchSignal, clearWidgetLaunchSignal, subjects, settings.pomodoroFocusMin]);

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === todayKey),
    [tasks, todayKey],
  );
  const filteredTasks = useMemo(() => {
    const list =
      filterSubjectId === 'all'
        ? todayTasks
        : todayTasks.filter((t) => t.subjectId === filterSubjectId);
    return list.slice().sort((a, b) => Number(a.completed) - Number(b.completed) || a.sortOrder - b.sortOrder);
  }, [todayTasks, filterSubjectId]);

  const todayEffectiveMin = useMemo(() => {
    const sec = sessions
      .filter((s) => s.status === 'completed' && s.dateKey === todayKey)
      .reduce((acc, s) => acc + s.effectiveDurationSec, 0);
    return Math.round(sec / 60);
  }, [sessions, todayKey]);

  const completedCount = todayTasks.filter((t) => t.completed).length;
  const pinnedCountdown = countdowns.find((c) => c.pinned) ?? countdowns[0];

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
    setTaskTitle('');
    setTaskSubjectId(subjects[0]?.id ?? 'other');
    setTaskMinutes(settings.pomodoroFocusMin || 25);
    setTaskMicroStep('');
    setTaskPriority('medium');
    setTaskNote('');
    setTaskModalOpen(true);
  };

  const openEditTask = (task: StudyTask) => {
    setEditingTask(task);
    setTaskTitle(task.title);
    setTaskSubjectId(task.subjectId);
    setTaskMinutes(task.estimatedMinutes);
    setTaskMicroStep(task.microStep ?? '');
    setTaskPriority(task.priority);
    setTaskNote(task.note ?? '');
    setTaskModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) {
      toast('请填写待办标题', 'warning');
      return;
    }
    await saveTask({
      id: editingTask?.id,
      title: taskTitle,
      subjectId: taskSubjectId,
      dateKey: todayKey,
      estimatedMinutes: taskMinutes,
      microStep: taskMicroStep,
      priority: taskPriority,
      note: taskNote,
    });
    setTaskModalOpen(false);
    toast(editingTask ? '任务已更新' : '已加入今日待办', 'success');
  };

  const openNewCountdown = () => {
    setEditingCd(null);
    setCdTitle('');
    const d = new Date();
    d.setDate(d.getDate() + 30);
    setCdDate(getLocalDateKey(d));
    setCdColor(SUBJECT_COLOR_PRESETS[0]);
    setCdNote('');
    setCdModalOpen(true);
  };

  const openEditCountdown = (cd: ExamCountdown) => {
    setEditingCd(cd);
    setCdTitle(cd.title);
    setCdDate(cd.targetDate);
    setCdColor(cd.color);
    setCdNote(cd.note ?? '');
    setCdModalOpen(true);
  };

  const handleSaveCountdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdTitle.trim()) {
      toast('请填写目标名称', 'warning');
      return;
    }
    await saveCountdown({
      id: editingCd?.id,
      title: cdTitle,
      targetDate: cdDate,
      color: cdColor,
      note: cdNote,
    });
    setCdModalOpen(false);
    toast(editingCd ? '倒计时已更新' : '已添加倒计时', 'success');
  };

  const handleSaveTodayAsTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTplName.trim() || todayTasks.length === 0) {
      toast('请填写模板名称并确保今日至少有 1 条任务', 'warning');
      return;
    }
    await saveTemplate({
      name: newTplName,
      category: newTplCategory,
      description: `保存自 ${todayKey} 的 ${todayTasks.length} 条日常任务`,
      items: todayTasks.map((t) => ({
        title: t.title,
        subjectId: t.subjectId,
        estimatedMinutes: t.estimatedMinutes,
        microStep: t.microStep,
      })),
    });
    setSaveTplOpen(false);
    setNewTplName('');
    toast('已另存为我的学习模板', 'success');
  };

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      {/* 顶部书院蓝青抬头与今日进度三联 */}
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

      {/* 昨日未达标保护卡温和提醒 */}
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

      {/* 考试与目标倒计时置顶卡 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCountdownExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
              style={{ backgroundColor: pinnedCountdown?.color ?? '#2563EB' }}
            >
              <CalendarClock className="h-4.5 w-4.5" />
            </div>
            {pinnedCountdown ? (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {pinnedCountdown.title}
                  </span>
                  <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                    {pinnedCountdown.targetDate}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {pinnedCountdown.note || `还有 ${Math.max(0, getDaysDiffFromToday(pinnedCountdown.targetDate))} 天`}
                </p>
              </div>
            ) : (
              <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
                添加考试或论文倒计时
              </div>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {pinnedCountdown && (
              <div className="text-right">
                <span className="tabular-nums text-xl font-extrabold text-blue-700 dark:text-sky-400">
                  {Math.max(0, getDaysDiffFromToday(pinnedCountdown.targetDate))}
                </span>
                <span className="ml-0.5 text-[11px] text-slate-500 dark:text-slate-400">天</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setCountdownExpanded((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              aria-label="展开或折叠倒计时"
            >
              {countdownExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {countdownExpanded && (
          <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {countdowns.map((cd) => {
              const diff = getDaysDiffFromToday(cd.targetDate);
              return (
                <div
                  key={cd.id}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/70"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: cd.color }} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {cd.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {cd.targetDate} · {diff >= 0 ? `剩 ${diff} 天` : `已过 ${Math.abs(diff)} 天`}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!cd.pinned && (
                      <button
                        type="button"
                        onClick={() => void pinCountdown(cd.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-blue-700 dark:hover:bg-slate-700"
                        title="置顶"
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditCountdown(cd)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-700"
                      title="编辑"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeCountdown(cd.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600 dark:hover:bg-slate-700"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              onClick={openNewCountdown}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2 text-xs font-medium text-slate-600 transition hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
            >
              <Plus className="h-3.5 w-3.5" />
              新增考试 / 目标倒计时
            </button>
          </div>
        )}
      </section>

      {/* 5 分钟微任务防拖延急救入口 */}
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

      {/* 今日待办区 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">今日学习清单</h2>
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

        {/* 科目筛选芯片 */}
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
            全部 ({todayTasks.length})
          </button>
          {subjects.map((sub) => {
            const cnt = todayTasks.filter((t) => t.subjectId === sub.id).length;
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
              今天还没有安排任务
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
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-white"
                          style={{ backgroundColor: sub?.color ?? '#64748B' }}
                        >
                          <SubjectIcon name={sub?.icon ?? 'Layers'} className="h-3 w-3" />
                          {sub?.name ?? '其他'}
                        </span>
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
                          <button
                            type="button"
                            onClick={() => void postponeTaskToTomorrow(task.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                            title="顺延到明天"
                          >
                            <ArrowRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              startFocus({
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

            {todayTasks.length > 0 && (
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

      {/* 新建 / 编辑待办弹窗 */}
      <ModalShell
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title={editingTask ? '编辑待办任务' : '新增今日待办'}
      >
        <form onSubmit={(e) => void handleSaveTask(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              任务名称
            </label>
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="例：高数第三章课后习题 1~10"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              所属科目
            </label>
            <div className="flex flex-wrap gap-1.5">
              {subjects.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setTaskSubjectId(sub.id)}
                  className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    taskSubjectId === sub.id
                      ? 'text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                  style={taskSubjectId === sub.id ? { backgroundColor: sub.color } : undefined}
                >
                  {sub.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                预估时长（分钟）
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={taskMinutes}
                onChange={(e) => setTaskMinutes(Number(e.target.value) || 25)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm tabular-nums outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                优先级
              </label>
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="high">重点优先</option>
                <option value="medium">常规推进</option>
                <option value="low">有空再做</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              5 分钟微起步动作（选填）
            </label>
            <input
              type="text"
              value={taskMicroStep}
              onChange={(e) => setTaskMicroStep(e.target.value)}
              placeholder="例：先把教材翻到第 38 页抄完第 1 题条件"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              备注（选填）
            </label>
            <input
              type="text"
              value={taskNote}
              onChange={(e) => setTaskNote(e.target.value)}
              placeholder="如：周五前交给课代表 / 参考错题本 P12"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            {editingTask && (
              <button
                type="button"
                onClick={async () => {
                  await removeTask(editingTask.id);
                  setTaskModalOpen(false);
                  toast('已删除任务', 'info');
                }}
                className="rounded-2xl border border-red-200 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/30"
              >
                删除
              </button>
            )}
            <button
              type="submit"
              className="flex-1 rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              {editingTask ? '保存修改' : '加入今日'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* 考试倒计时弹窗 */}
      <ModalShell
        open={cdModalOpen}
        onClose={() => setCdModalOpen(false)}
        title={editingCd ? '编辑倒计时' : '新增考试 / 目标倒计时'}
      >
        <form onSubmit={(e) => void handleSaveCountdown(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              目标名称
            </label>
            <input
              type="text"
              value={cdTitle}
              onChange={(e) => setCdTitle(e.target.value)}
              placeholder="例：毕业论文初稿截稿"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              目标日期
            </label>
            <input
              type="date"
              value={cdDate}
              onChange={(e) => setCdDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              卡片配色
            </label>
            <div className="flex flex-wrap gap-2">
              {SUBJECT_COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCdColor(c)}
                  className={`h-7 w-7 rounded-full transition ${cdColor === c ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900' : ''}`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              激励备注（选填）
            </label>
            <input
              type="text"
              value={cdNote}
              onChange={(e) => setCdNote(e.target.value)}
              placeholder="例：稳扎稳打，考完放寒假"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            保存倒计时
          </button>
        </form>
      </ModalShell>

      {/* 导入学习模板弹窗 */}
      <ModalShell open={tplModalOpen} onClose={() => setTplModalOpen(false)} title="一键导入学习模板">
        <div className="space-y-3">
          {templates.map((tpl) => {
            const totalMin = tpl.items.reduce((acc, i) => acc + i.estimatedMinutes, 0);
            return (
              <div
                key={tpl.id}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/60"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {tpl.name}
                      </span>
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800 dark:bg-blue-950/70 dark:text-sky-300">
                        {tpl.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {tpl.description || `${tpl.items.length} 条任务 · 约 ${totalMin} 分钟`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const added = await importTemplateToDate(tpl.id, todayKey);
                      setTplModalOpen(false);
                      toast(added > 0 ? `已导入 ${added} 条任务到今日` : '今日已存在相同任务', 'success');
                    }}
                    className="shrink-0 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    导入
                  </button>
                </div>
                <ul className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  {tpl.items.slice(0, 4).map((it, idx) => (
                    <li key={idx} className="flex justify-between gap-2">
                      <span className="truncate">• {it.title}</span>
                      <span className="shrink-0 tabular-nums text-slate-400">{it.estimatedMinutes}m</span>
                    </li>
                  ))}
                  {tpl.items.length > 4 && (
                    <li className="text-slate-400">…共 {tpl.items.length} 条</li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      </ModalShell>

      {/* 今日清单存为模板 */}
      <ModalShell open={saveTplOpen} onClose={() => setSaveTplOpen(false)} title="将今日清单另存为模板">
        <form onSubmit={(e) => void handleSaveTodayAsTemplate(e)} className="space-y-4">
          <input
            type="text"
            value={newTplName}
            onChange={(e) => setNewTplName(e.target.value)}
            placeholder="例：我的周三高效晚自习节奏"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <input
            type="text"
            value={newTplCategory}
            onChange={(e) => setNewTplCategory(e.target.value)}
            placeholder="分类（如：日常自习 / 期末）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            保存模板（含 {todayTasks.length} 条任务）
          </button>
        </form>
      </ModalShell>

      {/* 5 分钟微起步急救弹窗 */}
      <ModalShell
        open={microModalOpen}
        onClose={() => setMicroModalOpen(false)}
        title="5 分钟防拖延急救起步"
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            不用逼自己立刻学满一小时，选一个只需 5 分钟的小动作直接开始；5 分钟到点后你可以自由选择休息或乘胜追击。
          </p>

          <div className="space-y-2">
            {todayTasks
              .filter((t) => !t.completed && t.microStep)
              .slice(0, 2)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMicroModalOpen(false);
                    startFocus({
                      mode: 'micro5',
                      targetDurationSec: 300,
                      taskId: t.id,
                      taskTitle: t.microStep || t.title,
                      subjectId: t.subjectId,
                    });
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-2xl border border-cyan-200 bg-cyan-50 px-3.5 py-3 text-left text-xs font-medium text-cyan-900 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200"
                >
                  <span className="truncate">来自待办：{t.microStep}</span>
                  <Play className="h-4 w-4 shrink-0 text-cyan-600" />
                </button>
              ))}

            {MICRO_STEP_PRESETS.map((p) => (
              <button
                key={p.title}
                type="button"
                onClick={() => {
                  setMicroModalOpen(false);
                  startFocus({
                    mode: 'micro5',
                    targetDurationSec: 300,
                    taskTitle: p.title,
                    subjectId: subjectMap.has(p.subjectId) ? p.subjectId : 'other',
                  });
                }}
                className="flex w-full items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs text-slate-700 transition hover:border-blue-400 hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
              >
                <span>{p.title}</span>
                <Play className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-sky-400" />
              </button>
            ))}
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <input
              type="text"
              value={customMicroText}
              onChange={(e) => setCustomMicroText(e.target.value)}
              placeholder="或者写一个你自己的 5 分钟微动作…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={customMicroSubject}
                onChange={(e) => setCustomMicroSubject(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const title = customMicroText.trim() || '先坐下专注 5 分钟';
                  setMicroModalOpen(false);
                  setCustomMicroText('');
                  startFocus({
                    mode: 'micro5',
                    targetDurationSec: 300,
                    taskTitle: title,
                    subjectId: customMicroSubject,
                  });
                }}
                className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-700"
              >
                立即开始 5 分钟
              </button>
            </div>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
