import crypto from 'node:crypto';

export const PROTOCOL_VERSION = 1;
export const MAX_BODY_BYTES = 256 * 1024;
export const MIN_ROOM_MEMBERS = 2;
export const MAX_ROOM_MEMBERS = 6;
export const MAX_ROOM_INTERACTIONS = 100;
export const MAX_ROOM_TEMPLATES = 20;
export const MAX_TEMPLATE_ITEMS = 30;
export const MAX_ALLOWED_APPS_REPORT = 30;
export const UNLOCK_REQUEST_TTL_MS = 10 * 60_000;
export const DEFAULT_WEEKLY_GOAL_MIN = 600;
export const MIN_WEEKLY_GOAL_MIN = 30;
export const MAX_WEEKLY_GOAL_MIN = 10080;

export const INTERACTION_COOLDOWN_MS = {
  nudge: 60_000,
  cheer: 15_000,
  coffee: 15_000,
};

export const VALID_INTERACTION_KINDS = new Set(['nudge', 'cheer', 'coffee']);
export const VALID_PRESENCE_STATUSES = new Set(['idle', 'focusing', 'paused', 'break']);
export const VALID_UNLOCK_ACTIONS = new Set(['pause', 'finish', 'abandon']);
export const DEFAULT_AVATAR_COLORS = [
  '#2563EB',
  '#0891B2',
  '#4F46E5',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#DB2777',
  '#0F766E',
];

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** 创建带 HTTP 状态码的业务错误 */
export class ApiError extends Error {
  constructor(status, message, extra = undefined) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** 生成 6 位大写字母数字邀请码（剔除 0/O/1/I/L 易混字符） */
export function generateRoomCode() {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

/** 生成用户鉴权令牌 */
export function generateToken() {
  return crypto.randomBytes(24).toString('base64url');
}

/** 生成带前缀的唯一 ID */
export function generateId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

/** 清理并限制文本长度 */
export function sanitizeText(value, maxLen, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return fallback;
  return Array.from(cleaned).slice(0, maxLen).join('');
}

/** 规范化邀请码 */
export function normalizeRoomCode(value) {
  if (typeof value !== 'string') return '';
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

/** 校验并规范化十六进制颜色 */
export function normalizeColor(value, fallback = DEFAULT_AVATAR_COLORS[0]) {
  if (typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value.trim())) {
    return value.trim().toUpperCase();
  }
  return fallback;
}

/** 限制房间人数上限到 2..6 */
export function normalizeMaxMembers(value, fallback = 6) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(MAX_ROOM_MEMBERS, Math.max(MIN_ROOM_MEMBERS, Math.round(num)));
}

/** 限制全队每周目标分钟数 */
export function normalizeWeeklyGoalMin(value, fallback = DEFAULT_WEEKLY_GOAL_MIN) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(MAX_WEEKLY_GOAL_MIN, Math.max(MIN_WEEKLY_GOAL_MIN, Math.round(num)));
}

/** 校验并裁剪数字范围 */
export function clampInt(value, min, max, fallback = min) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

/** 校验并规范化小队共享模板数据 */
export function validateTemplatePayload(input) {
  if (!input || typeof input !== 'object') {
    throw new ApiError(400, '模板数据格式不正确');
  }
  const name = sanitizeText(input.name, 30);
  if (!name) throw new ApiError(400, '请填写模板名称');
  const category = sanitizeText(input.category, 16, '日常自习');
  const description = sanitizeText(input.description, 100, '');
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new ApiError(400, '模板至少需要包含 1 条任务');
  }
  if (input.items.length > MAX_TEMPLATE_ITEMS) {
    throw new ApiError(400, `单个模板最多包含 ${MAX_TEMPLATE_ITEMS} 条任务`);
  }
  const items = input.items.map((raw) => {
    const title = sanitizeText(raw?.title, 40);
    if (!title) throw new ApiError(400, '模板中存在空任务标题');
    const subjectId = sanitizeText(raw?.subjectId, 32, 'other') || 'other';
    const estimatedMinutes = clampInt(raw?.estimatedMinutes, 5, 240, 25);
    const microStep = sanitizeText(raw?.microStep, 60, '') || undefined;
    return { title, subjectId, estimatedMinutes, microStep };
  });
  return { name, category, description, items };
}

/** 校验并规范化成员专注状态上报 */
export function validatePresencePayload(input) {
  if (!input || typeof input !== 'object') {
    throw new ApiError(400, '状态上报数据格式不正确');
  }
  const status = VALID_PRESENCE_STATUSES.has(input.status) ? input.status : 'idle';
  const taskTitle = sanitizeText(input.taskTitle, 40, '');
  const subjectName = sanitizeText(input.subjectName, 16, '');
  const subjectColor = normalizeColor(input.subjectColor, '#2563EB');
  const startedAt = status === 'idle' ? null : clampInt(input.startedAt, 0, 9_999_999_999_999, 0) || null;
  const targetDurationSec = status === 'idle' ? 0 : clampInt(input.targetDurationSec, 0, 86400, 0);
  const strictMode = Boolean(input.strictMode);
  const forceLock = Boolean(input.forceLock);
  const forceLockEnabled = Boolean(input.forceLockEnabled ?? input.forceLock);
  const leaveGraceSec = clampInt(input.leaveGraceSec, 5, 60, 20);
  const allowedAppNames = [];
  if (Array.isArray(input.allowedAppNames)) {
    const seen = new Set();
    for (const raw of input.allowedAppNames) {
      const cleaned = sanitizeText(raw, 24, '');
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      allowedAppNames.push(cleaned);
      if (allowedAppNames.length >= MAX_ALLOWED_APPS_REPORT) break;
    }
  }
  const todayMinutes = clampInt(input.todayMinutes, 0, 1440, 0);
  const todayScore = clampInt(input.todayScore, 0, 100, 0);
  const todayTasksDone = clampInt(input.todayTasksDone, 0, 200, 0);
  const weekKey = sanitizeText(input.weekKey, 16, '');
  const weekMinutes = clampInt(input.weekMinutes, 0, 10080, 0);
  const streakDays = clampInt(input.streakDays, 0, 3650, 0);
  return {
    status,
    taskTitle,
    subjectName,
    subjectColor,
    startedAt,
    targetDurationSec,
    strictMode,
    forceLock,
    forceLockEnabled,
    leaveGraceSec,
    allowedAppNames,
    todayMinutes,
    todayScore,
    todayTasksDone,
    weekKey,
    weekMinutes,
    streakDays,
  };
}

/** 校验并规范化定向联锁解锁申请 */
export function validateUnlockRequestPayload(input) {
  if (!input || typeof input !== 'object') {
    throw new ApiError(400, '解锁申请数据格式不正确');
  }
  const targetUserId = sanitizeText(input.targetUserId, 64, '');
  if (!targetUserId) throw new ApiError(400, '请指定 1 位队友协助解锁');
  const action = VALID_UNLOCK_ACTIONS.has(input.action) ? input.action : 'abandon';
  const sessionId = sanitizeText(input.sessionId, 80, '');
  const reason = sanitizeText(input.reason, 40, '');
  return { targetUserId, action, sessionId, reason };
}

/** 生成默认日期键 YYYY-MM-DD */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 生成默认 ISO 周键 YYYY-Www */
export function getCurrentWeekKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayNum = d.getDay() || 7;
  d.setDate(d.getDate() + 4 - dayNum);
  const yearStart = new Date(d.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}
