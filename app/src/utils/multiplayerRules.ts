import type {
  ActiveFocusState,
  AppSettings,
  DailySummary,
  FocusSession,
  StudyTask,
  Subject,
} from '../types/models';
import type {
  PresenceReportPayload,
  RoomActiveRound,
  RoomFocusConfig,
  RoomFocusMode,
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

/** 打包期通过本地 .env.local 注入的默认共学服务器地址（公开源码默认留空） */
export const DEFAULT_MP_SERVER_URL: string = (
  (import.meta.env?.VITE_DEFAULT_MP_SERVER_URL as string | undefined) ?? ''
).trim();

/** 可选：打包期注入默认共学服务接入暗号（仅在请求默认云服时附带 X-Access-Key） */
export const DEFAULT_MP_ACCESS_KEY: string = (
  (import.meta.env?.VITE_MP_ACCESS_KEY as string | undefined) ?? ''
).trim();

/** 判断当前是否允许关闭多人模式、重置/切换服务器或覆盖导入备份 */
export function getMultiplayerExitBlockReason(params: {
  active: ActiveFocusState | null;
  snapshot: { room: { ownerId: string }; members: Array<unknown> } | null;
  userId?: string | null;
  savedRoomCode?: string;
  savedRoomRole?: 'owner' | 'member' | '';
  savedMemberCount?: number;
}): string | undefined {
  const { active, snapshot, userId, savedRoomCode, savedRoomRole, savedMemberCount } = params;
  if (active && active.phase === 'focus' && active.forceLock && active.coopLockRequired) {
    return '共学双人联锁专注进行中，请先完成或经队友验证解锁';
  }
  if (snapshot) {
    const isOwner = Boolean(userId && snapshot.room.ownerId === userId);
    if (!isOwner && snapshot.members.length >= 2) {
      return '当前在共学房间内，请先在「共学」页发起双人密码退房后再操作';
    }
    return undefined;
  }
  if ((savedRoomCode ?? '').trim()) {
    if (savedRoomRole === 'owner') {
      return '当前未连上服务器，无法通知队友关闭房间，请联网后再操作';
    }
    if ((savedMemberCount ?? 2) >= 2) {
      return '当前处于共学房间且未连上服务器，请先联网完成双人密码退房';
    }
  }
  return undefined;
}

/** 解析初始共学服务端地址：优先使用用户已保存的自定义地址，其次回退内置默认地址 */
export function resolveInitialServerUrl(
  savedUrl?: string,
  builtinDefault: string = DEFAULT_MP_SERVER_URL,
): string {
  const saved = (savedUrl ?? '').trim();
  if (saved) return saved;
  return builtinDefault.trim();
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

/** 组装当前本机上报给共学小队的实时状态负载 */
export function buildPresenceReport(params: {
  todayKey: string;
  sessions: FocusSession[];
  tasks: StudyTask[];
  dailySummaries: DailySummary[];
  streakDays: number;
  settings: Pick<AppSettings, 'focusAllowedApps' | 'leaveGraceSec' | 'forceLockDefault'>;
  active: ActiveFocusState | null;
  subjectMap: Map<string, Subject>;
}): PresenceReportPayload {
  const { todayKey, sessions, tasks, dailySummaries, streakDays, settings, active, subjectMap } = params;
  const stats = computeLocalStudyStats({ todayKey, sessions, tasks, dailySummaries, streakDays });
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
}
