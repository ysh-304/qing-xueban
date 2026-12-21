import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PlanTemplate } from '../types/models';
import type {
  ConnectionState,
  InteractionKind,
  MultiplayerUser,
  PresenceReportPayload,
  RoomSnapshot,
  UnlockAction,
  UnlockRequest,
} from '../types/multiplayer';
import {
  computeLocalStudyStats,
  createRoom,
  deleteRoomTemplate,
  fetchMe,
  joinRoom,
  kickMember,
  leaveRoom,
  MultiplayerApiError,
  normalizeServerUrl,
  pingServer,
  registerProfile,
  sendInteraction,
  shareRoomTemplate,
  updateProfile,
  updateRoom,
} from '../utils/multiplayerApi';
import { useMultiplayerConnection } from '../hooks/useMultiplayerConnection';
import { useCoopUnlock } from '../hooks/useCoopUnlock';
import { useAppData } from './AppDataContext';
import { useFocus } from './FocusContext';

const LAST_READ_TS_KEY = 'qxb_mp_last_read_ts';

function readLastReadTs(): number {
  try {
    const raw = localStorage.getItem(LAST_READ_TS_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

function writeLastReadTs(ts: number): void {
  try {
    localStorage.setItem(LAST_READ_TS_KEY, String(ts));
  } catch {
    // 忽略本地存储异常
  }
}

interface MultiplayerContextValue {
  enabled: boolean;
  serverUrl: string;
  token: string;
  connectionState: ConnectionState;
  loading: boolean;
  errorText: string;
  user: MultiplayerUser | null;
  snapshot: RoomSnapshot | null;
  unreadCount: number;
  onlineMemberCount: number;
  coopLockAvailable: boolean;
  coopLockActive: boolean;
  unlockRequests: UnlockRequest[];
  incomingUnlockRequests: UnlockRequest[];
  outgoingUnlockRequest: UnlockRequest | null;
  approvedUnlockRequest: UnlockRequest | null;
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
  createTeam: (payload: { name: string; maxMembers: number; weeklyGoalMin: number }) => Promise<boolean>;
  joinTeam: (code: string) => Promise<boolean>;
  updateTeam: (patch: { name?: string; maxMembers?: number; weeklyGoalMin?: number }) => Promise<boolean>;
  leaveTeam: () => Promise<boolean>;
  kickTeammate: (userId: string) => Promise<boolean>;
  interactWithMember: (params: {
    toUserId?: string | null;
    kind: InteractionKind;
    message?: string;
  }) => Promise<boolean>;
  publishTemplateToRoom: (tpl: PlanTemplate) => Promise<boolean>;
  removeRoomTemplate: (templateId: string) => Promise<boolean>;
  refreshRoom: () => Promise<void>;
  markInteractionsRead: () => void;
  resetServerConfig: () => Promise<void>;
}

const MultiplayerContext = createContext<MultiplayerContextValue | null>(null);

export function MultiplayerProvider({ children }: { children: React.ReactNode }) {
  const {
    todayKey,
    activeTab,
    settings,
    sessions,
    tasks,
    dailySummaries,
    streakInfo,
    subjectMap,
    updateSettings,
    toast,
  } = useAppData();
  const { active, setActiveCoopLockRequired } = useFocus();

  const enabled = Boolean(settings.multiplayerEnabled);
  const serverUrl = settings.multiplayerServerUrl ?? '';
  const token = settings.multiplayerToken ?? '';

  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [user, setUser] = useState<MultiplayerUser | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [lastReadTs, setLastReadTs] = useState<number>(() => readLastReadTs());

  const updateSettingsRef = useRef(updateSettings);
  const toastRef = useRef(toast);
  const stopReconnectRef = useRef<() => void>(() => {});
  updateSettingsRef.current = updateSettings;
  toastRef.current = toast;

  const markInteractionsRead = useCallback(() => {
    const now = Date.now();
    setLastReadTs(now);
    writeLastReadTs(now);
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
      const me = await fetchMe(serverUrl, token);
      setUser(me.user);
      setSnapshot(me.snapshot);
      coop.replaceUnlockRequests(Array.isArray(me.unlockRequests) ? me.unlockRequests : []);
      if (me.snapshot?.room.code !== settings.multiplayerRoomCode) {
        await updateSettingsRef.current({ multiplayerRoomCode: me.snapshot?.room.code ?? '' });
      }
    } catch (err) {
      if (err instanceof MultiplayerApiError && err.status === 401) {
        stopReconnectRef.current();
        setUser(null);
        setSnapshot(null);
        coop.clearUnlockRequests();
        await updateSettingsRef.current({ multiplayerToken: '', multiplayerRoomCode: '' });
        toastRef.current('登录凭证已失效，请重新填写昵称连接', 'warning');
      } else {
        setErrorText(err instanceof Error ? err.message : '同步小队信息失败');
      }
    } finally {
      setLoading(false);
    }
  }, [coop.clearUnlockRequests, coop.replaceUnlockRequests, enabled, serverUrl, token, settings.multiplayerRoomCode]);

  const handleClearRoomState = useCallback(() => {
    setSnapshot(null);
    setUser(null);
    coop.clearUnlockRequests();
    setErrorText('');
  }, [coop.clearUnlockRequests]);

  const handleResetLocalRoom = useCallback(async () => {
    await updateSettingsRef.current({ multiplayerRoomCode: '' });
  }, []);

  const conn = useMultiplayerConnection({
    enabled,
    serverUrl,
    token,
    activeTab,
    user,
    soundEnabled: settings.soundEnabled,
    vibrateEnabled: settings.vibrateEnabled,
    buildPresence: buildCurrentPresence,
    refreshRoom,
    onSnapshot: setSnapshot,
    onErrorText: setErrorText,
    onResetLocalRoom: handleResetLocalRoom,
    onClearRoomState: handleClearRoomState,
    onUnlockRequest: coop.upsertUnlockRequest,
    onUnlockResolved: coop.upsertUnlockRequest,
    onUnlockSync: coop.replaceUnlockRequests,
    onMarkRead: markInteractionsRead,
    toast,
  });
  stopReconnectRef.current = conn.stopReconnect;

  // 切进共学页面时自动消除未读提醒
  useEffect(() => {
    if (enabled && activeTab === 'multiplayer' && snapshot) {
      markInteractionsRead();
    }
  }, [activeTab, enabled, markInteractionsRead, snapshot]);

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
        setSnapshot(null);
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
    [toast, updateSettings],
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
    async (payload: { name: string; maxMembers: number; weeklyGoalMin: number }): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      setLoading(true);
      try {
        const res = await createRoom(serverUrl, token, payload);
        setSnapshot(res.snapshot);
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
    [conn.sendPresenceNow, serverUrl, token, toast, updateSettings],
  );

  const joinTeam = useCallback(
    async (code: string): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      setLoading(true);
      try {
        const res = await joinRoom(serverUrl, token, code);
        setSnapshot(res.snapshot);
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
    [conn.sendPresenceNow, serverUrl, token, toast, updateSettings],
  );

  const updateTeam = useCallback(
    async (patch: { name?: string; maxMembers?: number; weeklyGoalMin?: number }): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        const res = await updateRoom(serverUrl, token, snapshot.room.code, patch);
        setSnapshot(res.snapshot);
        toast('小队设置已更新', 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '更新小队设置失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const leaveTeam = useCallback(async (): Promise<boolean> => {
    if (coop.coopLockActive) {
      toast('共学双人联锁专注进行中，不可退出小队', 'warning');
      return false;
    }
    if (!serverUrl || !token || !snapshot) return false;
    try {
      await leaveRoom(serverUrl, token, snapshot.room.code);
      setSnapshot(null);
      await updateSettings({ multiplayerRoomCode: '' });
      toast('已退出小队', 'info');
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '退出失败', 'warning');
      return false;
    }
  }, [coop.coopLockActive, serverUrl, snapshot, token, toast, updateSettings]);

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

  const interactWithMember = useCallback(
    async (params: {
      toUserId?: string | null;
      kind: InteractionKind;
      message?: string;
    }): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        await sendInteraction(serverUrl, token, snapshot.room.code, params);
        const label =
          params.kind === 'nudge' ? '已发出催学提醒' : params.kind === 'coffee' ? '已递出热咖啡' : '已发送加油';
        toast(label, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '发送失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const publishTemplateToRoom = useCallback(
    async (tpl: PlanTemplate): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        await shareRoomTemplate(serverUrl, token, snapshot.room.code, {
          name: tpl.name,
          category: tpl.category,
          description: tpl.description,
          items: tpl.items,
        });
        toast(`已将「${tpl.name}」分享到小队`, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '分享模板失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const removeRoomTemplate = useCallback(
    async (templateId: string): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        await deleteRoomTemplate(serverUrl, token, snapshot.room.code, templateId);
        toast('已移除该共享模板', 'info');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '删除失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const resetServerConfig = useCallback(async () => {
    if (coop.coopLockActive) {
      toast('共学双人联锁专注进行中，不可切换或重置服务器', 'warning');
      return;
    }
    conn.disconnectNow();
    setUser(null);
    setSnapshot(null);
    coop.clearUnlockRequests();
    setErrorText('');
    await updateSettings({ multiplayerToken: '', multiplayerRoomCode: '' });
    toast('已断开当前共学档案，可重新连接其他服务器', 'info');
  }, [conn.disconnectNow, coop.clearUnlockRequests, coop.coopLockActive, toast, updateSettings]);

  const unreadCount = useMemo(() => {
    if (!enabled || !snapshot || !user) return 0;
    const msgCount = snapshot.interactions.filter(
      (it) =>
        it.fromUserId !== user.id &&
        (!it.toUserId || it.toUserId === user.id) &&
        it.createdAt > lastReadTs,
    ).length;
    return msgCount + coop.incomingUnlockRequests.length;
  }, [coop.incomingUnlockRequests.length, enabled, lastReadTs, snapshot, user]);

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
      unreadCount,
      onlineMemberCount,
      coopLockAvailable: coop.coopLockAvailable,
      coopLockActive: coop.coopLockActive,
      unlockRequests: coop.unlockRequests,
      incomingUnlockRequests: coop.incomingUnlockRequests,
      outgoingUnlockRequest: coop.outgoingUnlockRequest,
      approvedUnlockRequest: coop.approvedUnlockRequest,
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
      leaveTeam,
      kickTeammate,
      interactWithMember,
      publishTemplateToRoom,
      removeRoomTemplate,
      refreshRoom,
      markInteractionsRead,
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
      unreadCount,
      onlineMemberCount,
      coop.coopLockAvailable,
      coop.coopLockActive,
      coop.unlockRequests,
      coop.incomingUnlockRequests,
      coop.outgoingUnlockRequest,
      coop.approvedUnlockRequest,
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
      leaveTeam,
      kickTeammate,
      interactWithMember,
      publishTemplateToRoom,
      removeRoomTemplate,
      refreshRoom,
      markInteractionsRead,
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
