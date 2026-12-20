import { useMemo, useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { useFocusGuardControls } from '../hooks/useFocusGuardControls';
import { FocusTimerCard } from '../components/focus/FocusTimerCard';
import { FocusSetupPanel } from '../components/focus/FocusSetupPanel';
import { FocusActiveExtras } from '../components/focus/FocusActiveExtras';
import { ImmersiveClockModal } from '../components/focus/ImmersiveClockModal';
import { PinLockModal } from '../components/PinLockModal';
import { LockMottoModal } from '../components/LockMottoModal';
import { AllowedAppsModal } from '../components/AllowedAppsModal';
import { computeFocusTiming } from '../utils/dateAndStats';
import type { FocusMode } from '../types/models';

const MODE_TABS: Array<{ key: FocusMode; label: string }> = [
  { key: 'pomodoro', label: '番茄钟' },
  { key: 'stopwatch', label: '心流' },
  { key: 'countdown', label: '倒计时' },
  { key: 'micro5', label: '5分起步' },
];

export function FocusPage() {
  const { todayKey, subjectMap, tasks, settings, updateSettings, toast } = useAppData();
  const { active, nowMs, startFocus, togglePause, finishNow, openAbandonModal } = useFocus();
  const guard = useFocusGuardControls();

  const [selectedMode, setSelectedMode] = useState<FocusMode>(
    settings.defaultFocusMode && settings.defaultFocusMode !== 'manual' ? settings.defaultFocusMode : 'pomodoro',
  );
  const [pomodoroMin, setPomodoroMin] = useState<number>(settings.pomodoroFocusMin || 25);
  const [countdownMin, setCountdownMin] = useState<number>(settings.customFocusMinutes || 45);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('other');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [pinSetupOpen, setPinSetupOpen] = useState<boolean>(false);
  const [mottoModalOpen, setMottoModalOpen] = useState<boolean>(false);
  const [allowedAppsModalOpen, setAllowedAppsModalOpen] = useState<boolean>(false);
  const [immersiveOpen, setImmersiveOpen] = useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<'pause' | 'finish' | 'abandon' | null>(null);

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === todayKey && !t.completed),
    [tasks, todayKey],
  );

  const activeTiming = active ? computeFocusTiming(active, nowMs) : null;
  const previewTargetSec =
    selectedMode === 'pomodoro'
      ? pomodoroMin * 60
      : selectedMode === 'countdown'
        ? countdownMin * 60
        : selectedMode === 'micro5'
          ? 300
          : 0;

  const displaySec =
    active && activeTiming
      ? active.targetDurationSec > 0
        ? activeTiming.remainingSec
        : activeTiming.elapsedSec
      : previewTargetSec;
  const progress = active && activeTiming ? activeTiming.progress : 0;

  const boundSubject = active ? subjectMap.get(active.subjectId) : subjectMap.get(selectedSubjectId);
  const previewSubtitle =
    todayTasks.find((t) => t.id === selectedTaskId)?.title ||
    customTitle.trim() ||
    (selectedMode === 'stopwatch' ? '心流正计时不打断' : '准备就绪，随时开卷');

  const handleStart = () => {
    const linked = todayTasks.find((t) => t.id === selectedTaskId);
    const canApplyForceLock = guard.forceLock && selectedMode !== 'stopwatch';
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
      strictMode: guard.strictMode || canApplyForceLock,
      forceLock: canApplyForceLock,
    });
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

      <FocusTimerCard
        active={active}
        selectedMode={selectedMode}
        boundSubject={boundSubject}
        displaySec={displaySec}
        progress={progress}
        previewSubtitle={previewSubtitle}
        onStart={handleStart}
        onGuardAction={guardAction}
        onOpenImmersiveClock={() => setImmersiveOpen(true)}
      />

      {!active && (
        <FocusSetupPanel
          selectedMode={selectedMode}
          pomodoroMin={pomodoroMin}
          pomodoroShortBreakMin={settings.pomodoroShortBreakMin}
          pomodoroLongBreakMin={settings.pomodoroLongBreakMin}
          countdownMin={countdownMin}
          todayTasks={todayTasks}
          subjectMap={subjectMap}
          selectedTaskId={selectedTaskId}
          selectedSubjectId={selectedSubjectId}
          customTitle={customTitle}
          leaveGraceSec={settings.leaveGraceSec}
          strictMode={guard.strictMode}
          forceLock={guard.forceLock}
          lockMotto={guard.lockMotto}
          allowedApps={guard.allowedApps}
          perms={guard.perms}
          onChangePomodoroMin={setPomodoroMin}
          onChangeCountdownMin={(min) => {
            setCountdownMin(min);
            void updateSettings({ customFocusMinutes: min });
          }}
          onChangeTaskId={setSelectedTaskId}
          onChangeSubjectId={setSelectedSubjectId}
          onChangeCustomTitle={setCustomTitle}
          onChangeGraceSec={(sec) => void updateSettings({ leaveGraceSec: sec })}
          onToggleStrict={() => void guard.toggleStrictMode()}
          onToggleForceLock={() => void guard.toggleForceLock(() => setPinSetupOpen(true))}
          onRequestNotification={() => void guard.requestNotification()}
          onRequestUsageAccess={() => void guard.requestUsageAccess()}
          onRequestBatteryUnrestricted={() => void guard.requestBatteryUnrestricted()}
          onRequestAccessibilityGuard={() => void guard.requestAccessibilityGuard()}
          onOpenAppDetails={() => void guard.openAppDetails()}
          onOpenMottoModal={() => setMottoModalOpen(true)}
          onOpenAllowedAppsModal={() => setAllowedAppsModalOpen(true)}
        />
      )}

      {active && active.phase === 'focus' && (
        <FocusActiveExtras
          active={active}
          fallbackMotto={guard.lockMotto}
          onLaunchAllowedApp={(pkg, name) => void guard.launchAllowedApp(pkg, name)}
        />
      )}

      <LockMottoModal
        open={mottoModalOpen}
        value={guard.lockMotto}
        onClose={() => setMottoModalOpen(false)}
        onSave={guard.saveMotto}
      />

      <AllowedAppsModal
        open={allowedAppsModalOpen}
        selected={guard.allowedApps}
        usageStatsGranted={guard.perms.usageStatsGranted}
        accessibilityGranted={guard.perms.accessibilityGranted}
        onRequestUsageAccess={guard.requestUsageAccess}
        onClose={() => setAllowedAppsModalOpen(false)}
        onSave={guard.saveAllowedApps}
      />

      <ImmersiveClockModal
        open={immersiveOpen && Boolean(active)}
        active={active}
        displaySec={displaySec}
        progress={progress}
        fallbackMotto={guard.lockMotto}
        onClose={() => setImmersiveOpen(false)}
        onTogglePause={() => guardAction('pause')}
        onLaunchAllowedApp={(pkg, name) => void guard.launchAllowedApp(pkg, name)}
      />

      <PinLockModal
        open={pinSetupOpen}
        mode="setup"
        onClose={() => setPinSetupOpen(false)}
        onSuccess={async (pin) => {
          await guard.savePinAndEnableLock(pin);
          setPinSetupOpen(false);
        }}
      />

      <PinLockModal
        open={pendingAction !== null}
        mode="verify"
        expectedPin={active?.activeLockPin ?? ''}
        pinMode={active?.activeLockPinMode ?? 'custom'}
        lockMotto={active?.lockMotto ?? guard.lockMotto}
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
