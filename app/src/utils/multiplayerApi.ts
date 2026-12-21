import type { DailySummary, FocusSession, PlanTemplateItem, StudyTask } from '../types/models';
import type {
  InteractionKind,
  MultiplayerUser,
  PresenceReportPayload,
  RoomActiveRound,
  RoomFocusConfig,
  RoomFocusMode,
  RoomInteraction,
  RoomSharedTemplate,
  RoomSnapshot,
  UnlockAction,
  UnlockRequest,
} from '../types/multiplayer';
import { shiftDateKey } from './dateAndStats';

/** 判断当前专注是否必须启用双人定向联锁解锁 */
export function shouldEnforceCoopLock(params: {
  enabled: boolean;
  memberCount: number;
  forceLock: boolean;
  phase: 'focus' | 'break';
}): boolean {
  return Boolean(params.enabled && params.memberCount >= 2 && params.forceLock && params.phase === 'focus');
}

/** 计算全队同频专注轮次的校准计时（支持服务端时钟偏移） */
export function computeGroupRoundTiming(
  round: RoomActiveRound,
  nowMs: number,
  serverOffsetMs = 0,
): {
  isExpired: boolean;
  elapsedSec: number;
  remainingSec: number;
  targetDurationSec: number;
} {
  const serverNow = nowMs + serverOffsetMs;
  const elapsedMs = Math.max(0, serverNow - round.startedAt);
  if (round.targetDurationSec <= 0 || !round.endsAt) {
    return {
      isExpired: false,
      elapsedSec: Math.floor(elapsedMs / 1000),
      remainingSec: 0,
      targetDurationSec: 0,
    };
  }
  const targetMs = round.targetDurationSec * 1000;
  const remainingMs = Math.max(0, round.endsAt - serverNow);
  return {
    isExpired: remainingMs <= 0,
    elapsedSec: Math.floor(Math.min(elapsedMs, targetMs) / 1000),
    remainingSec: Math.ceil(remainingMs / 1000),
    targetDurationSec: round.targetDurationSec,
  };
}

/** 解析当前生效的专注规则：身处小队时强制锁定全组统一规则，不可私自降级 */
export function resolveEffectiveFocusRule(
  personal: {
    mode: RoomFocusMode;
    durationMin: number;
    strictMode: boolean;
    forceLock: boolean;
    leaveGraceSec: number;
  },
  roomConfig: RoomFocusConfig | null | undefined,
): {
  mode: RoomFocusMode;
  durationMin: number;
  targetDurationSec: number;
  strictMode: boolean;
  forceLock: boolean;
  leaveGraceSec: number;
  lockedByGroup: boolean;
} {
  const src = roomConfig ?? personal;
  const mode = src.mode;
  const durationMin =
    mode === 'micro5'
      ? 5
      : mode === 'stopwatch'
        ? 0
        : Math.min(240, Math.max(1, Math.round(src.durationMin || 25)));
  const forceLock = mode === 'stopwatch' ? false : Boolean(src.forceLock);
  const strictMode = forceLock ? true : Boolean(src.strictMode);
  const leaveGraceSec = Math.min(60, Math.max(5, Math.round(src.leaveGraceSec || 20)));
  return {
    mode,
    durationMin,
    targetDurationSec: mode === 'stopwatch' ? 0 : durationMin * 60,
    strictMode,
    forceLock,
    leaveGraceSec,
    lockedByGroup: Boolean(roomConfig),
  };
}

const REQUEST_TIMEOUT_MS = 8000;

/** 打包期通过本地 .env.local 注入的默认共学服务器地址（公开源码默认留空） */
export const DEFAULT_MP_SERVER_URL: string = (
  (import.meta.env?.VITE_DEFAULT_MP_SERVER_URL as string | undefined) ?? ''
).trim();

/** 解析初始共学服务端地址：优先使用用户已保存的自定义地址，其次回退内置默认地址 */
export function resolveInitialServerUrl(
  savedUrl?: string,
  builtinDefault: string = DEFAULT_MP_SERVER_URL,
): string {
  const saved = (savedUrl ?? '').trim();
  if (saved) return saved;
  return builtinDefault.trim();
}

