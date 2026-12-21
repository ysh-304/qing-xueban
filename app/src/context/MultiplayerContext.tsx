import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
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
import { playFocusChime, triggerHaptic } from '../utils/feedback';
import {
  cancelUnlockRequest,
  computeLocalStudyStats,
  createRoom,
  createUnlockRequest,
  deleteRoomTemplate,
  fetchMe,
  joinRoom,
  kickMember,
  leaveRoom,
  MultiplayerApiError,
  normalizeServerUrl,
  pingServer,
  pushPresence,
  registerProfile,
  respondUnlockRequest,
  sendInteraction,
  shareRoomTemplate,
  shouldEnforceCoopLock,
  updateProfile,
  updateRoom,
} from '../utils/multiplayerApi';
import { MultiplayerWsClient } from '../utils/multiplayerClient';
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

  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [user, setUser] = useState<MultiplayerUser | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [unlockRequests, setUnlockRequests] = useState<UnlockRequest[]>([]);
  const [consumedApprovedIds, setConsumedApprovedIds] = useState<string[]>([]);
  const [lastReadTs, setLastReadTs] = useState<number>(() => readLastReadTs());

  const wsRef = useRef<MultiplayerWsClient | null>(null);
  const presenceTimerRef = useRef<number | null>(null);
  const lastPresenceJsonRef = useRef<string>('');
  const activeTabRef = useRef(activeTab);
  const userRef = useRef<MultiplayerUser | null>(user);
  const soundRef = useRef(settings.soundEnabled);
  const vibrateRef = useRef(settings.vibrateEnabled);
  const refreshRoomRef = useRef<() => Promise<void>>(async () => {});
  const sendPresenceNowRef = useRef<(force?: boolean) => Promise<void>>(async () => {});
  const updateSettingsRef = useRef(updateSettings);
  const toastRef = useRef(toast);
  const markReadRef = useRef<() => void>(() => {});

  activeTabRef.current = activeTab;
  userRef.current = user;
  soundRef.current = settings.soundEnabled;
  vibrateRef.current = settings.vibrateEnabled;
  updateSettingsRef.current = updateSettings;
  toastRef.current = toast;

  const markInteractionsRead = useCallback(() => {
    const now = Date.now();
    setLastReadTs(now);
    writeLastReadTs(now);
  }, []);
  markReadRef.current = markInteractionsRead;

  const clearPresenceTimer = useCallback(() => {
    if (presenceTimerRef.current !== null) {
      window.clearTimeout(presenceTimerRef.current);
      presenceTimerRef.current = null;
    }
  }, []);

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

  const sendPresenceNow = useCallback(
    async (force = false) => {
      if (!enabled || !serverUrl || !token) return;
      const payload = buildCurrentPresence();
      const serialized = JSON.stringify(payload);
      if (!force && serialized === lastPresenceJsonRef.current) return;
      try {
        await pushPresence(serverUrl, token, payload);
        lastPresenceJsonRef.current = serialized;
      } catch {
        // 断网或服务端不可达时静默降级，不打断单人学习
      }
    },
    [buildCurrentPresence, enabled, serverUrl, token],
  );

  const refreshRoom = useCallback(async () => {
    if (!enabled || !serverUrl || !token) return;
    setLoading(true);
    setErrorText('');
    try {
      const me = await fetchMe(serverUrl, token);
      setUser(me.user);
      setSnapshot(me.snapshot);
      setUnlockRequests(Array.isArray(me.unlockRequests) ? me.unlockRequests : []);
      if (me.snapshot?.room.code !== settings.multiplayerRoomCode) {
        await updateSettingsRef.current({ multiplayerRoomCode: me.snapshot?.room.code ?? '' });
      }
    } catch (err) {
      if (err instanceof MultiplayerApiError && err.status === 401) {
        setUser(null);
        setSnapshot(null);
        await updateSettingsRef.current({ multiplayerToken: '', multiplayerRoomCode: '' });
        toastRef.current('登录凭证已失效，请重新填写昵称连接', 'warning');
      } else {
        setErrorText(err instanceof Error ? err.message : '同步小队信息失败');
      }
    } finally {
      setLoading(false);
    }
  }, [enabled, serverUrl, token, settings.multiplayerRoomCode]);

  refreshRoomRef.current = refreshRoom;
  sendPresenceNowRef.current = sendPresenceNow;

  // 严格静默门禁：关闭多人模式时立刻断开长连接并清理定时器；仅在启用态/地址/令牌变更时重建连接
  useEffect(() => {
    if (!enabled || !serverUrl || !token) {
      wsRef.current?.disconnect();
      wsRef.current = null;
      clearPresenceTimer();
      lastPresenceJsonRef.current = '';
      setConnectionState('disconnected');
      if (!enabled) {
        setSnapshot(null);
        setUser(null);
        setUnlockRequests([]);
        setErrorText('');
      }
      return;
    }

    const client = new MultiplayerWsClient({
      onStateChange: (st) => {
        setConnectionState(st);
        if (st === 'connected') {
          void sendPresenceNowRef.current(true);
        }
      },
      onMessage: (msg) => {
        if (msg.type === 'room_snapshot') {
          setSnapshot(msg.snapshot);
          setErrorText('');
        } else if (msg.type === 'kicked') {
          setSnapshot(null);
          setUnlockRequests([]);
          void updateSettingsRef.current({ multiplayerRoomCode: '' });
          toastRef.current(`你已被队长移出小队 ${msg.roomCode}`, 'warning');
        } else if (msg.type === 'unlock_request') {
          const req = msg.request;
          setUnlockRequests((prev) => [req, ...prev.filter((item) => item.id !== req.id)]);
          const myId = userRef.current?.id;
          if (req.targetUserId === myId && req.status === 'pending') {
            playFocusChime(soundRef.current);
            triggerHaptic(vibrateRef.current, [140, 80, 140]);
            toastRef.current(`${req.requesterNickname} 邀请你输入密码协助解锁`, 'warning');
          }
        } else if (msg.type === 'unlock_resolved') {
          const req = msg.request;
          setUnlockRequests((prev) => {
            const exists = prev.some((item) => item.id === req.id);
            return exists ? prev.map((item) => (item.id === req.id ? req : item)) : [req, ...prev];
          });
          const myId = userRef.current?.id;
          if (req.requesterId === myId) {
            if (req.status === 'approved') {
              playFocusChime(soundRef.current);
              triggerHaptic(vibrateRef.current, [80, 60, 120]);
              toastRef.current(`${req.targetNickname} 已输密码同意解锁`, 'success');
            } else if (req.status === 'rejected') {
              toastRef.current(`${req.targetNickname} 暂未同意本次解锁，请继续专注`, 'warning');
            }
          }
        } else if (msg.type === 'interaction') {
          const act = msg.interaction;
          const myId = userRef.current?.id;
          if (act.fromUserId === myId) return;
          const targeted = !act.toUserId || act.toUserId === myId;
          if (!targeted) return;
          const iconText = act.kind === 'nudge' ? '催学' : act.kind === 'coffee' ? '热咖啡' : '加油';
          toastRef.current(`${act.fromNickname} · ${iconText}：${act.message}`, act.kind === 'nudge' ? 'warning' : 'success');
          if (act.kind === 'nudge') {
            playFocusChime(soundRef.current);
            triggerHaptic(vibrateRef.current, [100, 60, 100]);
          }
          if (activeTabRef.current === 'multiplayer') {
            markReadRef.current();
          }
        }
      },
    });
    wsRef.current = client;
    void refreshRoomRef.current();
    client.connect(serverUrl, token);

    const onVis = () => {
      if (!document.hidden) {
        client.reconnectNow();
        void refreshRoomRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    let capHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          client.reconnectNow();
          void refreshRoomRef.current();
        }
      }).then((h) => {
        capHandle = h;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void capHandle?.remove();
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
    [sendPresenceNow, serverUrl, token, toast, updateSettings],
  );

  const joinTeam = useCallback(
    async (code: string): Promise<boolean> => {
      if (!serverUrl || !token) return false;
      setLoading(true);
      try {
        const res = await joinRoom(serverUrl, token, code);
        setSnapshot(res.snapshot);
        await updateSettings({ multiplayerRoomCode: res.snapshot.room.code });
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
    [sendPresenceNow, serverUrl, token, toast, updateSettings],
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
  }, [serverUrl, snapshot, token, toast, updateSettings]);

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
        const label = params.kind === 'nudge' ? '已发出催学提醒' : params.kind === 'coffee' ? '已递出热咖啡' : '已发送加油';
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
    wsRef.current?.disconnect();
    setUser(null);
    setSnapshot(null);
    setUnlockRequests([]);
    setErrorText('');
    await updateSettings({ multiplayerToken: '', multiplayerRoomCode: '' });
    toast('已断开当前共学档案，可重新连接其他服务器', 'info');
  }, [toast, updateSettings]);

  const requestCoopUnlock = useCallback(
    async (params: {
      targetUserId: string;
      action: UnlockAction;
      sessionId: string;
      reason?: string;
    }): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        const res = await createUnlockRequest(serverUrl, token, snapshot.room.code, params);
        setUnlockRequests((prev) => [
          res.request,
          ...prev
            .map((it) =>
              it.requesterId === res.request.requesterId && it.status === 'pending' && it.id !== res.request.id
                ? { ...it, status: 'cancelled' as const }
                : it,
            )
            .filter((it) => it.id !== res.request.id),
        ]);
        toast(`已向「${res.request.targetNickname}」发送定向解锁申请`, 'success');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '发起解锁申请失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const respondCoopUnlock = useCallback(
    async (requestId: string, decision: 'approve' | 'reject'): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        const res = await respondUnlockRequest(serverUrl, token, snapshot.room.code, requestId, decision);
        setUnlockRequests((prev) => prev.map((it) => (it.id === requestId ? res.request : it)));
        toast(decision === 'approve' ? '已输入密码协助队友解锁' : '已拒绝该解锁申请', 'info');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '审批失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const cancelCoopUnlock = useCallback(
    async (requestId: string): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        const res = await cancelUnlockRequest(serverUrl, token, snapshot.room.code, requestId);
        setUnlockRequests((prev) => prev.map((it) => (it.id === requestId ? res.request : it)));
        toast('已撤回本次解锁申请', 'info');
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : '撤回失败', 'warning');
        return false;
      }
    },
    [serverUrl, snapshot, token, toast],
  );

  const consumeApprovedUnlock = useCallback((requestId: string) => {
    setConsumedApprovedIds((prev) => (prev.includes(requestId) ? prev : [...prev, requestId]));
  }, []);

  // 防死锁保护：若运行中因他人全部退队导致人数跌至 < 2，自动解除本地与原生联锁标记
  useEffect(() => {
    if (!active?.coopLockRequired || !snapshot) return;
    if (snapshot.members.length < 2) {
      setActiveCoopLockRequired(false);
      toast('小队当前少于 2 人，已自动切换为单人密码解锁', 'info');
    }
  }, [active?.coopLockRequired, setActiveCoopLockRequired, snapshot, toast]);

  const coopLockAvailable = Boolean(enabled && (snapshot?.members.length ?? 0) >= 2);
  const coopLockActive = Boolean(
    active &&
      active.coopLockRequired &&
      shouldEnforceCoopLock({
        enabled,
        memberCount: snapshot?.members.length ?? 0,
        forceLock: Boolean(active.forceLock),
        phase: active.phase,
      }),
  );

  const incomingUnlockRequests = useMemo(() => {
    if (!user) return [];
    const now = Date.now();
    return unlockRequests.filter(
      (r) => r.targetUserId === user.id && r.status === 'pending' && r.expiresAt > now,
    );
  }, [unlockRequests, user]);

  const outgoingUnlockRequest = useMemo(() => {
    if (!user) return null;
    const now = Date.now();
    return (
      unlockRequests.find(
        (r) => r.requesterId === user.id && r.status === 'pending' && r.expiresAt > now,
      ) ?? null
    );
  }, [unlockRequests, user]);

  const approvedUnlockRequest = useMemo(() => {
    if (!user || !active) return null;
    return (
      unlockRequests.find(
        (r) =>
          r.requesterId === user.id &&
          r.sessionId === active.sessionId &&
          r.status === 'approved' &&
          !consumedApprovedIds.includes(r.id),
      ) ?? null
    );
  }, [active, consumedApprovedIds, unlockRequests, user]);

  const unreadCount = useMemo(() => {
    if (!enabled || !snapshot || !user) return 0;
    const msgCount = snapshot.interactions.filter(
      (it) =>
        it.fromUserId !== user.id &&
        (!it.toUserId || it.toUserId === user.id) &&
        it.createdAt > lastReadTs,
    ).length;
    return msgCount + incomingUnlockRequests.length;
  }, [enabled, incomingUnlockRequests.length, lastReadTs, snapshot, user]);

  const onlineMemberCount = useMemo(
    () => (snapshot ? snapshot.members.filter((m) => m.online).length : 0),
    [snapshot],
  );

  const value: MultiplayerContextValue = {
    enabled,
    serverUrl,
    token,
    connectionState,
    loading,
    errorText,
    user,
    snapshot,
    unreadCount,
    onlineMemberCount,
    coopLockAvailable,
    coopLockActive,
    unlockRequests,
    incomingUnlockRequests,
    outgoingUnlockRequest,
    approvedUnlockRequest,
    consumeApprovedUnlock,
    requestCoopUnlock,
    respondCoopUnlock,
    cancelCoopUnlock,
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
  };

  return (
    <MultiplayerContext.Provider value={value}>{children}</MultiplayerContext.Provider>
  );
}

export function useMultiplayer(): MultiplayerContextValue {
  const ctx = useContext(MultiplayerContext);
  if (!ctx) throw new Error('useMultiplayer 必须在 MultiplayerProvider 内使用');
  return ctx;
}
