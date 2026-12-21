import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, ShieldAlert } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus, useFocusClock } from '../context/FocusContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { useFocusGuardControls } from '../hooks/useFocusGuardControls';
import { FocusTimerCard } from '../components/focus/FocusTimerCard';
import { FocusSetupPanel } from '../components/focus/FocusSetupPanel';
import { FocusActiveExtras } from '../components/focus/FocusActiveExtras';
import { ImmersiveClockModal } from '../components/focus/ImmersiveClockModal';
import { CoopUnlockModal } from '../components/focus/CoopUnlockModal';
import { PinLockModal } from '../components/PinLockModal';
import { LockMottoModal } from '../components/LockMottoModal';
import { AllowedAppsModal } from '../components/AllowedAppsModal';
import { computeFocusTiming } from '../utils/dateAndStats';
import { resolveEffectiveFocusRule } from '../utils/multiplayerApi';
import type { FocusMode } from '../types/models';
import type { RoomFocusMode } from '../types/multiplayer';

const MODE_TABS: Array<{ key: FocusMode; label: string }> = [
  { key: 'pomodoro', label: '番茄钟' },
  { key: 'stopwatch', label: '心流' },
  { key: 'countdown', label: '倒计时' },
  { key: 'micro5', label: '5分起步' },
];

