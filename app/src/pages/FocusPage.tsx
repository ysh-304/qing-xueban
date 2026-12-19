import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  BellRing,
  CheckCircle2,
  Coffee,
  ExternalLink,
  Grid2x2Check,
  LockKeyhole,
  Pause,
  Play,
  Quote,
  ShieldAlert,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { SubjectIcon } from '../components/SubjectIcon';
import { SubjectPicker } from '../components/SubjectPicker';
import { PinLockModal } from '../components/PinLockModal';
import { LockMottoModal } from '../components/LockMottoModal';
import { AllowedAppsModal } from '../components/AllowedAppsModal';
import { DEFAULT_LOCK_MOTTO } from '../db/defaults';
import {
  checkFocusGuardPermissions,
  launchNativeApp,
  openFocusOverlaySettings,
  openFocusUsageAccessSettings,
  requestFocusNotificationPermission,
} from '../utils/focusGuard';
import { computeFocusTiming, formatTimerSeconds, getLocalDateKey, getModeLabel } from '../utils/dateAndStats';
import type { FocusMode } from '../types/models';

const MODE_TABS: Array<{ key: FocusMode; label: string }> = [
  { key: 'pomodoro', label: '番茄钟' },
  { key: 'stopwatch', label: '心流' },
  { key: 'countdown', label: '倒计时' },
  { key: 'micro5', label: '5分起步' },
];

const COUNTDOWN_PRESETS = [15, 30, 45, 60, 90, 120];

