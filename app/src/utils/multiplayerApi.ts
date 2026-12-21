import type {
  MultiplayerUser,
  PresenceReportPayload,
  RoomActiveRound,
  RoomFocusConfig,
  RoomSnapshot,
  UnlockAction,
  UnlockRequest,
} from '../types/multiplayer';
import {
  DEFAULT_MP_ACCESS_KEY,
  DEFAULT_MP_SERVER_URL,
  buildPresenceReport,
  computeGroupRoundTiming,
  computeLocalStudyStats,
  getIsoWeekKey,
  getMultiplayerExitBlockReason,
  getWeekDateKeys,
  normalizeServerUrl,
  resolveEffectiveFocusRule,
  resolveInitialServerUrl,
  shouldEnforceCoopLock,
  toWebSocketUrl,
} from './multiplayerRules';

export {
  DEFAULT_MP_ACCESS_KEY,
  DEFAULT_MP_SERVER_URL,
  buildPresenceReport,
  computeGroupRoundTiming,
  computeLocalStudyStats,
  getIsoWeekKey,
  getMultiplayerExitBlockReason,
  getWeekDateKeys,
  normalizeServerUrl,
  resolveEffectiveFocusRule,
  resolveInitialServerUrl,
  shouldEnforceCoopLock,
  toWebSocketUrl,
};

const REQUEST_TIMEOUT_MS = 8000;

export class MultiplayerApiError extends Error {
  status: number;
  retryAfterSec?: number;

  constructor(message: string, status = 0, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

async function requestJson<T>(
  serverUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const base = normalizeServerUrl(serverUrl);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (DEFAULT_MP_ACCESS_KEY && DEFAULT_MP_SERVER_URL) {
      try {
        if (base === normalizeServerUrl(DEFAULT_MP_SERVER_URL)) {
          headers['X-Access-Key'] = DEFAULT_MP_ACCESS_KEY;
        }
      } catch {
        // 忽略默认地址配置异常
      }
    }
    const res = await fetch(`${base}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    let parseFailed = false;
    if (text) {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        } else {
          parseFailed = true;
        }
      } catch {
        parseFailed = true;
      }
    }
    if (!res.ok) {
      const msg = typeof data.error === 'string' ? data.error : `请求失败（HTTP ${res.status}）`;
      const retry = typeof data.retryAfterSec === 'number' ? data.retryAfterSec : undefined;
      throw new MultiplayerApiError(msg, res.status, retry);
    }
    if (parseFailed) {
      throw new MultiplayerApiError('服务端返回了非 JSON 内容，请检查网络认证或服务器地址', res.status);
    }
    return data as T;
  } catch (err) {
    if (err instanceof MultiplayerApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new MultiplayerApiError('连接服务端超时，请确认地址正确且服务已启动');
    }
    throw new MultiplayerApiError('无法连接服务端，请检查网络或服务器地址');
  } finally {
    window.clearTimeout(timer);
  }
}

export function pingServer(serverUrl: string) {
  return requestJson<{ ok: boolean; protocolVersion: number; serverTime: number }>(
    serverUrl,
    '/api/health',
  );
}

export function registerProfile(serverUrl: string, nickname: string, avatarColor: string) {
  return requestJson<{ token: string; user: MultiplayerUser }>(serverUrl, '/api/auth/register', {
    method: 'POST',
    body: { nickname, avatarColor },
  });
}

export function updateProfile(
  serverUrl: string,
  token: string,
  patch: { nickname?: string; avatarColor?: string },
) {
  return requestJson<{ user: MultiplayerUser }>(serverUrl, '/api/auth/profile', {
    method: 'PATCH',
    token,
    body: patch,
  });
}

export function fetchMe(serverUrl: string, token: string) {
  return requestJson<{
    user: MultiplayerUser;
    snapshot: RoomSnapshot | null;
    unlockRequests?: UnlockRequest[];
  }>(serverUrl, '/api/me', { token });
}

export function createRoom(
  serverUrl: string,
  token: string,
  payload: {
    name: string;
    maxMembers: number;
    weeklyGoalMin?: number;
    focusConfig?: Partial<RoomFocusConfig>;
  },
) {
  return requestJson<{ snapshot: RoomSnapshot }>(serverUrl, '/api/rooms', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function joinRoom(serverUrl: string, token: string, code: string) {
  return requestJson<{ snapshot: RoomSnapshot }>(serverUrl, '/api/rooms/join', {
    method: 'POST',
    token,
    body: { code },
  });
}

export function updateRoom(
  serverUrl: string,
  token: string,
  roomCode: string,
  patch: {
    name?: string;
    maxMembers?: number;
    weeklyGoalMin?: number;
    focusConfig?: Partial<RoomFocusConfig>;
  },
) {
  return requestJson<{ snapshot: RoomSnapshot }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}`,
    { method: 'PATCH', token, body: patch },
  );
}

export function startRoomGroupFocus(
  serverUrl: string,
  token: string,
  roomCode: string,
  focusConfig?: Partial<RoomFocusConfig>,
) {
  return requestJson<{ round: RoomActiveRound; snapshot: RoomSnapshot }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/focus/start`,
    { method: 'POST', token, body: focusConfig ? { focusConfig } : {} },
  );
}

export function stopRoomGroupFocus(serverUrl: string, token: string, roomCode: string) {
  return requestJson<{ ok: boolean; stoppedRoundId: string | null; snapshot: RoomSnapshot }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/focus/stop`,
    { method: 'POST', token },
  );
}

export function leaveRoom(serverUrl: string, token: string, roomCode: string) {
  return requestJson<{ ok: boolean; roomDeleted: boolean; nextOwnerId: string | null }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/leave`,
    { method: 'POST', token },
  );
}

export function closeRoom(serverUrl: string, token: string, roomCode: string) {
  return requestJson<{ ok: boolean; roomDeleted: boolean; closedMemberCount: number }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/close`,
    { method: 'POST', token },
  );
}

export function kickMember(serverUrl: string, token: string, roomCode: string, userId: string) {
  return requestJson<{ ok: boolean }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/kick`,
    { method: 'POST', token, body: { userId } },
  );
}

export function pushPresence(serverUrl: string, token: string, payload: PresenceReportPayload) {
  return requestJson<{ ok: boolean; serverTime: number }>(serverUrl, '/api/presence', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function createUnlockRequest(
  serverUrl: string,
  token: string,
  roomCode: string,
  payload: { targetUserId: string; action: UnlockAction; sessionId: string; reason?: string },
) {
  return requestJson<{ request: UnlockRequest }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/unlock-requests`,
    { method: 'POST', token, body: payload },
  );
}

export function respondUnlockRequest(
  serverUrl: string,
  token: string,
  roomCode: string,
  requestId: string,
  decision: 'approve' | 'reject',
) {
  return requestJson<{ request: UnlockRequest }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/unlock-requests/${encodeURIComponent(requestId)}/respond`,
    { method: 'POST', token, body: { decision } },
  );
}

export function cancelUnlockRequest(
  serverUrl: string,
  token: string,
  roomCode: string,
  requestId: string,
) {
  return requestJson<{ request: UnlockRequest }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/unlock-requests/${encodeURIComponent(requestId)}/cancel`,
    { method: 'POST', token },
  );
}
