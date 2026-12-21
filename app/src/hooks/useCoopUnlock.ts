import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ActiveFocusState } from '../types/models';
import type {
  MultiplayerUser,
  RoomSnapshot,
  UnlockAction,
  UnlockRequest,
} from '../types/multiplayer';
import {
  cancelUnlockRequest,
  createUnlockRequest,
  respondUnlockRequest,
  shouldEnforceCoopLock,
} from '../utils/multiplayerApi';

interface UseCoopUnlockParams {
  enabled: boolean;
  serverUrl: string;
  token: string;
  user: MultiplayerUser | null;
  snapshot: RoomSnapshot | null;
  active: ActiveFocusState | null;
  setActiveCoopLockRequired: (required: boolean) => void;
  toast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

/** 统一管理双人定向联锁状态同步、申请收发、精确自动过期清理与审批消费 */
export function useCoopUnlock(params: UseCoopUnlockParams) {
  const {
    enabled,
    serverUrl,
    token,
    user,
    snapshot,
    active,
    setActiveCoopLockRequired,
    toast,
  } = params;

  const [unlockRequests, setUnlockRequests] = useState<UnlockRequest[]>([]);
  const [consumedApprovedIds, setConsumedApprovedIds] = useState<string[]>([]);
  const [expiryTick, setExpiryTick] = useState(0);

  const upsertUnlockRequest = useCallback((req: UnlockRequest) => {
    setUnlockRequests((prev) => {
      const exists = prev.some((item) => item.id === req.id);
      return exists ? prev.map((item) => (item.id === req.id ? req : item)) : [req, ...prev];
    });
  }, []);

  const replaceUnlockRequests = useCallback((requests: UnlockRequest[]) => {
    setUnlockRequests(Array.isArray(requests) ? requests : []);
  }, []);

  const clearUnlockRequests = useCallback(() => {
    setUnlockRequests([]);
  }, []);

  // 根据待审批申请中最早的 expiresAt 精准设置定时器，过期瞬间移除横幅与红点
  useEffect(() => {
    const now = Date.now();
    const pendingExpiries = unlockRequests
      .filter((r) => r.status === 'pending' && r.expiresAt > now)
      .map((r) => r.expiresAt);
    if (pendingExpiries.length === 0) return;
    const earliest = Math.min(...pendingExpiries);
    const delay = Math.max(200, Math.min(60_000, earliest - now + 100));
    const id = window.setTimeout(() => setExpiryTick((n) => n + 1), delay);
    return () => window.clearTimeout(id);
  }, [unlockRequests, expiryTick]);

  // 双向统一收口联锁状态：任何入口开启强制锁机且小队 >= 2 人自动启用联锁；< 2 人自动解除防死锁
  useEffect(() => {
    if (!active || active.phase !== 'focus' || !active.forceLock) return;
    if (!enabled) {
      if (active.coopLockRequired) {
        setActiveCoopLockRequired(false);
      }
      return;
    }
    if (!snapshot) return;
    const shouldEnforce = shouldEnforceCoopLock({
      enabled,
      memberCount: snapshot.members.length,
      forceLock: true,
      phase: active.phase,
    });
    if (shouldEnforce && !active.coopLockRequired) {
      setActiveCoopLockRequired(true);
    } else if (!shouldEnforce && active.coopLockRequired) {
      setActiveCoopLockRequired(false);
      toast('小队当前少于 2 人，已自动切换为单人密码解锁', 'info');
    }
  }, [
    active?.sessionId,
    active?.phase,
    active?.forceLock,
    active?.coopLockRequired,
    enabled,
    snapshot,
    setActiveCoopLockRequired,
    toast,
  ]);

  const requestCoopUnlock = useCallback(
    async (payload: {
      targetUserId: string;
      action: UnlockAction;
      sessionId: string;
      reason?: string;
    }): Promise<boolean> => {
      if (!serverUrl || !token || !snapshot) return false;
      try {
        const res = await createUnlockRequest(serverUrl, token, snapshot.room.code, payload);
        setUnlockRequests((prev) => [
          res.request,
          ...prev
            .map((it) =>
              it.requesterId === res.request.requesterId &&
              it.status === 'pending' &&
              it.id !== res.request.id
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

  const coopLockAvailable = Boolean(enabled && (snapshot?.members.length ?? 0) >= 2);
  // 断网（snapshot === null）时若会话已标记 coopLockRequired，严禁降级解除双人联锁
  const coopLockActive = Boolean(
    active &&
      active.phase === 'focus' &&
      active.forceLock &&
      active.coopLockRequired &&
      enabled &&
      (snapshot
        ? shouldEnforceCoopLock({
            enabled,
            memberCount: snapshot.members.length,
            forceLock: true,
            phase: active.phase,
          })
        : true),
  );

  const incomingUnlockRequests = useMemo(() => {
    if (!user) return [];
    const now = Date.now();
    return unlockRequests.filter(
      (r) => r.targetUserId === user.id && r.status === 'pending' && r.expiresAt > now,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlockRequests, user, expiryTick]);

  const outgoingUnlockRequest = useMemo(() => {
    if (!user) return null;
    const now = Date.now();
    return (
      unlockRequests.find(
        (r) => r.requesterId === user.id && r.status === 'pending' && r.expiresAt > now,
      ) ?? null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlockRequests, user, expiryTick]);

  const approvedUnlockRequest = useMemo(() => {
    if (!user || !active) return null;
    return (
      unlockRequests.find(
        (r) =>
          r.requesterId === user.id &&
          r.action !== 'leave_room' &&
          r.sessionId === active.sessionId &&
          r.status === 'approved' &&
          !consumedApprovedIds.includes(r.id),
      ) ?? null
    );
  }, [active, consumedApprovedIds, unlockRequests, user]);

  return {
    unlockRequests,
    coopLockAvailable,
    coopLockActive,
    incomingUnlockRequests,
    outgoingUnlockRequest,
    approvedUnlockRequest,
    upsertUnlockRequest,
    replaceUnlockRequests,
    clearUnlockRequests,
    consumeApprovedUnlock,
    requestCoopUnlock,
    respondCoopUnlock,
    cancelCoopUnlock,
  };
}