export function FocusPage() {
  const { subjectMap, tasks, settings, updateSettings, toast } = useAppData();
  const {
    active,
    nowMs,
    startFocus,
    togglePause,
    finishNow,
    openAbandonModal,
  } = useFocus();

  const [selectedMode, setSelectedMode] = useState<FocusMode>(settings.defaultFocusMode || 'pomodoro');
  const [pomodoroMin, setPomodoroMin] = useState<number>(settings.pomodoroFocusMin || 25);
  const [countdownMin, setCountdownMin] = useState<number>(45);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('other');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [notifGranted, setNotifGranted] = useState<boolean>(true);
  const [overlayGranted, setOverlayGranted] = useState<boolean>(false);
  const [usageStatsGranted, setUsageStatsGranted] = useState<boolean>(false);
  const [pinSetupOpen, setPinSetupOpen] = useState<boolean>(false);
  const [mottoModalOpen, setMottoModalOpen] = useState<boolean>(false);
  const [allowedAppsModalOpen, setAllowedAppsModalOpen] = useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<'pause' | 'finish' | 'abandon' | null>(null);

  // 直接派生自持久化 settings，杜绝切换页面或退出 App 后状态丢失
  const forceLock = Boolean(settings.forceLockDefault);
  const strictMode = Boolean(settings.strictModeDefault || forceLock);
  const lockMotto = (settings.focusLockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO;
  const allowedApps = settings.focusAllowedApps ?? [];

  useEffect(() => {
    void checkFocusGuardPermissions().then((p) => {
      setNotifGranted(p.notificationGranted);
      setOverlayGranted(p.overlayGranted);
      setUsageStatsGranted(p.usageStatsGranted);
    });
  }, []);

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === getLocalDateKey() && !t.completed),
    [tasks],
  );

  const activeTiming = active ? computeFocusTiming(active, nowMs) : null;
  const previewTargetSec = (() => {
    if (selectedMode === 'pomodoro') return pomodoroMin * 60;
    if (selectedMode === 'countdown') return countdownMin * 60;
    if (selectedMode === 'micro5') return 300;
    return 0;
  })();

  const displaySec = active && activeTiming
    ? active.targetDurationSec > 0
      ? activeTiming.remainingSec
      : activeTiming.elapsedSec
    : previewTargetSec;
  const progress = active && activeTiming ? activeTiming.progress : 0;

  const ringRadius = 114;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - progress);

  const boundSubject = active
    ? subjectMap.get(active.subjectId)
    : subjectMap.get(selectedSubjectId);

  const handleStart = () => {
    const linked = todayTasks.find((t) => t.id === selectedTaskId);
    const canApplyForceLock = forceLock && selectedMode !== 'stopwatch';
    if (canApplyForceLock && (settings.focusLockPinMode ?? 'custom') === 'custom' && !settings.focusLockPin) {
      toast('请先设置 4~6 位纯数字解锁密码', 'warning');
      setPinSetupOpen(true);
      return;
    }
    startFocus({
      mode: selectedMode,
      targetDurationSec: previewTargetSec,
      taskId: linked?.id,
      taskTitle: linked?.title || customTitle.trim() || (selectedMode === 'micro5' ? '5 分钟微起步' : '自由专注'),
      subjectId: linked?.subjectId || selectedSubjectId || 'other',
      strictMode: strictMode || canApplyForceLock,
      forceLock: canApplyForceLock,
    });
  };

  const handleToggleForceLock = async () => {
    if (forceLock) {
      await updateSettings({ forceLockDefault: false });
      toast('已关闭强制锁手机（已记住你的选择）', 'info');
      return;
    }
    if (Capacitor.isNativePlatform()) {
      const perms = await checkFocusGuardPermissions();
      setNotifGranted(perms.notificationGranted);
      setOverlayGranted(perms.overlayGranted);
      setUsageStatsGranted(perms.usageStatsGranted);
      if (!perms.overlayGranted) {
        const granted = await openFocusOverlaySettings();
        setOverlayGranted(granted);
        if (!granted) {
          toast('需开启「显示在其他应用上层」权限才能弹出全局锁屏遮罩', 'warning');
          return;
        }
      }
      if (!perms.notificationGranted) {
        const n = await requestFocusNotificationPermission();
        setNotifGranted(n);
      }
    }
    if ((settings.focusLockPinMode ?? 'custom') === 'custom' && !settings.focusLockPin) {
      setPinSetupOpen(true);
      return;
    }
    await updateSettings({ strictModeDefault: true, forceLockDefault: true });
    toast('已开启强制锁手机（已记住状态，仅支持纯数字密码解锁）', 'success');
  };

  const handleRequestUsageAccess = async (): Promise<boolean> => {
    const ok = await openFocusUsageAccessSettings();
    setUsageStatsGranted(ok);
    toast(ok ? '已开启应用使用情况权限，锁机可安全放行白名单应用' : '未开启应用使用情况权限', ok ? 'success' : 'warning');
    return ok;
  };

  const handleLaunchAllowedApp = async (packageName: string, appName: string) => {
    if (!Capacitor.isNativePlatform()) {
      toast(`网页预览模式无法直接拉起「${appName}」，请在安卓手机版使用`, 'info');
      return;
    }
    if (!usageStatsGranted) {
      const ok = await handleRequestUsageAccess();
      if (!ok) return;
    }
    const launched = await launchNativeApp(packageName);
    if (!launched) {
      toast(`未找到「${appName}」的启动入口`, 'warning');
    }
  };

  const guardAction = (action: 'pause' | 'finish' | 'abandon') => {
    if (active?.forceLock && active.phase === 'focus') {
      setPendingAction(action);
      return;
    }
    if (action === 'pause') togglePause();
    else if (action === 'finish') finishNow();
    else openAbandonModal();
  };

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      {/* 模式切换（未开始时可自由切换） */}
      {!active && (
        <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800/80">
          {MODE_TABS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setSelectedMode(m.key)}
              className={`rounded-xl py-2 text-xs font-semibold transition ${
                selectedMode === m.key
                  ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {/* 大号环形计时表盘 */}
      <section className="relative flex flex-col items-center overflow-hidden rounded-3xl border border-slate-200/80 bg-white px-5 py-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {active?.isRunning && (
          <div className="animate-pulse-ring pointer-events-none absolute top-7 h-[256px] w-[256px] rounded-full bg-blue-500/8 dark:bg-sky-400/10" />
        )}

        <div className="mb-3 flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white"
            style={{
              backgroundColor: active?.phase === 'break' ? '#059669' : boundSubject?.color ?? '#1E3A8A',
            }}
          >
            {active?.phase === 'break' ? (
              <Coffee className="h-3.5 w-3.5" />
            ) : (
              <SubjectIcon name={boundSubject?.icon ?? 'Layers'} className="h-3.5 w-3.5" />
            )}
            {active
              ? active.phase === 'break'
                ? '短暂休息'
                : active.subjectId === 'other'
                  ? `自由专注 · ${getModeLabel(active.mode)}`
                  : `${boundSubject?.name ?? '自由专注'} · ${getModeLabel(active.mode)}`
              : getModeLabel(selectedMode)}
          </span>

          {active?.strictMode && active.phase === 'focus' && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                active.forceLock
                  ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300'
                  : active.distractionCount > 0
                    ? 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
              }`}
            >
              {active.forceLock ? (
                <LockKeyhole className="h-3.5 w-3.5" />
              ) : active.distractionCount > 0 ? (
                <ShieldAlert className="h-3.5 w-3.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              {active.forceLock ? `密码锁机 · 分心 ${active.distractionCount}` : `分心 ${active.distractionCount}`}
            </span>
          )}
        </div>

        <div className="relative flex h-[260px] w-[260px] items-center justify-center">
          <svg className="h-full w-full -rotate-90" viewBox="0 0 260 260">
            <defs>
              <linearGradient id="qxbTimerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={active?.phase === 'break' ? '#10B981' : '#1E3A8A'} />
                <stop offset="100%" stopColor={active?.phase === 'break' ? '#06B6D4' : '#0891B2'} />
              </linearGradient>
            </defs>
            <circle
              cx="130"
              cy="130"
              r={ringRadius}
              fill="none"
              strokeWidth="12"
              className="stroke-slate-100 dark:stroke-slate-800"
            />
            <circle
              cx="130"
              cy="130"
              r={ringRadius}
              fill="none"
              stroke="url(#qxbTimerGrad)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={active ? dashOffset : circumference * 0.25}
              className="transition-[stroke-dashoffset] duration-500 ease-linear"
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <div className="tabular-nums text-5xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
              {selectedMode === 'stopwatch' && !active ? '00:00' : formatTimerSeconds(displaySec)}
            </div>
            <div className="mt-2 max-w-[180px] truncate text-xs font-medium text-slate-500 dark:text-slate-400">
              {active
                ? active.isRunning
                  ? active.taskTitle
                  : '已暂停 · 点击继续'
                : todayTasks.find((t) => t.id === selectedTaskId)?.title ||
                  customTitle.trim() ||
                  (selectedMode === 'stopwatch' ? '心流正计时不打断' : '准备就绪，随时开卷')}
            </div>
            {active && active.phase === 'focus' && active.strictMode && (
              <div className="mt-1 text-[10px] text-slate-400">
                离屏超过 {active.leaveGraceSec}s 计为 1 次分心
              </div>
            )}
          </div>
        </div>

        {/* 主控制按钮 */}
        <div className="mt-5 flex w-full max-w-xs items-center justify-center gap-3">
          {!active ? (
            <button
              type="button"
              onClick={handleStart}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-800 to-cyan-700 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/20 transition hover:brightness-105 active:scale-[0.98]"
            >
              <Play className="h-4.5 w-4.5 translate-x-0.5" />
              开始专注
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => guardAction('abandon')}
                className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:text-orange-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                title={active.forceLock ? '需输入密码放弃本次' : '放弃本次'}
              >
                <Square className="h-4.5 w-4.5" />
              </button>
              <button
                type="button"
                onClick={() => guardAction('pause')}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-700 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-blue-800 active:scale-[0.98]"
              >
                {active.isRunning ? <Pause className="h-4.5 w-4.5" /> : <Play className="h-4.5 w-4.5 translate-x-0.5" />}
                {active.isRunning ? (active.forceLock ? '密码暂停' : '暂停') : '继续专注'}
              </button>
              <button
                type="button"
                onClick={() => guardAction('finish')}
                className="flex h-12 items-center justify-center gap-1 rounded-2xl bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                title="提前结算本次专注"
              >
                <CheckCircle2 className="h-4 w-4" />
                结算
              </button>
            </>
          )}
        </div>
      </section>

      {/* 未开始时的时长与绑定任务设置 */}
      {!active && (
        <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {selectedMode === 'pomodoro' && (
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                番茄钟档位
              </div>
              <div className="flex flex-wrap gap-2">
                {[25, 45, 50, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPomodoroMin(m)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold tabular-nums transition ${
                      pomodoroMin === m
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {m} + {m >= 45 ? 10 : settings.pomodoroShortBreakMin} 分
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedMode === 'countdown' && (
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                倒计时时长
              </div>
              <div className="flex flex-wrap gap-2">
                {COUNTDOWN_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCountdownMin(m)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold tabular-nums transition ${
                      countdownMin === m
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {m} 分钟
                  </button>
                ))}
              </div>
            </div>
          )}

          {todayTasks.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                关联今日待办（可选）
              </label>
              <select
                value={selectedTaskId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedTaskId(id);
                  const found = todayTasks.find((t) => t.id === id);
                  if (found) setSelectedSubjectId(found.subjectId);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">不关联任务，自由专注</option>
                {todayTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                    {t.subjectId !== 'other' && subjectMap.get(t.subjectId)
                      ? `（${subjectMap.get(t.subjectId)?.name}）`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!selectedTaskId && (
            <div className="space-y-2.5">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="本次专注内容（如：刷一套六级阅读真题）"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <SubjectPicker
                value={selectedSubjectId}
                onChange={setSelectedSubjectId}
                label="科目标签（可选）"
              />
            </div>
          )}

          {/* 严格专注即时提醒 + 强制密码锁手机 */}
          <div className="space-y-2.5 rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/70">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BellRing className="h-5 w-5 text-blue-700 dark:text-sky-400" />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    严格专注（亮屏切出即时提醒）
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    超宽限立即弹横幅预警+响铃震动（每 15 秒催回；熄屏不误报）
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const next = !strictMode;
                  if (next) {
                    await updateSettings({ strictModeDefault: true });
                    if (!notifGranted) {
                      const g = await requestFocusNotificationPermission();
                      setNotifGranted(g);
                    }
                  } else {
                    await updateSettings({ strictModeDefault: false, forceLockDefault: false });
                  }
                }}
                className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                  strictMode ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-600'
                }`}
                aria-label="切换严格专注模式"
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                    strictMode ? 'left-5.5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            {strictMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">宽限：</span>
                  {[5, 10, 20, 30].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => void updateSettings({ leaveGraceSec: sec })}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                        settings.leaveGraceSec === sec
                          ? 'bg-blue-700 text-white'
                          : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
                {!notifGranted && (
                  <button
                    type="button"
                    onClick={async () => {
                      const g = await requestFocusNotificationPermission();
                      setNotifGranted(g);
                      toast(g ? '已开启即时预警通知权限' : '请在系统设置中允许通知', g ? 'success' : 'warning');
                    }}
                    className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  >
                    点此开启通知提醒
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
              <div className="flex items-center gap-2.5">
                <LockKeyhole className="h-5 w-5 text-violet-700 dark:text-violet-400" />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    强制锁手机（纯数字密码解锁）
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    禁指纹/面容，切出即全屏锁定；倒计时结束自动解锁
                    {Capacitor.isNativePlatform() && !overlayGranted ? ' · 需悬浮窗权限' : ''}
                    {forceLock && selectedMode === 'stopwatch' ? ' · 正计时暂不生效，切回番茄钟/倒计时自动生效' : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleForceLock()}
                className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                  forceLock ? 'bg-violet-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
                aria-label="切换强制锁手机"
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                    forceLock ? 'left-5.5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            {/* 自定义锁屏激励语与允许应用白名单入口 */}
            <div className="space-y-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 dark:bg-slate-900">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <Quote className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                    <span>锁屏激励语</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {lockMotto}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMottoModalOpen(true)}
                  className="shrink-0 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-sky-300"
                >
                  编辑
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 dark:bg-slate-900">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <Grid2x2Check className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                    <span>锁机允许应用（{allowedApps.length}）</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {allowedApps.length > 0
                      ? allowedApps.slice(0, 3).map((a) => a.appName).join('、') +
                        (allowedApps.length > 3 ? ` 等 ${allowedApps.length} 个` : '')
                      : '未设置，锁机时禁用全部其他应用'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAllowedAppsModalOpen(true)}
                  className="shrink-0 rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300"
                >
                  选择应用
                </button>
              </div>

              {allowedApps.length > 0 && Capacitor.isNativePlatform() && !usageStatsGranted && (
                <button
                  type="button"
                  onClick={() => void handleRequestUsageAccess()}
                  className="w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                >
                  需开启「应用使用情况权限」才能放行白名单应用，点此授权
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 专注进行中的激励语与白名单应用直达栏 */}
      {active && active.phase === 'focus' && (
        <div className="space-y-3">
          <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 p-4 text-center text-white shadow-sm">
            <div className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-medium text-sky-200">
              <Quote className="h-3 w-3" />
              <span>专注激励</span>
            </div>
            <p className="mt-2 text-sm font-bold leading-relaxed tracking-wide">
              {(active.lockMotto ?? '').trim() || lockMotto}
            </p>
          </section>

          {active.forceLock && (active.allowedApps?.length ?? 0) > 0 && (
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Grid2x2Check className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                  <span>锁机允许使用的应用</span>
                </div>
                <span className="text-[11px] text-slate-400">点击直达不计分心</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {(active.allowedApps ?? []).map((app) => (
                  <button
                    key={app.packageName}
                    type="button"
                    onClick={() => void handleLaunchAllowedApp(app.packageName, app.appName)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800 transition hover:bg-violet-100 active:scale-95 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200"
                  >
                    <span>{app.appName}</span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-70" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <LockMottoModal
        open={mottoModalOpen}
        value={lockMotto}
        onClose={() => setMottoModalOpen(false)}
        onSave={async (motto) => {
          await updateSettings({ focusLockMotto: motto });
          toast('锁屏激励语已保存', 'success');
        }}
      />

      <AllowedAppsModal
        open={allowedAppsModalOpen}
        selected={allowedApps}
        usageStatsGranted={usageStatsGranted}
        onRequestUsageAccess={handleRequestUsageAccess}
        onClose={() => setAllowedAppsModalOpen(false)}
        onSave={async (apps) => {
          await updateSettings({ focusAllowedApps: apps });
          toast(`已保存 ${apps.length} 个锁机允许应用`, 'success');
        }}
      />

      <PinLockModal
        open={pinSetupOpen}
        mode="setup"
        onClose={() => setPinSetupOpen(false)}
        onSuccess={async (pin) => {
          await updateSettings({
            focusLockPin: pin,
            focusLockPinMode: 'custom',
            strictModeDefault: true,
            forceLockDefault: true,
          });
          setPinSetupOpen(false);
          toast('锁屏密码已设置并开启强制锁手机（已记住状态）', 'success');
        }}
      />

      <PinLockModal
        open={pendingAction !== null}
        mode="verify"
        expectedPin={active?.activeLockPin ?? ''}
        pinMode={active?.activeLockPinMode ?? 'custom'}
        lockMotto={active?.lockMotto ?? lockMotto}
        actionLabel={
          pendingAction === 'pause'
            ? '暂停专注'
            : pendingAction === 'finish'
              ? '提前结算'
              : '放弃专注'
        }
        onClose={() => setPendingAction(null)}
        onSuccess={() => {
          const act = pendingAction;
          setPendingAction(null);
          if (act === 'pause') togglePause();
          else if (act === 'finish') finishNow();
          else if (act === 'abandon') openAbandonModal();
        }}
      />
    </div>
  );
}