export function FocusPage() {
  const { todayKey, subjectMap, tasks, settings, updateSettings, setActiveTab, toast } = useAppData();
  const {
    active,
    startFocus,
    togglePause,
    finishNow,
    openAbandonModal,
    coopUnlockTriggerSeq,
    clearCoopUnlockTrigger,
    guardedActionRequest,
    clearGuardedActionRequest,
  } = useFocus();
  const nowMs = useFocusClock();
  const mp = useMultiplayer();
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
  const [coopUnlockOpen, setCoopUnlockOpen] = useState<boolean>(false);
  const [coopUnlockAction, setCoopUnlockAction] = useState<'pause' | 'finish' | 'abandon'>('abandon');

  const guardAction = useCallback(
    (action: 'pause' | 'finish' | 'abandon') => {
      // 暂停态点击「继续专注」无需重新验证密码或惊动队友
      if (action === 'pause' && active && !active.isRunning) {
        togglePause();
        return;
      }
      if (active?.forceLock && active.phase === 'focus') {
        if (active.coopLockRequired && mp.coopLockAvailable && mp.snapshot && mp.user) {
          setCoopUnlockAction(action);
          setCoopUnlockOpen(true);
          return;
        }
        setPendingAction(action);
        return;
      }
      if (action === 'pause') togglePause();
      else if (action === 'finish') finishNow();
      else openAbandonModal();
    },
    [active, finishNow, mp.coopLockAvailable, mp.snapshot, mp.user, openAbandonModal, togglePause],
  );

  // 原生锁屏遮罩拉起联锁解锁流程
  useEffect(() => {
    if (coopUnlockTriggerSeq <= 0 || !active?.coopLockRequired) return;
    clearCoopUnlockTrigger();
    setCoopUnlockAction('abandon');
    setCoopUnlockOpen(true);
  }, [active?.coopLockRequired, clearCoopUnlockTrigger, coopUnlockTriggerSeq]);

  // 顶部悬浮胶囊跨页触发锁机校验
  useEffect(() => {
    if (!guardedActionRequest) return;
    const req = guardedActionRequest;
    clearGuardedActionRequest();
    guardAction(req.action);
  }, [clearGuardedActionRequest, guardAction, guardedActionRequest]);

  // 审批生效消费已上移至 AppShell，本页仅负责关闭相关弹窗
  useEffect(() => {
    if (mp.approvedUnlockRequest && active && mp.approvedUnlockRequest.sessionId === active.sessionId) {
      setCoopUnlockOpen(false);
      setPendingAction(null);
    }
  }, [active, mp.approvedUnlockRequest]);

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === todayKey && !t.completed),
    [tasks, todayKey],
  );

  const activeTiming = active ? computeFocusTiming(active, nowMs) : null;
  const personalMode: RoomFocusMode =
    selectedMode === 'manual' ? 'pomodoro' : selectedMode;
  const effectiveRule = resolveEffectiveFocusRule(
    {
      mode: personalMode,
      durationMin:
        personalMode === 'pomodoro'
          ? pomodoroMin
          : personalMode === 'countdown'
            ? countdownMin
            : personalMode === 'micro5'
              ? 5
              : 0,
      strictMode: guard.strictMode,
      forceLock: guard.forceLock,
      leaveGraceSec: settings.leaveGraceSec,
    },
    mp.roomFocusConfig,
  );
  const shownMode: FocusMode = effectiveRule.mode;
  const previewTargetSec = effectiveRule.targetDurationSec;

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
    (shownMode === 'stopwatch' ? '心流正计时不打断' : '准备就绪，随时开卷');

  const handleStart = () => {
    const linked = todayTasks.find((t) => t.id === selectedTaskId);
    const canApplyForceLock = effectiveRule.forceLock && effectiveRule.mode !== 'stopwatch';
    if (canApplyForceLock && (settings.focusLockPinMode ?? 'custom') === 'custom' && !settings.focusLockPin) {
      toast('请先设置 4~6 位纯数字解锁密码', 'warning');
      setPinSetupOpen(true);
      return;
    }
    startFocus({
      mode: effectiveRule.mode,
      targetDurationSec: previewTargetSec,
      taskId: linked?.id,
      taskTitle: linked?.title || customTitle.trim() || (effectiveRule.mode === 'micro5' ? '5 分钟微起步' : '自由专注'),
      subjectId: linked?.subjectId || selectedSubjectId || 'other',
      strictMode: effectiveRule.strictMode || canApplyForceLock,
      forceLock: canApplyForceLock,
      coopLockRequired: Boolean(canApplyForceLock && mp.coopLockAvailable),
      leaveGraceSec: effectiveRule.leaveGraceSec,
    });
  };

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      {!active && (
        <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800/80">
          {MODE_TABS.map((m) => (
            <button
              key={m.key}
              type="button"
              disabled={effectiveRule.lockedByGroup && m.key !== shownMode}
              onClick={() => setSelectedMode(m.key)}
              className={`rounded-xl py-2 text-xs font-semibold transition disabled:opacity-40 ${
                shownMode === m.key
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
        selectedMode={shownMode}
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
          selectedMode={shownMode}
          pomodoroMin={effectiveRule.lockedByGroup && shownMode === 'pomodoro' ? effectiveRule.durationMin : pomodoroMin}
          pomodoroShortBreakMin={settings.pomodoroShortBreakMin}
          pomodoroLongBreakMin={settings.pomodoroLongBreakMin}
          countdownMin={effectiveRule.lockedByGroup && shownMode === 'countdown' ? effectiveRule.durationMin : countdownMin}
          todayTasks={todayTasks}
          subjectMap={subjectMap}
          selectedTaskId={selectedTaskId}
          selectedSubjectId={selectedSubjectId}
          customTitle={customTitle}
          leaveGraceSec={effectiveRule.leaveGraceSec}
          strictMode={effectiveRule.strictMode}
          forceLock={effectiveRule.forceLock}
          lockMotto={guard.lockMotto}
          allowedApps={guard.allowedApps}
          perms={guard.perms}
          lockedByGroup={
            effectiveRule.lockedByGroup && mp.snapshot
              ? {
                  teamName: mp.snapshot.room.name,
                  onGoMultiplayer: () => setActiveTab('multiplayer'),
                }
              : undefined
          }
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

      {active && active.phase === 'focus' && active.coopLockRequired && mp.coopLockAvailable && (
        <div
          onClick={() => {
            setCoopUnlockAction(mp.outgoingUnlockRequest?.action ?? 'abandon');
            setCoopUnlockOpen(true);
          }}
          className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span className="flex items-center gap-2 font-medium">
            {mp.outgoingUnlockRequest ? (
              <>
                <Clock className="h-4 w-4 shrink-0 text-amber-600" />
                <span>等待「{mp.outgoingUnlockRequest.targetNickname}」输密码协助解锁…</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                <span>共学双人联锁已生效：提前解锁需你 + 1 位指定队友各输密码</span>
              </>
            )}
          </span>
          <span className="shrink-0 font-bold text-amber-700 dark:text-amber-300">
            {mp.outgoingUnlockRequest ? '查看' : '了解'}
          </span>
        </div>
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
        cooldownKey={`focus_${active?.sessionId ?? 'verify'}`}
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

      {active && mp.snapshot && mp.user && (
        <CoopUnlockModal
          open={coopUnlockOpen}
          action={coopUnlockAction}
          sessionId={active.sessionId}
          expectedPin={active.activeLockPin ?? ''}
          pinMode={active.activeLockPinMode ?? 'custom'}
          lockMotto={active.lockMotto ?? guard.lockMotto}
          members={mp.snapshot.members}
          currentUserId={mp.user.id}
          pendingRequest={mp.outgoingUnlockRequest}
          onClose={() => setCoopUnlockOpen(false)}
          onSubmitRequest={mp.requestCoopUnlock}
          onCancelRequest={mp.cancelCoopUnlock}
        />
      )}
    </div>
  );
}
