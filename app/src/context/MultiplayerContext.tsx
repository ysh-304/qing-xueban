import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type {
  ConnectionState,
  MultiplayerUser,
  PresenceReportPayload,
  RoomActiveRound,
  RoomFocusConfig,
  RoomSnapshot,
  UnlockAction,
  UnlockRequest,
} from '../types/multiplayer';
import {
  closeRoom,
  computeGroupRoundTiming,
  computeLocalStudyStats,
  createRoom,
  fetchMe,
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
import { playFocusChime, triggerHaptic } from '../utils/feedback';
import { useMultiplayerConnection } from '../hooks/useMultiplayerConnection';
import { useCoopUnlock } from '../hooks/useCoopUnlock';
import { useAppData } from './AppDataContext';
import { useFocus } from './FocusContext';

const DEFAULT_GROUP_FOCUS_CONFIG: RoomFocusConfig = {
  mode: 'pomodoro',
  durationMin: 25,
  strictMode: true,
  forceLock: false,
  leaveGraceSec: 20,
  taskTitle: '',
};

interface MultiplayerContextValue {
  enabled: boolean;
  serverUrl: string;
  token: string;
  connectionState: ConnectionState;
  loading: boolean;
  errorText: string;
  user: MultiplayerUser | null;
  snapshot: RoomSnapshot | null;
  isOwner: boolean;
  roomFocusConfig: RoomFocusConfig | null;
  activeGroupRound: RoomActiveRound | null;
  serverOffsetMs: number;
  pendingPinJoinRound: RoomActiveRound | null;
  unreadCount: number;
  onlineMemberCount: number;
  coopLockAvailable: boolean;
  coopLockActive: boolean;
  unlockRequests: UnlockRequest[];
  incomingUnlockRequests: UnlockRequest[];
  outgoingUnlockRequest: UnlockRequest | null;
  approvedUnlockRequest: UnlockRequest | null;
  clearPendingPinJoinRound: () => void;
  consumeApprovedUnlock: (requestId: string) => void;
  requestCoopUnlock: (params: {
    targetUserId: string;
    action: UnlockAction;
    sessionId: string;
    reason?: string;
  }) => Promise<boolean>;
  respondCoopUnlock: (requestId: string, decision: 'approve' | 'reject') => Promise<boolean>;
  cancelCoopUnlock: (requestId: string) => Promise<boolean>;
  testConnection: (rawUrl: string) => Promise<boolean>;
  setupProfile: (rawUrl: string, nickname: string, avatarColor: string) => Promise<boolean>;
  renameProfile: (nickname: string, avatarColor?: string) => Promise<boolean>;
  createTeam: (payload: {
    name: string;
    maxMembers: number;
    focusConfig?: Partial<RoomFocusConfig>;
  }) => Promise<boolean>;
  joinTeam: (code: string) => Promise<boolean>;
  updateTeam: (patch: {
    name?: string;
    maxMembers?: number;
    focusConfig?: Partial<RoomFocusConfig>;
  }) => Promise<boolean>;
  startGroupFocus: (focusConfig?: Partial<RoomFocusConfig>) => Promise<'started' | 'need_pin' | 'failed'>;
  stopGroupFocus: () => Promise<boolean>;
  joinActiveGroupRound: (roundOverride?: RoomActiveRound) => 'joined' | 'need_pin' | 'skipped';
  closeTeam: () => Promise<boolean>;
  leaveTeam: () => Promise<boolean>;
  kickTeammate: (userId: string) => Promise<boolean>;
  refreshRoom: () => Promise<void>;
  resetServerConfig: () => Promise<boolean>;
}

const MultiplayerContext = createContext<MultiplayerContextValue | null>(null);

export function MultiplayerProvider({ children }: { children: React.ReactNode }) {
  const {
    todayKey,
    settings,
    sessions,
    tasks,
    dailySummaries,
    streakInfo,
    subjectMap,
    updateSettings,
    toast,
  } = useAppData();
  const { active, startFocus, exitGroupLockOnRoomEnded, setActiveCoopLockRequired } = useFocus();

  const enabled = Boolean(settings.multiplayerEnabled);
  const serverUrl = settings.multiplayerServerUrl ?? '';
  const token = settings.multiplayerToken ?? '';

  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [user, setUser] = useState<MultiplayerUser | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [pendingPinJoinRound, setPendingPinJoinRound] = useState<RoomActiveRound | null>(null);

  const activeRef = useRef(active);
  const settingsRef = useRef(settings);
  const userRef = useRef(user);
  const snapshotRef = useRef(snapshot);
  const serverOffsetMsRef = useRef(serverOffsetMs);
  const handledRoundIdsRef = useRef<Set<string>>(new Set());
  const localStoppedRoundIdsRef = useRef<Set<string>>(new Set());
  const updateSettingsRef = useRef(updateSettings);
  const toastRef = useRef(toast);
  const startFocusRef = useRef(startFocus);
  const exitGroupLockRef = useRef(exitGroupLockOnRoomEnded);
  const stopReconnectRef = useRef<() => void>(() => {});

  activeRef.current = active;
  settingsRef.current = settings;
  userRef.current = user;
  snapshotRef.current = snapshot;
  serverOffsetMsRef.current = serverOffsetMs;
  updateSettingsRef.current = updateSettings;
  toastRef.current = toast;
  startFocusRef.current = startFocus;
  exitGroupLockRef.current = exitGroupLockOnRoomEnded;

  const applySnapshot = useCallback((next: RoomSnapshot | null) => {
    setSnapshot(next);
    snapshotRef.current = next;
    if (next && Number.isFinite(next.serverTime)) {
      const offset = next.serverTime - Date.now();
      setServerOffsetMs(offset);
      serverOffsetMsRef.current = offset;
    }
  }, []);

  const coop = useCoopUnlock({
    enabled,
    serverUrl,
    token,
    user,
    snapshot,
    active,
    setActiveCoopLockRequired,
    toast,
  });
  const coopAvailableRef = useRef(coop.coopLockAvailable);
  coopAvailableRef.current = coop.coopLockAvailable;

  const clearPendingPinJoinRound = useCallback(() => {
    setPendingPinJoinRound(null);
  }, []);

  const joinActiveGroupRound = useCallback(
    (roundOverride?: RoomActiveRound): 'joined' | 'need_pin' | 'skipped' => {
      const snap = snapshotRef.current;
      const round = roundOverride ?? snap?.room.activeRound ?? null;
      if (!round) return 'skipped';
      if (activeRef.current && activeRef.current.phase === 'focus') {
        handledRoundIdsRef.current.add(round.id);
        return 'skipped';
      }
      const timing = computeGroupRoundTiming(round, Date.now(), serverOffsetMsRef.current);
      if (round.targetDurationSec > 0 && (timing.isExpired || timing.remainingSec < 5)) {
        toastRef.current('本轮全队专注即将结束，可等待下一轮开始', 'info');
        handledRoundIdsRef.current.add(round.id);
        return 'skipped';
      }
      const curSettings = settingsRef.current;
      const pinMode = curSettings.focusLockPinMode ?? 'custom';
      if (round.forceLock && pinMode === 'custom' && !curSettings.focusLockPin) {
        setPendingPinJoinRound(round);
        handledRoundIdsRef.current.add(round.id);
        toastRef.current('全组开启了强制锁机，请先设置 4~6 位纯数字密码再加入本轮', 'warning');
        return 'need_pin';
      }
      const teamLabel = snap?.room.name || '小队';
      const ok = startFocusRef.current({
        mode: round.mode,
        targetDurationSec: round.targetDurationSec > 0 ? timing.remainingSec : 0,
        taskTitle: round.taskTitle || `${teamLabel} · 同频专注`,
        subjectId: 'other',
        strictMode: round.strictMode,
        forceLock: round.forceLock,
        coopLockRequired: Boolean(round.forceLock && coopAvailableRef.current),
        leaveGraceSec: round.leaveGraceSec,
        groupRoundId: round.id,
        navigateToFocus: false,
      });
      if (!ok) return 'skipped';
      handledRoundIdsRef.current.add(round.id);
      setPendingPinJoinRound(null);
      playFocusChime(curSettings.soundEnabled);
      triggerHaptic(curSettings.vibrateEnabled, [60, 40, 60]);
      return 'joined';
    },
    [],
  );

  const handleGroupFocusStarted = useCallback(
    (round: RoomActiveRound, nextSnapshot: RoomSnapshot) => {
      applySnapshot(nextSnapshot);
      if (handledRoundIdsRef.current.has(round.id) || activeRef.current) return;
      const res = joinActiveGroupRound(round);
      if (res === 'joined' && round.startedBy !== userRef.current?.id) {
        toastRef.current('房主已发起全队专注，已为你同步进入倒计时', 'success');
      }
    },
    [applySnapshot, joinActiveGroupRound],
  );

  const handleGroupFocusStopped = useCallback(
    (roundId: string | null, nextSnapshot: RoomSnapshot) => {
      applySnapshot(nextSnapshot);
      const isLocalStop = Boolean(roundId && localStoppedRoundIdsRef.current.delete(roundId));
      if (roundId && activeRef.current?.groupRoundId === roundId) {
        exitGroupLockRef.current();
        if (!isLocalStop) {
          toastRef.current('房主已结束本轮全队专注', 'info');
        }
      }
    },
    [applySnapshot],
  );

  const handleRoomClosed = useCallback(
    (_roomCode: string, closedByUserId: string, closedByNickname: string) => {
      applySnapshot(null);
      setPendingPinJoinRound(null);
      coop.clearUnlockRequests();
      exitGroupLockRef.current();
      void updateSettingsRef.current({ multiplayerRoomCode: '' });
      if (closedByUserId !== userRef.current?.id) {
        toastRef.current(`房主「${closedByNickname}」已关闭共学房间，全员已退出`, 'info');
      }
    },
    [applySnapshot, coop.clearUnlockRequests],
  );

  const handleKicked = useCallback(
    (roomCode: string) => {
      applySnapshot(null);
      setPendingPinJoinRound(null);
      coop.clearUnlockRequests();
      exitGroupLockRef.current();
      void updateSettingsRef.current({ multiplayerRoomCode: '' });
      toastRef.current(`你已被房主移出共学房间 ${roomCode}`, 'warning');
    },
    [applySnapshot, coop.clearUnlockRequests],
  );

  const handleUnlockResolved = useCallback(
    (req: UnlockRequest) => {
      coop.upsertUnlockRequest(req);
      if (
        req.requesterId === userRef.current?.id &&
        req.action === 'leave_room' &&
        req.status === 'approved'
      ) {
        applySnapshot(null);
        setPendingPinJoinRound(null);
        coop.clearUnlockRequests();
        exitGroupLockRef.current();
        void updateSettingsRef.current({ multiplayerRoomCode: '' });
        toastRef.current(`${req.targetNickname} 已输密码同意，你已退出该共学房间`, 'success');
      }
    },
    [applySnapshot, coop.clearUnlockRequests, coop.upsertUnlockRequest],
  );

  const buildCurrentPresence = useCallback((): PresenceReportPayload => {
    const stats = computeLocalStudyStats({
      todayKey,
      sessions,
      tasks,
      dailySummaries,
      streakDays: streakInfo.currentStreak,
    });
    const ruleAllowedNames = (
      active?.forceLock ? active.allowedApps ?? [] : settings.focusAllowedApps ?? []
    )
      .map((a) => a.appName?.trim())
      .filter((s): s is string => Boolean(s));
    const leaveGraceSec = active?.leaveGraceSec ?? settings.leaveGraceSec ?? 20;
    const forceLockEnabled = Boolean(active ? active.forceLock : settings.forceLockDefault);
    if (!active) {
      return {
        status: 'idle',
        taskTitle: '',
        subjectName: '',
        subjectColor: '#2563EB',
        startedAt: null,
        targetDurationSec: 0,
        strictMode: false,
        forceLock: false,
        forceLockEnabled,
        leaveGraceSec,
        allowedAppNames: ruleAllowedNames,
        ...stats,
      };
    }
    const sub = subjectMap.get(active.subjectId);
    const status =
      active.phase === 'break' ? 'break' : active.isRunning ? 'focusing' : 'paused';
    return {
      status,
      taskTitle: active.taskTitle,
      subjectName: active.phase === 'break' ? '休息' : sub?.name ?? '自由专注',
      subjectColor: sub?.color ?? '#2563EB',
      startedAt: active.startedAt,
      targetDurationSec: active.targetDurationSec,
      strictMode: active.strictMode,
      forceLock: Boolean(active.forceLock),
      forceLockEnabled,
      leaveGraceSec,
      allowedAppNames: ruleAllowedNames,
      ...stats,
    };
  }, [
    active,
    dailySummaries,
    sessions,
    settings.focusAllowedApps,
    settings.forceLockDefault,
    settings.leaveGraceSec,
    streakInfo.currentStreak,
    subjectMap,
    tasks,
    todayKey,
  ]);

  const refreshRoom = useCallback(async () => {
    if (!enabled || !serverUrl || !token) return;
    setLoading(true);
    setErrorText('');
    try {
      const hadRoomBefore = Boolean(snapshotRef.current);
      const me = await fetchMe(serverUrl, token);
      setUser(me.user);
      applySnapshot(me.snapshot);
      coop.replaceUnlockRequests(Array.isArray(me.unlockRequests) ? me.unlockRequests : []);
      if (hadRoomBefore && !me.snapshot) {
        setPendingPinJoinRound(null);
        exitGroupLockRef.current();
      }
      if (me.snapshot?.room.code !== settings.multiplayerRoomCode) {
        await updateSettingsRef.current({ multiplayerRoomCode: me.snapshot?.room.code ?? '' });
      }
    } catch (err) {
      if (err instanceof MultiplayerApiError && err.status === 401) {
        stopReconnectRef.current();
        setUser(null);
        applySnapshot(null);
        coop.clearUnlockRequests();
        await updateSettingsRef.current({ multiplayerToken: '', multiplayerRoomCode: '' });
        toastRef.current('登录凭证已失效，请重新填写昵称连接', 'warning');
      } else {
        setErrorText(err instanceof Error ? err.message : '同步小队信息失败');
      }
    } finally {
      setLoading(false);
    }
  }, [
    applySnapshot,
    coop.clearUnlockRequests,
    coop.replaceUnlockRequests,
    enabled,
    serverUrl,
    settings.multiplayerRoomCode,
    token,
  ]);

  const handleClearRoomState = useCallback(() => {
    applySnapshot(null);
    setUser(null);
    setPendingPinJoinRound(null);
    coop.clearUnlockRequests();
    setErrorText('');
  }, [applySnapshot, coop.clearUnlockRequests]);

  const handleResetLocalRoom = useCallback(async () => {
    await updateSettingsRef.current({ multiplayerRoomCode: '' });
  }, []);

  const conn = useMultiplayerConnection({
    enabled,
    serverUrl,
    token,
    user,
    soundEnabled: settings.soundEnabled,
    vibrateEnabled: settings.vibrateEnabled,
    buildPresence: buildCurrentPresence,
    refreshRoom,
    onSnapshot: applySnapshot,
    onErrorText: setErrorText,
    onResetLocalRoom: handleResetLocalRoom,
    onClearRoomState: handleClearRoomState,
    onUnlockRequest: coop.upsertUnlockRequest,
    onUnlockResolved: handleUnlockResolved,
    onUnlockSync: coop.replaceUnlockRequests,
    onGroupFocusStarted: handleGroupFocusStarted,
    onGroupFocusStopped: handleGroupFocusStopped,
    onRoomClosed: handleRoomClosed,
    onKicked: handleKicked,
    toast,
  });
  stopReconnectRef.current = conn.stopReconnect;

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
    [applySnapshot, toast, updateSettings],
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
    [serverUrl, token, toast, updateSettings],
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
        await updateSettings({ multiplayerRoomCode: res.snapshot.room.code });
        await conn.sendPresenceNow(true);
        toast(`小队已创建，邀请码：${res.snapshot.room.code}`, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '创建小队失败', 'warning');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot, conn.sendPresenceNow, serverUrl, token, toast, updateSettings],
  );

  const joinTeam = useCallback(
    async (code: string): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      setLoading(true);
      try {
        const res = await joinRoom(serverUrl, token, code);
        applySnapshot(res.snapshot);
        await updateSettings({ multiplayerRoomCode: res.snapshot.room.code });
        await conn.sendPresenceNow(true);
        toast(`已加入「${res.snapshot.room.name}」`, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '加入小队失败', 'warning');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot, conn.sendPresenceNow, serverUrl, token, toast, updateSettings],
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
    [applySnapshot, joinActiveGroupRound, serverUrl, snapshot, token, toast],
  );

  const stopGroupFocus = useCallback(async (): Promise<boolean> => {
    if (!serverUrl || !token || !snapshot) return false;
    setLoading(true);
    try {
      const res = await stopRoomGroupFocus(serverUrl, token, snapshot.room.code);
      if (res.stoppedRoundId) {
        localStoppedRoundIdsRef.current.add(res.stoppedRoundId);
      }
      applySnapshot(res.snapshot);
      if (res.stoppedRoundId && activeRef.current?.groupRoundId === res.stoppedRoundId) {
        exitGroupLockRef.current();
      }
      toast('已结束本轮全队专注', 'info');
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '结束本轮失败', 'warning');
      return false;
    } finally {
      setLoading(false);
    }
  }, [applySnapshot, serverUrl, snapshot, token, toast]);

  const closeTeam = useCallback(async (): Promise<boolean> => {
    if (!serverUrl || !token || !snapshot) return false;
    setLoading(true);
    try {
      await closeRoom(serverUrl, token, snapshot.room.code);
      applySnapshot(null);
      setPendingPinJoinRound(null);
      coop.clearUnlockRequests();
      exitGroupLockRef.current();
      await updateSettings({ multiplayerRoomCode: '' });
      toast('已关闭共学房间，全员已退出', 'info');
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '关闭房间失败', 'warning');
      return false;
    } finally {
      setLoading(false);
    }
  }, [applySnapshot, coop.clearUnlockRequests, serverUrl, snapshot, token, toast, updateSettings]);

  const leaveTeam = useCallback(async (): Promise<boolean> => {
    if (!serverUrl || !token || !snapshot) return false;
    const amOwner = Boolean(userRef.current && snapshot.room.ownerId === userRef.current.id);
    if (amOwner) {
      return closeTeam();
    }
    if (snapshot.members.length >= 2) {
      toast('退出房间需向房间内任意 1 位队友发起双人密码验证申请', 'warning');
      return false;
    }
    try {
      await leaveRoom(serverUrl, token, snapshot.room.code);
      applySnapshot(null);
      setPendingPinJoinRound(null);
      coop.clearUnlockRequests();
      exitGroupLockRef.current();
      await updateSettings({ multiplayerRoomCode: '' });
      toast('已退出小队', 'info');
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '退出失败', 'warning');
      return false;
    }
  }, [applySnapshot, closeTeam, coop.clearUnlockRequests, serverUrl, snapshot, token, toast, updateSettings]);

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
    const curIsOwner = Boolean(curSnap && curUser && curSnap.room.ownerId === curUser.id);
    if (curSnap && !curIsOwner && curSnap.members.length >= 2) {
      toast('普通成员退出房间需先向任意 1 位队友发起双人密码申请，退房后再切换服务器', 'warning');
      return false;
    }
    if (curSnap && serverUrl && token) {
      try {
        if (curIsOwner) {
          await closeRoom(serverUrl, token, curSnap.room.code);
        } else {
          await leaveRoom(serverUrl, token, curSnap.room.code);
        }
        exitGroupLockRef.current();
      } catch (err) {
        const ignorable =
          err instanceof MultiplayerApiError &&
          (err.status === 0 || err.status === 401 || err.status === 404);
        if (!ignorable) {
          toast(err instanceof Error ? err.message : '离开当前房间失败，请稍后重试', 'warning');
          return false;
        }
        exitGroupLockRef.current();
      }
    }
    conn.disconnectNow();
    setUser(null);
    applySnapshot(null);
    setPendingPinJoinRound(null);
    coop.clearUnlockRequests();
    setErrorText('');
    await updateSettings({ multiplayerToken: '', multiplayerRoomCode: '' });
    toast(curIsOwner && curSnap ? '已关闭共学房间并断开服务端' : '已断开当前共学档案，可重新连接其他服务器', 'info');
    return true;
  }, [applySnapshot, conn.disconnectNow, coop.clearUnlockRequests, serverUrl, toast, token, updateSettings]);

  const isOwner = Boolean(snapshot && user && snapshot.room.ownerId === user.id);

  const roomFocusConfig: RoomFocusConfig | null =
    enabled && snapshot ? (snapshot.room.focusConfig ?? DEFAULT_GROUP_FOCUS_CONFIG) : null;
  const activeGroupRound: RoomActiveRound | null =
    enabled && snapshot ? (snapshot.room.activeRound ?? null) : null;

  const unreadCount = enabled ? coop.incomingUnlockRequests.length : 0;

  const onlineMemberCount = useMemo(
    () => (snapshot ? snapshot.members.filter((m) => m.online).length : 0),
    [snapshot],
  );

  const value = useMemo<MultiplayerContextValue>(
    () => ({
      enabled,
      serverUrl,
      token,
      connectionState: conn.connectionState,
      loading,
      errorText,
      user,
      snapshot,
      isOwner,
      roomFocusConfig,
      activeGroupRound,
      serverOffsetMs,
      pendingPinJoinRound,
      unreadCount,
      onlineMemberCount,
      coopLockAvailable: coop.coopLockAvailable,
      coopLockActive: coop.coopLockActive,
      unlockRequests: coop.unlockRequests,
      incomingUnlockRequests: coop.incomingUnlockRequests,
      outgoingUnlockRequest: coop.outgoingUnlockRequest,
      approvedUnlockRequest: coop.approvedUnlockRequest,
      clearPendingPinJoinRound,
      consumeApprovedUnlock: coop.consumeApprovedUnlock,
      requestCoopUnlock: coop.requestCoopUnlock,
      respondCoopUnlock: coop.respondCoopUnlock,
      cancelCoopUnlock: coop.cancelCoopUnlock,
      testConnection,
      setupProfile,
      renameProfile,
      createTeam,
      joinTeam,
      updateTeam,
      startGroupFocus,
      stopGroupFocus,
      joinActiveGroupRound,
      closeTeam,
      leaveTeam,
      kickTeammate,
      refreshRoom,
      resetServerConfig,
    }),
    [
      enabled,
      serverUrl,
      token,
      conn.connectionState,
      loading,
      errorText,
      user,
      snapshot,
      isOwner,
      roomFocusConfig,
      activeGroupRound,
      serverOffsetMs,
      pendingPinJoinRound,
      unreadCount,
      onlineMemberCount,
      coop.coopLockAvailable,
      coop.coopLockActive,
      coop.unlockRequests,
      coop.incomingUnlockRequests,
      coop.outgoingUnlockRequest,
      coop.approvedUnlockRequest,
      clearPendingPinJoinRound,
      coop.consumeApprovedUnlock,
      coop.requestCoopUnlock,
      coop.respondCoopUnlock,
      coop.cancelCoopUnlock,
      testConnection,
      setupProfile,
      renameProfile,
      createTeam,
      joinTeam,
      updateTeam,
      startGroupFocus,
      stopGroupFocus,
      joinActiveGroupRound,
      closeTeam,
      leaveTeam,
      kickTeammate,
      refreshRoom,
      resetServerConfig,
    ],
  );

  return <MultiplayerContext.Provider value={value}>{children}</MultiplayerContext.Provider>;
}

export function useMultiplayer(): MultiplayerContextValue {
  const ctx = useContext(MultiplayerContext);
  if (!ctx) throw new Error('useMultiplayer 必须在 MultiplayerProvider 内使用');
  return ctx;
}
