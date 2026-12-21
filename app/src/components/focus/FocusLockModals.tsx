import { PinLockModal } from '../PinLockModal';
import { CoopUnlockModal } from './CoopUnlockModal';
import type { ActiveFocusState } from '../../types/models';
import type { RoomMemberView, UnlockAction, UnlockRequest } from '../../types/multiplayer';

interface FocusLockModalsProps {
  active: ActiveFocusState | null;
  pendingAction: 'pause' | 'finish' | 'abandon' | null;
  coopUnlockOpen: boolean;
  coopUnlockAction: UnlockAction;
  lockMotto: string;
  members?: RoomMemberView[];
  currentUserId?: string;
  pendingRequest: UnlockRequest | null;
  customPin?: string;
  defaultPinMode?: 'custom' | 'random';
  leaveRoomRandomPin?: string;
  allowLeaveRoomWithoutActive?: boolean;
  onCloseVerify: () => void;
  onVerifySuccess: () => void;
  onCloseCoop: () => void;
  onSubmitCoopRequest: (params: {
    targetUserId: string;
    action: UnlockAction;
    sessionId: string;
    reason?: string;
  }) => Promise<boolean>;
  onCancelCoopRequest: (requestId: string) => Promise<boolean>;
}

/** 统一渲染单人锁机密码校验弹窗与双人联锁/退房审批弹窗 */
export function FocusLockModals(props: FocusLockModalsProps) {
  const {
    active,
    pendingAction,
    coopUnlockOpen,
    coopUnlockAction,
    lockMotto,
    members,
    currentUserId,
    pendingRequest,
    customPin = '',
    defaultPinMode = 'custom',
    leaveRoomRandomPin = '',
    allowLeaveRoomWithoutActive = false,
    onCloseVerify,
    onVerifySuccess,
    onCloseCoop,
    onSubmitCoopRequest,
    onCancelCoopRequest,
  } = props;

  const showCoopModal =
    Boolean(members && currentUserId) &&
    (Boolean(active) || (allowLeaveRoomWithoutActive && coopUnlockAction === 'leave_room'));

  const coopExpectedPin =
    coopUnlockAction === 'leave_room'
      ? active?.forceLock && active.activeLockPin
        ? active.activeLockPin
        : defaultPinMode === 'random'
          ? leaveRoomRandomPin
          : customPin
      : active?.activeLockPin ?? '';

  const coopPinMode =
    allowLeaveRoomWithoutActive && !active?.forceLock
      ? defaultPinMode
      : active?.activeLockPinMode ?? 'custom';

  return (
    <>
      <PinLockModal
        open={pendingAction !== null}
        mode="verify"
        expectedPin={active?.activeLockPin ?? ''}
        pinMode={active?.activeLockPinMode ?? 'custom'}
        lockMotto={active?.lockMotto ?? lockMotto}
        cooldownKey={`focus_${active?.sessionId ?? 'verify'}`}
        actionLabel={
          pendingAction === 'pause'
            ? '暂停专注'
            : pendingAction === 'finish'
              ? '提前结算'
              : '放弃专注'
        }
        onClose={onCloseVerify}
        onSuccess={onVerifySuccess}
      />

      {showCoopModal && members && currentUserId && (
        <CoopUnlockModal
          open={coopUnlockOpen}
          action={coopUnlockAction}
          sessionId={active?.sessionId || 'leave_room'}
          expectedPin={coopExpectedPin}
          pinMode={coopPinMode}
          lockMotto={active?.lockMotto ?? lockMotto}
          members={members}
          currentUserId={currentUserId}
          pendingRequest={pendingRequest}
          onClose={onCloseCoop}
          onSubmitRequest={onSubmitCoopRequest}
          onCancelRequest={onCancelCoopRequest}
        />
      )}
    </>
  );
}
