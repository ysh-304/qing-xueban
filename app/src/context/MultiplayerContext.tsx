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
} from '../types/multiplayer';
import { playFocusChime, triggerHaptic } from '../utils/feedback';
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
  pushPresence,
  registerProfile,
  sendInteraction,
  shareRoomTemplate,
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
  const { active } = useFocus();

  const enabled = Boolean(settings.multiplayerEnabled);
  const serverUrl = settings.multiplayerServerUrl ?? '';
  const token = settings.multiplayerToken ?? '';

  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [user, setUser] = useState<MultiplayerUser | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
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
      ...stats,
    };
  }, [active, dailySummaries, sessions, streakInfo.currentStreak, subjectMap, tasks, todayKey]);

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
          void updateSettingsRef.current({ multiplayerRoomCode: '' });
          toastRef.current(`你已被队长移出小队 ${msg.roomCode}`, 'warning');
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
    setErrorText('');
    await updateSettings({ multiplayerToken: '', multiplayerRoomCode: '' });
    toast('已断开当前共学档案，可重新连接其他服务器', 'info');
  }, [toast, updateSettings]);

  const unreadCount = useMemo(() => {
    if (!enabled || !snapshot || !user) return 0;
    return snapshot.interactions.filter(
      (it) =>
        it.fromUserId !== user.id &&
        (!it.toUserId || it.toUserId === user.id) &&
        it.createdAt > lastReadTs,
    ).length;
  }, [enabled, lastReadTs, snapshot, user]);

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
