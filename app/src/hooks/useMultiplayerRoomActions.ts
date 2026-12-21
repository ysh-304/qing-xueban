import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ActiveFocusState, AppSettings } from '../types/models';
import type {
  MultiplayerUser,
  RoomActiveRound,
  RoomFocusConfig,
  RoomSnapshot,
} from '../types/multiplayer';
import {
  closeRoom,
  createRoom,
  getMultiplayerExitBlockReason,
  joinRoom,
  kickMember,
  leaveRoom,
  MultiplayerApiError,
  normalizeServerUrl,
  pingServer,
  registerProfile,
  startRoomGroupFocus,
  stopRoomGroupFocus,
  updateProfile,
  updateRoom,
} from '../utils/multiplayerApi';

interface UseMultiplayerRoomActionsParams {
  serverUrl: string;
  token: string;
  snapshot: RoomSnapshot | null;
  activeRef: MutableRefObject<ActiveFocusState | null>;
  settingsRef: MutableRefObject<AppSettings>;
  userRef: MutableRefObject<MultiplayerUser | null>;
  snapshotRef: MutableRefObject<RoomSnapshot | null>;
  localStoppedRoundIdsRef: MutableRefObject<Set<string>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setErrorText: Dispatch<SetStateAction<string>>;
  setUser: Dispatch<SetStateAction<MultiplayerUser | null>>;
  applySnapshot: (next: RoomSnapshot | null) => void;
  clearJoinedRoomLocally: (clearRoomCode?: boolean) => void;
  clearUnlockRequests: () => void;
  exitGroupLock: () => void;
  sendPresenceNow: (force?: boolean) => Promise<void>;
  disconnectNow: () => void;
  joinActiveGroupRound: (roundOverride?: RoomActiveRound) => 'joined' | 'need_pin' | 'skipped';
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  toast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

/** 封装多人共学的档案、建房/加房、全组专注启停、踢人、关房、退房与重置服务端操作 */
export function useMultiplayerRoomActions(params: UseMultiplayerRoomActionsParams) {
  const {
    serverUrl,
    token,
    snapshot,
    activeRef,
    settingsRef,
    userRef,
    snapshotRef,
    localStoppedRoundIdsRef,
    setLoading,
    setErrorText,
    setUser,
    applySnapshot,
    clearJoinedRoomLocally,
    clearUnlockRequests,
    exitGroupLock,
    sendPresenceNow,
    disconnectNow,
    joinActiveGroupRound,
    updateSettings,
    toast,
  } = params;

  const testConnection = useCallback(
    async (rawUrl: string): Promise<boolean> => {
      try {
        const normalized = normalizeServerUrl(rawUrl);
        await pingServer(normalized);
        toast('服务端连接成功，可创建昵称档案', 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '连接失败', 'warning');
        return false;
      }
    },
    [toast],
  );

  const setupProfile = useCallback(
    async (rawUrl: string, nickname: string, avatarColor: string): Promise<boolean> => {
      setLoading(true);
      setErrorText('');
      try {
        const normalized = normalizeServerUrl(rawUrl);
        const res = await registerProfile(normalized, nickname.trim(), avatarColor);
        setUser(res.user);
        applySnapshot(null);
        await updateSettings({
          multiplayerServerUrl: normalized,
          multiplayerToken: res.token,
          multiplayerRoomCode: '',
          multiplayerRoomRole: '',
          multiplayerRoomMemberCount: 0,
          multiplayerAvatarColor: res.user.avatarColor,
          displayName: res.user.nickname,
          userId: res.user.id,
        });
        toast(`已连接共学服务端，你好 ${res.user.nickname}`, 'success');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '连接或创建档案失败';
        setErrorText(msg);
        toast(msg, 'warning');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot, setErrorText, setLoading, setUser, toast, updateSettings],
  );

  const renameProfile = useCallback(
    async (nickname: string, avatarColor?: string): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      try {
        const res = await updateProfile(serverUrl, token, { nickname, avatarColor });
        setUser(res.user);
        await updateSettings({
          displayName: res.user.nickname,
          multiplayerAvatarColor: res.user.avatarColor,
        });
        toast('共学昵称已更新', 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '更新失败', 'warning');
        return false;
      }
    },
    [serverUrl, setUser, token, toast, updateSettings],
  );

  const createTeam = useCallback(
    async (payload: {
      name: string;
      maxMembers: number;
      focusConfig?: Partial<RoomFocusConfig>;
    }): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      setLoading(true);
      try {
        const res = await createRoom(serverUrl, token, payload);
        applySnapshot(res.snapshot);
        await updateSettings({
          multiplayerRoomCode: res.snapshot.room.code,
          multiplayerRoomRole: 'owner',
          multiplayerRoomMemberCount: res.snapshot.members.length,
        });
        await sendPresenceNow(true);
        toast(`小队已创建，邀请码：${res.snapshot.room.code}`, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '创建小队失败', 'warning');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot, sendPresenceNow, serverUrl, setLoading, token, toast, updateSettings],
  );

  const joinTeam = useCallback(
    async (code: string): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      setLoading(true);
      try {
        const res = await joinRoom(serverUrl, token, code);
        applySnapshot(res.snapshot);
        await updateSettings({
          multiplayerRoomCode: res.snapshot.room.code,
          multiplayerRoomRole:
            userRef.current && res.snapshot.room.ownerId === userRef.current.id ? 'owner' : 'member',
          multiplayerRoomMemberCount: res.snapshot.members.length,
        });
        await sendPresenceNow(true);
        toast(`已加入「${res.snapshot.room.name}」`, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '加入小队失败', 'warning');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot, sendPresenceNow, serverUrl, setLoading, token, toast, updateSettings],
  );

  const updateTeam = useCallback(
    async (patch: {
      name?: string;
      maxMembers?: number;
      focusConfig?: Partial<RoomFocusConfig>;
    }): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        const res = await updateRoom(serverUrl, token, snapshot.room.code, patch);
        applySnapshot(res.snapshot);
        toast(patch.focusConfig ? '全组统一专注规则已保存' : '小队设置已更新', 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '更新小队设置失败', 'warning');
        return false;
      }
    },
    [applySnapshot, serverUrl, snapshot, token, toast],
  );

  const startGroupFocus = useCallback(
    async (focusConfig?: Partial<RoomFocusConfig>): Promise<'started' | 'need_pin' | 'failed'> => {
      if (!serverUrl || !token || !snapshot) return 'failed';
      const targetForceLock = Boolean(
        focusConfig?.mode === 'stopwatch'
          ? false
          : (focusConfig?.forceLock ?? snapshot.room.focusConfig?.forceLock ?? false),
      );
      const curSettings = settingsRef.current;
      const pinMode = curSettings.focusLockPinMode ?? 'custom';
      if (targetForceLock && pinMode === 'custom' && !curSettings.focusLockPin) {
        toast('全组开启了强制锁机，请先设置 4~6 位纯数字密码再发起', 'warning');
        return 'need_pin';
      }
      setLoading(true);
      try {
        const res = await startRoomGroupFocus(serverUrl, token, snapshot.room.code, focusConfig);
        applySnapshot(res.snapshot);
        joinActiveGroupRound(res.round);
        toast('已向全队发起同步专注倒计时', 'success');
        return 'started';
      } catch (err) {
        toast(err instanceof Error ? err.message : '发起全队专注失败', 'warning');
        return 'failed';
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot, joinActiveGroupRound, serverUrl, setLoading, settingsRef, snapshot, token, toast],
  );

  const stopGroupFocus = useCallback(async (): Promise<boolean> => {
    if (!serverUrl || !token || !snapshot) return false;
    const preRoundId = snapshot.room.activeRound?.id ?? null;
    if (preRoundId) localStoppedRoundIdsRef.current.add(preRoundId);
    setLoading(true);
    try {
      const res = await stopRoomGroupFocus(serverUrl, token, snapshot.room.code);
      if (res.stoppedRoundId) localStoppedRoundIdsRef.current.add(res.stoppedRoundId);
      applySnapshot(res.snapshot);
      if (res.stoppedRoundId && activeRef.current?.groupRoundId === res.stoppedRoundId) {
        exitGroupLock();
      }
      toast('已结束本轮全队专注', 'info');
      return true;
    } catch (err) {
      if (preRoundId) localStoppedRoundIdsRef.current.delete(preRoundId);
      toast(err instanceof Error ? err.message : '结束本轮失败', 'warning');
      return false;
    } finally {
      setLoading(false);
    }
  }, [activeRef, applySnapshot, exitGroupLock, localStoppedRoundIdsRef, serverUrl, setLoading, snapshot, token, toast]);

  const closeTeam = useCallback(async (): Promise<boolean> => {
    if (!serverUrl || !token || !snapshot) return false;
    setLoading(true);
    try {
      await closeRoom(serverUrl, token, snapshot.room.code);
      clearJoinedRoomLocally(true);
      toast('已关闭共学房间，全员已退出', 'info');
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '关闭房间失败', 'warning');
      return false;
    } finally {
      setLoading(false);
    }
  }, [clearJoinedRoomLocally, serverUrl, setLoading, snapshot, token, toast]);

  const leaveTeam = useCallback(async (): Promise<boolean> => {
    if (!serverUrl || !token || !snapshot) return false;
    const amOwner = Boolean(userRef.current && snapshot.room.ownerId === userRef.current.id);
    if (amOwner) return closeTeam();
    if (snapshot.members.length >= 2) {
      toast('退出房间需向房间内任意 1 位队友发起双人密码验证申请', 'warning');
      return false;
    }
    try {
      await leaveRoom(serverUrl, token, snapshot.room.code);
      clearJoinedRoomLocally(true);
      toast('已退出小队', 'info');
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '退出失败', 'warning');
      return false;
    }
  }, [clearJoinedRoomLocally, closeTeam, serverUrl, snapshot, token, toast, userRef]);

  const kickTeammate = useCallback(
    async (userId: string): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        await kickMember(serverUrl, token, snapshot.room.code, userId);
        toast('已将该成员移出小队', 'info');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '操作失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const resetServerConfig = useCallback(async (): Promise<boolean> => {
    const curSnap = snapshotRef.current;
    const curUser = userRef.current;
    const curSettings = settingsRef.current;
    const blockReason = getMultiplayerExitBlockReason({
      active: activeRef.current,
      snapshot: curSnap,
      userId: curUser?.id,
      savedRoomCode: curSettings.multiplayerRoomCode,
      savedRoomRole: curSettings.multiplayerRoomRole,
      savedMemberCount: curSettings.multiplayerRoomMemberCount,
    });
    if (blockReason) {
      toast(blockReason, 'warning');
      return false;
    }
    const curIsOwner = Boolean(curSnap && curUser && curSnap.room.ownerId === curUser.id);
    if (curSnap && serverUrl && token) {
      try {
        if (curIsOwner) await closeRoom(serverUrl, token, curSnap.room.code);
        else await leaveRoom(serverUrl, token, curSnap.room.code);
        exitGroupLock();
      } catch (err) {
        const ignorable =
          err instanceof MultiplayerApiError &&
          (err.status === 0 || err.status === 401 || err.status === 404);
        if (!ignorable) {
          toast(err instanceof Error ? err.message : '离开当前房间失败，请稍后重试', 'warning');
          return false;
        }
        exitGroupLock();
      }
    }
    disconnectNow();
    setUser(null);
    applySnapshot(null);
    clearUnlockRequests();
    setErrorText('');
    await updateSettings({
      multiplayerToken: '',
      multiplayerRoomCode: '',
      multiplayerRoomRole: '',
      multiplayerRoomMemberCount: 0,
    });
    toast(curIsOwner && curSnap ? '已关闭共学房间并断开服务端' : '已断开当前共学档案，可重新连接其他服务器', 'info');
    return true;
  }, [
    activeRef,
    applySnapshot,
    clearUnlockRequests,
    disconnectNow,
    exitGroupLock,
    serverUrl,
    setErrorText,
    setUser,
    settingsRef,
    snapshotRef,
    toast,
    token,
    updateSettings,
    userRef,
  ]);

  return {
    testConnection,
    setupProfile,
    renameProfile,
    createTeam,
    joinTeam,
    updateTeam,
    startGroupFocus,
    stopGroupFocus,
    closeTeam,
    leaveTeam,
    kickTeammate,
    resetServerConfig,
  };
}
