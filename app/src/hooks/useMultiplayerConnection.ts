import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionState,
  MultiplayerUser,
  PresenceReportPayload,
  RoomActiveRound,
  RoomSnapshot,
  UnlockRequest,
} from '../types/multiplayer';
import { playFocusChime, triggerHaptic } from '../utils/feedback';
import { pushPresence } from '../utils/multiplayerApi';
import { MultiplayerWsClient } from '../utils/multiplayerClient';
import { subscribeAppActive } from '../utils/appLifecycle';

interface UseMultiplayerConnectionParams {
  enabled: boolean;
  serverUrl: string;
  token: string;
  user: MultiplayerUser | null;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  buildPresence: () => PresenceReportPayload;
  refreshRoom: () => Promise<void>;
  onSnapshot: (snapshot: RoomSnapshot | null) => void;
  onErrorText: (text: string) => void;
  onResetLocalRoom: () => Promise<void>;
  onClearRoomState: () => void;
  onUnlockRequest: (req: UnlockRequest) => void;
  onUnlockResolved: (req: UnlockRequest) => void;
  onUnlockSync: (requests: UnlockRequest[]) => void;
  onGroupFocusStarted: (round: RoomActiveRound, snapshot: RoomSnapshot) => void;
  onGroupFocusStopped: (roundId: string | null, snapshot: RoomSnapshot) => void;
  onRoomClosed: (roomCode: string, closedByUserId: string, closedByNickname: string) => void;
  onKicked: (roomCode: string) => void;
  toast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

/** 管理共学 WebSocket 连接生命周期、防抖状态上报与断线重连补偿同步 */
export function useMultiplayerConnection(params: UseMultiplayerConnectionParams) {
  const {
    enabled,
    serverUrl,
    token,
    user,
    soundEnabled,
    vibrateEnabled,
    buildPresence,
    refreshRoom,
    onSnapshot,
    onErrorText,
    onResetLocalRoom,
    onClearRoomState,
    onUnlockRequest,
    onUnlockResolved,
    onUnlockSync,
    onGroupFocusStarted,
    onGroupFocusStopped,
    onRoomClosed,
    onKicked,
    toast,
  } = params;

  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const wsRef = useRef<MultiplayerWsClient | null>(null);
  const presenceTimerRef = useRef<number | null>(null);
  const lastPresenceJsonRef = useRef<string>('');
  const initialConnectHandledRef = useRef(false);

  const userRef = useRef(user);
  const soundRef = useRef(soundEnabled);
  const vibrateRef = useRef(vibrateEnabled);
  const refreshRoomRef = useRef(refreshRoom);
  const onSnapshotRef = useRef(onSnapshot);
  const onErrorTextRef = useRef(onErrorText);
  const onResetLocalRoomRef = useRef(onResetLocalRoom);
  const onClearRoomStateRef = useRef(onClearRoomState);
  const onUnlockRequestRef = useRef(onUnlockRequest);
  const onUnlockResolvedRef = useRef(onUnlockResolved);
  const onUnlockSyncRef = useRef(onUnlockSync);
  const onGroupFocusStartedRef = useRef(onGroupFocusStarted);
  const onGroupFocusStoppedRef = useRef(onGroupFocusStopped);
  const onRoomClosedRef = useRef(onRoomClosed);
  const onKickedRef = useRef(onKicked);
  const toastRef = useRef(toast);

  userRef.current = user;
  soundRef.current = soundEnabled;
  vibrateRef.current = vibrateEnabled;
  refreshRoomRef.current = refreshRoom;
  onSnapshotRef.current = onSnapshot;
  onErrorTextRef.current = onErrorText;
  onResetLocalRoomRef.current = onResetLocalRoom;
  onClearRoomStateRef.current = onClearRoomState;
  onUnlockRequestRef.current = onUnlockRequest;
  onUnlockResolvedRef.current = onUnlockResolved;
  onUnlockSyncRef.current = onUnlockSync;
  onGroupFocusStartedRef.current = onGroupFocusStarted;
  onGroupFocusStoppedRef.current = onGroupFocusStopped;
  onRoomClosedRef.current = onRoomClosed;
  onKickedRef.current = onKicked;
  toastRef.current = toast;

  const clearPresenceTimer = useCallback(() => {
    if (presenceTimerRef.current !== null) {
      window.clearTimeout(presenceTimerRef.current);
      presenceTimerRef.current = null;
    }
  }, []);

  const sendPresenceNow = useCallback(
    async (force = false) => {
      if (!enabled || !serverUrl || !token) return;
      const payload = buildPresence();
      const serialized = JSON.stringify(payload);
      if (!force && serialized === lastPresenceJsonRef.current) return;
      try {
        await pushPresence(serverUrl, token, payload);
        lastPresenceJsonRef.current = serialized;
      } catch {
        // 断网或服务端不可达时静默降级，不打断单人学习
      }
    },
    [buildPresence, enabled, serverUrl, token],
  );

  const sendPresenceNowRef = useRef(sendPresenceNow);
  sendPresenceNowRef.current = sendPresenceNow;

  const stopReconnect = useCallback(() => {
    wsRef.current?.stopReconnect();
  }, []);

  const disconnectNow = useCallback(() => {
    wsRef.current?.disconnect();
  }, []);

  // 严格静默门禁：关闭多人模式时立刻断开长连接并清理定时器；仅在启用态/地址/令牌变更时重建连接
  useEffect(() => {
    if (!enabled || !serverUrl || !token) {
      wsRef.current?.disconnect();
      wsRef.current = null;
      clearPresenceTimer();
      lastPresenceJsonRef.current = '';
      initialConnectHandledRef.current = false;
      setConnectionState('disconnected');
      if (!enabled) {
        onClearRoomStateRef.current();
      }
      return;
    }

    initialConnectHandledRef.current = false;
    const client = new MultiplayerWsClient({
      onStateChange: (st) => {
        setConnectionState(st);
        if (st === 'connected') {
          void sendPresenceNowRef.current(true);
          // 断线重连成功时补拉一次 /api/me，确保断线期审批结果与状态零丢失
          if (initialConnectHandledRef.current) {
            void refreshRoomRef.current();
          } else {
            initialConnectHandledRef.current = true;
          }
        }
      },
      onMessage: (msg) => {
        if (msg.type === 'room_snapshot') {
          onSnapshotRef.current(msg.snapshot);
          onErrorTextRef.current('');
        } else if (msg.type === 'unlock_sync') {
          onUnlockSyncRef.current(Array.isArray(msg.requests) ? msg.requests : []);
        } else if (msg.type === 'group_focus_started') {
          onSnapshotRef.current(msg.snapshot);
          onErrorTextRef.current('');
          onGroupFocusStartedRef.current(msg.round, msg.snapshot);
        } else if (msg.type === 'group_focus_stopped') {
          onSnapshotRef.current(msg.snapshot);
          onErrorTextRef.current('');
          onGroupFocusStoppedRef.current(msg.roundId, msg.snapshot);
        } else if (msg.type === 'room_closed') {
          onRoomClosedRef.current(msg.roomCode, msg.closedByUserId, msg.closedByNickname);
        } else if (msg.type === 'kicked') {
          onKickedRef.current(msg.roomCode);
        } else if (msg.type === 'unlock_request') {
          const req = msg.request;
          onUnlockRequestRef.current(req);
          const myId = userRef.current?.id;
          if (req.targetUserId === myId && req.status === 'pending') {
            playFocusChime(soundRef.current);
            triggerHaptic(vibrateRef.current, [140, 80, 140]);
            toastRef.current(
              req.action === 'leave_room'
                ? `${req.requesterNickname} 申请退出共学房间，请输密码审批`
                : `${req.requesterNickname} 邀请你输入密码协助解锁`,
              'warning',
            );
          }
        } else if (msg.type === 'unlock_resolved') {
          const req = msg.request;
          onUnlockResolvedRef.current(req);
          const myId = userRef.current?.id;
          if (req.requesterId === myId) {
            if (req.status === 'approved') {
              playFocusChime(soundRef.current);
              triggerHaptic(vibrateRef.current, [80, 60, 120]);
              if (req.action !== 'leave_room') {
                toastRef.current(`${req.targetNickname} 已输密码同意解锁`, 'success');
              }
            } else if (req.status === 'rejected') {
              toastRef.current(
                req.action === 'leave_room'
                  ? `${req.targetNickname} 暂未同意你的退房申请`
                  : `${req.targetNickname} 暂未同意本次解锁，请继续专注`,
                'warning',
              );
            }
          }
        }
      },
    });
    wsRef.current = client;
    void refreshRoomRef.current();
    client.connect(serverUrl, token);

    const unsubActive = subscribeAppActive(() => {
      client.reconnectNow();
      void refreshRoomRef.current();
    });

    return () => {
      unsubActive();
      clearPresenceTimer();
      client.disconnect();
      wsRef.current = null;
    };
  }, [clearPresenceTimer, enabled, serverUrl, token]);

  // 专注状态或今日/本周学习统计变化时，防抖 800ms 上报给小队
  useEffect(() => {
    if (!enabled || !serverUrl || !token || !user) return;
    clearPresenceTimer();
    presenceTimerRef.current = window.setTimeout(() => {
      presenceTimerRef.current = null;
      void sendPresenceNow(false);
    }, 800);
    return clearPresenceTimer;
  }, [clearPresenceTimer, enabled, sendPresenceNow, serverUrl, token, user]);

  return {
    connectionState,
    sendPresenceNow,
    stopReconnect,
    disconnectNow,
  };
}
