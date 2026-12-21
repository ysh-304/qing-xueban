import { useCallback, useEffect, useState } from 'react';
import type { ActiveFocusState } from '../types/models';
import type { UnlockAction, UnlockRequest } from '../types/multiplayer';
import { generateRandomPin } from '../utils/focusGuard';

interface UseFocusLockGateParams {
  active: ActiveFocusState | null;
  coopLockAvailable: boolean;
  hasRoomContext: boolean;
  approvedUnlockRequest: UnlockRequest | null;
  togglePause: () => void;
  finishNow: () => void;
  openAbandonModal: () => void;
}

/** 统一收口专注页与共学页的单人密码校验、双人联锁及退房审批弹窗状态 */
export function useFocusLockGate(params: UseFocusLockGateParams) {
  const {
    active,
    coopLockAvailable,
    hasRoomContext,
    approvedUnlockRequest,
    togglePause,
    finishNow,
    openAbandonModal,
  } = params;

  const [pendingAction, setPendingAction] = useState<'pause' | 'finish' | 'abandon' | null>(null);
  const [coopUnlockOpen, setCoopUnlockOpen] = useState(false);
  const [coopUnlockAction, setCoopUnlockAction] = useState<UnlockAction>('abandon');
  const [leaveRoomRandomPin, setLeaveRoomRandomPin] = useState('');

  // 审批生效消费在 AppShell 中执行，此处仅同步收起弹窗
  useEffect(() => {
    if (approvedUnlockRequest && active && approvedUnlockRequest.sessionId === active.sessionId) {
      setCoopUnlockOpen(false);
      setPendingAction(null);
    }
  }, [active, approvedUnlockRequest]);

  const guardAction = useCallback(
    (action: 'pause' | 'finish' | 'abandon') => {
      // 暂停态点击「继续专注」无需重新验证密码或惊动队友
      if (action === 'pause' && active && !active.isRunning) {
        togglePause();
        return;
      }
      if (active?.forceLock && active.phase === 'focus') {
        if (active.coopLockRequired && coopLockAvailable && hasRoomContext) {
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
    [active, coopLockAvailable, finishNow, hasRoomContext, openAbandonModal, togglePause],
  );

  const openCoopUnlock = useCallback((action: UnlockAction) => {
    setCoopUnlockAction(action);
    setCoopUnlockOpen(true);
  }, []);

  const openLeaveRoomUnlock = useCallback(
    (pinMode: 'custom' | 'random') => {
      if (pinMode === 'random' && !(active?.forceLock && active.activeLockPin)) {
        setLeaveRoomRandomPin(generateRandomPin(6));
      }
      setCoopUnlockAction('leave_room');
      setCoopUnlockOpen(true);
    },
    [active],
  );

  const closeVerifyPin = useCallback(() => setPendingAction(null), []);
  const closeCoopUnlock = useCallback(() => setCoopUnlockOpen(false), []);

  const confirmVerifyPin = useCallback(() => {
    const act = pendingAction;
    setPendingAction(null);
    if (act === 'pause') togglePause();
    else if (act === 'finish') finishNow();
    else if (act === 'abandon') openAbandonModal();
  }, [finishNow, openAbandonModal, pendingAction, togglePause]);

  return {
    pendingAction,
    coopUnlockOpen,
    coopUnlockAction,
    leaveRoomRandomPin,
    guardAction,
    openCoopUnlock,
    openLeaveRoomUnlock,
    closeVerifyPin,
    closeCoopUnlock,
    confirmVerifyPin,
  };
}
