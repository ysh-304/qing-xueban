import { useState } from 'react';
import { Grid2x2Check, KeyRound } from 'lucide-react';
import { useFocusClock } from '../../context/FocusContext';
import { computeFocusTiming } from '../../utils/dateAndStats';
import { computeGroupRoundTiming } from '../../utils/multiplayerApi';
import { ImmersiveClockModal } from '../focus/ImmersiveClockModal';
import { GroupFocusActiveCard } from './GroupFocusActiveCard';
import { GroupFocusConfigCard } from './GroupFocusConfigCard';
import type { ActiveFocusState } from '../../types/models';
import type { RoomActiveRound, RoomFocusConfig, UnlockRequest } from '../../types/multiplayer';

interface GroupFocusPanelProps {
  isOwner: boolean;
  teamName: string;
  roomConfig: RoomFocusConfig;
  activeRound: RoomActiveRound | null;
  serverOffsetMs: number;
  activeFocus: ActiveFocusState | null;
  coopLockAvailable: boolean;
  pendingUnlockRequest: UnlockRequest | null;
  allowedAppsCount: number;
  pinReady: boolean;
  pinMode: 'custom' | 'random';
  loading: boolean;
  onSaveConfig: (cfg: RoomFocusConfig) => Promise<boolean>;
  onStartGroupFocus: (cfg: RoomFocusConfig) => Promise<void>;
  onStopGroupFocus: () => Promise<void>;
  onJoinRound: () => void;
  onGuardAction: (action: 'pause' | 'finish' | 'abandon') => void;
  onOpenAllowedApps: () => void;
  onOpenPinSetup: () => void;
  onOpenCoopUnlock: () => void;
  fallbackMotto: string;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

export function GroupFocusPanel(props: GroupFocusPanelProps) {
  const {
    isOwner,
    teamName,
    roomConfig,
    activeRound,
    serverOffsetMs,
    activeFocus,
    coopLockAvailable,
    pendingUnlockRequest,
    allowedAppsCount,
    pinReady,
    pinMode,
    loading,
  } = props;
  const nowMs = useFocusClock();
  const [immersiveOpen, setImmersiveOpen] = useState(false);

  const roundTiming = activeRound ? computeGroupRoundTiming(activeRound, nowMs, serverOffsetMs) : null;
  const activeIsRunningFocus = Boolean(activeFocus && activeFocus.phase === 'focus');
  const activeRoundValid = Boolean(activeRound && roundTiming && !roundTiming.isExpired);
  const showActiveView = activeIsRunningFocus || activeRoundValid;

  const personalTiming = activeFocus ? computeFocusTiming(activeFocus, nowMs) : null;
  const displaySec =
    activeIsRunningFocus && activeFocus && personalTiming
      ? activeFocus.targetDurationSec > 0
        ? personalTiming.remainingSec
        : personalTiming.elapsedSec
      : activeRoundValid && activeRound && roundTiming
        ? activeRound.targetDurationSec > 0
          ? roundTiming.remainingSec
          : roundTiming.elapsedSec
        : 0;
  const progress =
    activeIsRunningFocus && activeFocus && personalTiming
      ? personalTiming.progress
      : activeRoundValid && activeRound && roundTiming && activeRound.targetDurationSec > 0
        ? Math.min(1, roundTiming.elapsedSec / activeRound.targetDurationSec)
        : 0.25;
  const needPinNotice = Boolean((activeRound?.forceLock ?? roomConfig.forceLock) && !pinReady);

  return (
    <section className="space-y-3.5 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {showActiveView ? (
        <GroupFocusActiveCard
          isOwner={isOwner}
          teamName={teamName}
          roomConfig={roomConfig}
          activeRound={activeRound}
          activeRoundValid={activeRoundValid}
          activeIsRunningFocus={activeIsRunningFocus}
          activeFocus={activeFocus}
          displaySec={displaySec}
          progress={progress}
          coopLockAvailable={coopLockAvailable}
          pendingUnlockRequest={pendingUnlockRequest}
          loading={loading}
          onOpenImmersive={() => setImmersiveOpen(true)}
          onJoinRound={props.onJoinRound}
          onGuardAction={props.onGuardAction}
          onOpenCoopUnlock={props.onOpenCoopUnlock}
          onStopGroupFocus={props.onStopGroupFocus}
        />
      ) : (
        <GroupFocusConfigCard
          isOwner={isOwner}
          roomConfig={roomConfig}
          loading={loading}
          onSaveConfig={props.onSaveConfig}
          onStartGroupFocus={props.onStartGroupFocus}
        />
      )}

      {/* 个人本机专属工具栏（白名单 App 与纯数字密码各自保存在本地） */}
      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={props.onOpenAllowedApps}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
        >
          <Grid2x2Check className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
          我的白名单 ({allowedAppsCount})
        </button>
        <button
          type="button"
          onClick={props.onOpenPinSetup}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold ${
            needPinNotice
              ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/60 dark:text-amber-300'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          {pinMode === 'random'
            ? '锁机口令：随机'
            : pinReady
              ? '个人密码：已设'
              : '请先设锁机密码'}
        </button>
      </div>

      <ImmersiveClockModal
        open={immersiveOpen && Boolean(activeIsRunningFocus && activeFocus)}
        active={activeFocus}
        displaySec={displaySec}
        progress={progress}
        fallbackMotto={props.fallbackMotto}
        onClose={() => setImmersiveOpen(false)}
        onTogglePause={() => props.onGuardAction('pause')}
        onLaunchAllowedApp={props.onLaunchAllowedApp}
      />
    </section>
  );
}