export class MultiplayerApiError extends Error {
  status: number;
  retryAfterSec?: number;

  constructor(message: string, status = 0, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

/** 规范化用户输入的共学服务端地址（支持 http / https，自动去尾斜杠） */
export function normalizeServerUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('请填写服务端地址');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    throw new Error('仅支持 http:// 或 https:// 地址');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('服务器地址格式不正确，例如 http://192.168.1.100:3780');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 地址');
  }
  if (!parsed.hostname) {
    throw new Error('服务器地址缺少主机名或 IP');
  }
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/g, '')}`;
}

/** 将 HTTP(S) 服务地址转为 WebSocket 实时连接地址 */
export function toWebSocketUrl(serverUrl: string, token: string): string {
  const normalized = normalizeServerUrl(serverUrl);
  const wsBase = normalized.replace(/^http/i, 'ws');
  return `${wsBase}/ws?token=${encodeURIComponent(token)}`;
}

/** 计算给定 YYYY-MM-DD 对应的 ISO 周键（YYYY-Www，基于 Date.UTC 消除夏令时错位） */
export function getIsoWeekKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** 获取指定日期所在自然周（周一至周日）的 7 个日期键 */
export function getWeekDateKeys(todayKey: string): string[] {
  const [y, m, d] = todayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const dayNum = dt.getDay() || 7; // 周一=1 ... 周日=7
  const mondayOffset = 1 - dayNum;
  const mondayKey = shiftDateKey(todayKey, mondayOffset);
  return Array.from({ length: 7 }, (_, i) => shiftDateKey(mondayKey, i));
}

/** 汇总本机今日与本周学习指标用于上报小队 */
export function computeLocalStudyStats(params: {
  todayKey: string;
  sessions: FocusSession[];
  tasks: StudyTask[];
  dailySummaries: DailySummary[];
  streakDays: number;
}): {
  weekKey: string;
  todayMinutes: number;
  todayScore: number;
  todayTasksDone: number;
  weekMinutes: number;
  streakDays: number;
} {
  const { todayKey, sessions, tasks, dailySummaries, streakDays } = params;
  const weekDateSet = new Set(getWeekDateKeys(todayKey));
  let todaySec = 0;
  let weekSec = 0;
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    if (s.dateKey === todayKey) todaySec += s.effectiveDurationSec;
    if (weekDateSet.has(s.dateKey)) weekSec += s.effectiveDurationSec;
  }
  const todayTasksDone = tasks.filter((t) => t.dateKey === todayKey && t.completed).length;
  const todaySummary = dailySummaries.find((item) => item.dateKey === todayKey);
  return {
    weekKey: getIsoWeekKey(todayKey),
    todayMinutes: Math.round(todaySec / 60),
    todayScore: todaySummary?.focusScore ?? 0,
    todayTasksDone,
    weekMinutes: Math.round(weekSec / 60),
    streakDays: Math.max(0, streakDays),
  };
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

export function sendInteraction(
  serverUrl: string,
  token: string,
  roomCode: string,
  payload: { toUserId?: string | null; kind: InteractionKind; message?: string },
) {
  return requestJson<{ interaction: RoomInteraction }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/interact`,
    { method: 'POST', token, body: payload },
  );
}

export function shareRoomTemplate(
  serverUrl: string,
  token: string,
  roomCode: string,
  payload: { name: string; category: string; description?: string; items: PlanTemplateItem[] },
) {
  return requestJson<{ template: RoomSharedTemplate }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/templates`,
    { method: 'POST', token, body: payload },
  );
}

export function deleteRoomTemplate(
  serverUrl: string,
  token: string,
  roomCode: string,
  templateId: string,
) {
  return requestJson<{ ok: boolean }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/templates/${encodeURIComponent(templateId)}`,
    { method: 'DELETE', token },
  );
}

export function fetchUnlockRequests(serverUrl: string, token: string, roomCode: string) {
  return requestJson<{ unlockRequests: UnlockRequest[] }>(
    serverUrl,
    `/api/rooms/${encodeURIComponent(roomCode)}/unlock-requests`,
    { token },
  );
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
