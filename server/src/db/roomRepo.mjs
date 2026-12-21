import {
  ApiError,
  DEFAULT_AVATAR_COLORS,
  DEFAULT_ROOM_FOCUS_CONFIG,
  DEFAULT_WEEKLY_GOAL_MIN,
  INTERACTION_COOLDOWN_MS,
  MAX_ROOM_INTERACTIONS,
  MAX_ROOM_TEMPLATES,
  VALID_INTERACTION_KINDS,
  generateId,
  generateRoomCode,
  generateToken,
  getCurrentWeekKey,
  getLocalDateKey,
  normalizeColor,
  normalizeMaxMembers,
  normalizeRoomCode,
  normalizeRoomFocusConfig,
  normalizeWeeklyGoalMin,
  sanitizeText,
} from '../protocol.mjs';
import { runInTransaction } from './schema.mjs';

const ACTIVE_FORCE_LOCK_MAX_AGE_MS = 2 * 3600_000;
const STALE_OFFLINE_FOCUS_MS = 2 * 3600_000;
const TIMED_FOCUS_GRACE_MS = 10 * 60_000;

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    nickname: row.nickname,
    avatarColor: row.avatar_color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRoomFocusConfig(roomRow) {
  return normalizeRoomFocusConfig(
    {
      mode: roomRow.focus_mode,
      durationMin: roomRow.focus_duration_min,
      strictMode: Boolean(roomRow.focus_strict_mode),
      forceLock: Boolean(roomRow.focus_force_lock),
      leaveGraceSec: roomRow.focus_leave_grace_sec,
      taskTitle: roomRow.focus_task_title,
    },
    DEFAULT_ROOM_FOCUS_CONFIG,
  );
}

function mapActiveRound(roomRow, now = Date.now()) {
  if (!roomRow || !roomRow.active_round_id) return null;
  const endsAt = roomRow.active_round_ends_at ?? null;
  if (endsAt !== null && endsAt > 0 && endsAt <= now) return null;
  const cfg = mapRoomFocusConfig(roomRow);
  const targetDurationSec = cfg.mode === 'stopwatch' ? 0 : cfg.durationMin * 60;
  return {
    id: roomRow.active_round_id,
    mode: cfg.mode,
    durationMin: cfg.durationMin,
    targetDurationSec,
    strictMode: cfg.strictMode,
    forceLock: cfg.forceLock,
    leaveGraceSec: cfg.leaveGraceSec,
    taskTitle: cfg.taskTitle,
    startedAt: roomRow.active_round_started_at ?? now,
    endsAt,
    startedBy: roomRow.active_round_started_by ?? roomRow.owner_id,
  };
}

function isUserCurrentlyForceLocked(db, userId, now = Date.now()) {
  const row = db
    .prepare(
      'SELECT status, force_lock, started_at, target_duration_sec, updated_at FROM member_presence WHERE user_id = ?',
    )
    .get(userId);
  if (!row || row.status !== 'focusing' || !row.force_lock) return false;
  if (!row.updated_at || now - row.updated_at > ACTIVE_FORCE_LOCK_MAX_AGE_MS) return false;
  if (row.target_duration_sec > 0 && row.started_at > 0) {
    const endAt = row.started_at + row.target_duration_sec * 1000;
    if (now > endAt) return false;
  }
  return true;
}

/** 用户、小队房间、实时状态、互动与模板仓储 */
export class RoomRepo {
  constructor(db, unlockRepo, { maxRooms = 500 } = {}) {
    this.db = db;
    this.unlockRepo = unlockRepo;
    this.maxRooms = maxRooms;
    this.interactionCooldowns = new Map();
  }

  createUser({ nickname, avatarColor }) {
    const cleanName = sanitizeText(nickname, 16);
    if (!cleanName) throw new ApiError(400, '请输入 1~16 字的昵称');
    const color = normalizeColor(
      avatarColor,
      DEFAULT_AVATAR_COLORS[Math.floor(Math.random() * DEFAULT_AVATAR_COLORS.length)],
    );
    const id = generateId('u');
    const token = generateToken();
    const now = Date.now();
    return runInTransaction(this.db, () => {
      this.db
        .prepare('INSERT INTO users (id, token, nickname, avatar_color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, token, cleanName, color, now, now);
      this.db
        .prepare('INSERT INTO member_presence (user_id, today_date_key, week_key, updated_at) VALUES (?, ?, ?, ?)')
        .run(id, getLocalDateKey(), getCurrentWeekKey(), now);
      return {
        token,
        user: { id, nickname: cleanName, avatarColor: color, createdAt: now, updatedAt: now },
      };
    });
  }

  getUserByToken(token) {
    if (!token || typeof token !== 'string') return null;
    const row = this.db.prepare('SELECT * FROM users WHERE token = ?').get(token.trim());
    return mapUser(row);
  }

  updateUserProfile(userId, { nickname, avatarColor }) {
    const existing = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!existing) throw new ApiError(404, '用户不存在');
    const nextName = nickname !== undefined ? sanitizeText(nickname, 16) : existing.nickname;
    if (!nextName) throw new ApiError(400, '昵称不能为空');
    const nextColor =
      avatarColor !== undefined ? normalizeColor(avatarColor, existing.avatar_color) : existing.avatar_color;
    const now = Date.now();
    this.db
      .prepare('UPDATE users SET nickname = ?, avatar_color = ?, updated_at = ? WHERE id = ?')
      .run(nextName, nextColor, now, userId);
    return {
      id: userId,
      nickname: nextName,
      avatarColor: nextColor,
      createdAt: existing.created_at,
      updatedAt: now,
    };
  }

  getUserRoomCode(userId) {
    const row = this.db.prepare('SELECT room_code FROM room_members WHERE user_id = ?').get(userId);
    return row ? row.room_code : null;
  }

  getRoomMemberIds(rawCode) {
    const code = normalizeRoomCode(rawCode);
    return this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ?')
      .all(code)
      .map((r) => r.user_id);
  }

  createRoom(ownerId, { name, maxMembers, weeklyGoalMin, focusConfig }) {
    return runInTransaction(this.db, () => {
      const cleanName = sanitizeText(name, 20);
      if (!cleanName) throw new ApiError(400, '请填写小队名称');
      const currentRoom = this.getUserRoomCode(ownerId);
      if (currentRoom) {
        throw new ApiError(409, `你当前已在小队 ${currentRoom} 中，请先退出后再创建`);
      }
      const roomCnt = this.db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get()?.cnt ?? 0;
      if (roomCnt >= this.maxRooms) {
        throw new ApiError(503, '当前服务器房间数已达上限，请稍后再试');
      }
      const max = normalizeMaxMembers(maxMembers, 6);
      const weeklyGoal = normalizeWeeklyGoalMin(weeklyGoalMin, DEFAULT_WEEKLY_GOAL_MIN);
      const cfg = normalizeRoomFocusConfig(focusConfig, DEFAULT_ROOM_FOCUS_CONFIG);

      let code = '';
      for (let i = 0; i < 20; i += 1) {
        const candidate = generateRoomCode();
        const exists = this.db.prepare('SELECT code FROM rooms WHERE code = ?').get(candidate);
        if (!exists) {
          code = candidate;
          break;
        }
      }
      if (!code) throw new ApiError(500, '生成邀请码失败，请重试');

      const now = Date.now();
      this.db
        .prepare(
          `INSERT INTO rooms (
            code, name, owner_id, max_members, weekly_goal_min,
            focus_mode, focus_duration_min, focus_strict_mode, focus_force_lock,
            focus_leave_grace_sec, focus_task_title,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          code,
          cleanName,
          ownerId,
          max,
          weeklyGoal,
          cfg.mode,
          cfg.durationMin,
          cfg.strictMode ? 1 : 0,
          cfg.forceLock ? 1 : 0,
          cfg.leaveGraceSec,
          cfg.taskTitle,
          now,
          now,
        );
      this.db
        .prepare('INSERT INTO room_members (room_code, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .run(code, ownerId, 'owner', now);
      return code;
    });
  }

  joinRoom(userId, rawCode) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      if (code.length !== 6) throw new ApiError(400, '请输入正确的 6 位邀请码');
      const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      if (!room) throw new ApiError(404, '未找到该邀请码对应的小队');

      const already = this.db
        .prepare('SELECT room_code FROM room_members WHERE user_id = ?')
        .get(userId);
      if (already) {
        if (already.room_code === code) return code;
        throw new ApiError(409, `你已在小队 ${already.room_code} 中，请先退出后再加入新小队`);
      }

      const cntRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM room_members WHERE room_code = ?')
        .get(code);
      if ((cntRow?.cnt ?? 0) >= room.max_members) {
        throw new ApiError(409, `该小队已满员（${room.max_members}/${room.max_members}）`);
      }

      this.db
        .prepare('INSERT INTO room_members (room_code, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .run(code, userId, 'member', Date.now());
      return code;
    });
  }

  updateRoomSettings(userId, rawCode, { name, maxMembers, weeklyGoalMin, focusConfig }) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const member = this.db
        .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, userId);
      if (!member) throw new ApiError(403, '你不在该小队中');

      const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      if (!room) throw new ApiError(404, '小队不存在');
      if (room.owner_id !== userId) throw new ApiError(403, '只有队长可以修改小队设置');

      const now = Date.now();
      const nextName = name !== undefined ? sanitizeText(name, 20) : room.name;
      if (!nextName) throw new ApiError(400, '小队名称不能为空');
      const memberCnt =
        this.db.prepare('SELECT COUNT(*) AS cnt FROM room_members WHERE room_code = ?').get(code)?.cnt ?? 1;
      const requestedMax =
        maxMembers !== undefined ? normalizeMaxMembers(maxMembers, room.max_members) : room.max_members;
      const nextMax = Math.max(memberCnt, requestedMax);
      const nextWeekly =
        weeklyGoalMin !== undefined
          ? normalizeWeeklyGoalMin(weeklyGoalMin, room.weekly_goal_min)
          : room.weekly_goal_min;

      let nextCfg = mapRoomFocusConfig(room);
      if (focusConfig !== undefined) {
        if (mapActiveRound(room, now) !== null) {
          throw new ApiError(409, '全队正在同频专注中，请等待本轮结束或先结束本轮后再修改规则');
        }
        nextCfg = normalizeRoomFocusConfig(focusConfig, nextCfg);
      }

      this.db
        .prepare(
          `UPDATE rooms SET
            name = ?, max_members = ?, weekly_goal_min = ?,
            focus_mode = ?, focus_duration_min = ?, focus_strict_mode = ?,
            focus_force_lock = ?, focus_leave_grace_sec = ?, focus_task_title = ?,
            updated_at = ?
          WHERE code = ?`,
        )
        .run(
          nextName,
          nextMax,
          nextWeekly,
          nextCfg.mode,
          nextCfg.durationMin,
          nextCfg.strictMode ? 1 : 0,
          nextCfg.forceLock ? 1 : 0,
          nextCfg.leaveGraceSec,
          nextCfg.taskTitle,
          now,
          code,
        );
      return code;
    });
  }

  startGroupFocus(ownerId, rawCode, focusConfigInput) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const member = this.db
        .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, ownerId);
      if (!member) throw new ApiError(403, '你不在该小队中');

      const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      if (!room) throw new ApiError(404, '小队不存在');
      if (room.owner_id !== ownerId) throw new ApiError(403, '只有队长可以发起全队同步专注');

      const now = Date.now();
      if (mapActiveRound(room, now) !== null) {
        throw new ApiError(409, '当前已有一轮进行中的全队专注');
      }

      const currentCfg = mapRoomFocusConfig(room);
      const nextCfg =
        focusConfigInput !== undefined
          ? normalizeRoomFocusConfig(focusConfigInput, currentCfg)
          : currentCfg;
      const roundId = generateId('rnd');
      const targetDurationSec = nextCfg.mode === 'stopwatch' ? 0 : nextCfg.durationMin * 60;
      const endsAt = targetDurationSec > 0 ? now + targetDurationSec * 1000 : null;

      this.db
        .prepare(
          `UPDATE rooms SET
            focus_mode = ?, focus_duration_min = ?, focus_strict_mode = ?,
            focus_force_lock = ?, focus_leave_grace_sec = ?, focus_task_title = ?,
            active_round_id = ?, active_round_started_at = ?, active_round_ends_at = ?, active_round_started_by = ?,
            updated_at = ?
          WHERE code = ?`,
        )
        .run(
          nextCfg.mode,
          nextCfg.durationMin,
          nextCfg.strictMode ? 1 : 0,
          nextCfg.forceLock ? 1 : 0,
          nextCfg.leaveGraceSec,
          nextCfg.taskTitle,
          roundId,
          now,
          endsAt,
          ownerId,
          now,
          code,
        );

      const round = {
        id: roundId,
        mode: nextCfg.mode,
        durationMin: nextCfg.durationMin,
        targetDurationSec,
        strictMode: nextCfg.strictMode,
        forceLock: nextCfg.forceLock,
        leaveGraceSec: nextCfg.leaveGraceSec,
        taskTitle: nextCfg.taskTitle,
        startedAt: now,
        endsAt,
        startedBy: ownerId,
      };
      return { code, round };
    });
  }

  stopGroupFocus(ownerId, rawCode) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const member = this.db
        .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, ownerId);
      if (!member) throw new ApiError(403, '你不在该小队中');

      const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      if (!room) throw new ApiError(404, '小队不存在');
      if (room.owner_id !== ownerId) throw new ApiError(403, '只有队长可以结束本轮全队专注');

      const now = Date.now();
      const activeRound = mapActiveRound(room, now);
      if (!activeRound) {
        this.db
          .prepare(
            `UPDATE rooms SET
              active_round_id = NULL, active_round_started_at = NULL,
              active_round_ends_at = NULL, active_round_started_by = NULL,
              updated_at = ?
            WHERE code = ?`,
          )
          .run(now, code);
        return { code, stoppedRoundId: null };
      }

      const memberIds = this.getRoomMemberIds(code);
      if (
        activeRound.forceLock &&
        (!activeRound.endsAt || activeRound.endsAt > now) &&
        memberIds.length >= 2 &&
        memberIds.some((mid) => isUserCurrentlyForceLocked(this.db, mid, now))
      ) {
        throw new ApiError(409, '全队强制锁机进行中，不可直接结束本轮；如需提前退出请走双人联锁密码解锁');
      }

      this.db
        .prepare(
          `UPDATE rooms SET
            active_round_id = NULL, active_round_started_at = NULL,
            active_round_ends_at = NULL, active_round_started_by = NULL,
            updated_at = ?
          WHERE code = ?`,
        )
        .run(now, code);
      return { code, stoppedRoundId: activeRound.id };
    });
  }

  leaveRoom(userId, rawCode) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const membership = this.db
        .prepare('SELECT * FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, userId);
      if (!membership) throw new ApiError(404, '你不在此小队中');

      const memberCnt =
        this.db.prepare('SELECT COUNT(*) AS cnt FROM room_members WHERE room_code = ?').get(code)?.cnt ?? 0;
      if (memberCnt >= 2 && isUserCurrentlyForceLocked(this.db, userId)) {
        throw new ApiError(409, '强制锁机联锁进行中，请先完成或由队友协助解锁后再退出');
      }

      const cancelledRequests = this.unlockRepo.cancelPendingUnlockForUser(code, userId);
      this.db.prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?').run(code, userId);
      const remaining = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? ORDER BY joined_at ASC')
        .all(code);
      if (remaining.length === 0) {
        this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
        return { roomDeleted: true, nextOwnerId: null, cancelledRequests };
      }
      if (membership.role === 'owner') {
        const nextOwnerId = remaining[0].user_id;
        this.db
          .prepare('UPDATE room_members SET role = ? WHERE room_code = ? AND user_id = ?')
          .run('owner', code, nextOwnerId);
        this.db
          .prepare('UPDATE rooms SET owner_id = ?, updated_at = ? WHERE code = ?')
          .run(nextOwnerId, Date.now(), code);
        return { roomDeleted: false, nextOwnerId, cancelledRequests };
      }
      return { roomDeleted: false, nextOwnerId: null, cancelledRequests };
    });
  }

  kickMember(ownerId, rawCode, targetUserId) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const ownerMembership = this.db
        .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, ownerId);
      if (!ownerMembership) throw new ApiError(403, '你不在该小队中');

      const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      if (!room) throw new ApiError(404, '小队不存在');
      if (room.owner_id !== ownerId) throw new ApiError(403, '只有队长可以移出成员');
      if (!targetUserId || targetUserId === ownerId) throw new ApiError(400, '不能移出自己');
      const target = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, targetUserId);
      if (!target) throw new ApiError(404, '该成员不在小队中');

      const memberCnt =
        this.db.prepare('SELECT COUNT(*) AS cnt FROM room_members WHERE room_code = ?').get(code)?.cnt ?? 0;
      if (memberCnt <= 2 && isUserCurrentlyForceLocked(this.db, ownerId)) {
        throw new ApiError(409, '你当前处于双人联锁锁机中，不可移出唯一队友');
      }

      const cancelledRequests = this.unlockRepo.cancelPendingUnlockForUser(code, targetUserId);
      this.db.prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?').run(code, targetUserId);
      return { code, kickedUserId: targetUserId, cancelledRequests };
    });
  }

  upsertPresence(userId, payload) {
    const now = Date.now();
    // 统一采用服务端东八区日期键与周键，消除跨容器时区与周一 00:00~08:00 榜清零
    const todayDateKey = getLocalDateKey(new Date(now));
    const weekKey = getCurrentWeekKey(new Date(now));
    const allowedAppsJson = JSON.stringify(payload.allowedAppNames ?? []);
    this.db
      .prepare(
        `INSERT INTO member_presence (
          user_id, status, task_title, subject_name, subject_color,
          started_at, target_duration_sec, strict_mode, force_lock,
          force_lock_enabled, leave_grace_sec, allowed_apps_json,
          today_date_key, today_minutes, today_score, today_tasks_done,
          week_key, week_minutes, streak_days, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          status = excluded.status,
          task_title = excluded.task_title,
          subject_name = excluded.subject_name,
          subject_color = excluded.subject_color,
          started_at = excluded.started_at,
          target_duration_sec = excluded.target_duration_sec,
          strict_mode = excluded.strict_mode,
          force_lock = excluded.force_lock,
          force_lock_enabled = excluded.force_lock_enabled,
          leave_grace_sec = excluded.leave_grace_sec,
          allowed_apps_json = excluded.allowed_apps_json,
          today_date_key = excluded.today_date_key,
          today_minutes = excluded.today_minutes,
          today_score = excluded.today_score,
          today_tasks_done = excluded.today_tasks_done,
          week_key = excluded.week_key,
          week_minutes = excluded.week_minutes,
          streak_days = excluded.streak_days,
          updated_at = excluded.updated_at`,
      )
      .run(
        userId,
        payload.status,
        payload.taskTitle,
        payload.subjectName,
        payload.subjectColor,
        payload.startedAt,
        payload.targetDurationSec,
        payload.strictMode ? 1 : 0,
        payload.forceLock ? 1 : 0,
        payload.forceLockEnabled ? 1 : 0,
        payload.leaveGraceSec ?? 20,
        allowedAppsJson,
        todayDateKey,
        payload.todayMinutes,
        payload.todayScore,
        payload.todayTasksDone,
        weekKey,
        payload.weekMinutes,
        payload.streakDays,
        now,
      );
  }

  createInteraction(fromUserId, rawCode, { toUserId, kind, message }) {
    const code = normalizeRoomCode(rawCode);
    const senderMembership = this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, fromUserId);
    if (!senderMembership) throw new ApiError(403, '你不在该小队中');
    if (!VALID_INTERACTION_KINDS.has(kind)) throw new ApiError(400, '不支持的互动类型');

    const targetId = typeof toUserId === 'string' && toUserId.trim() ? toUserId.trim() : null;
    if (!targetId && kind === 'nudge') {
      throw new ApiError(400, '催学需指定 1 位队友，不支持全队催学');
    }
    if (targetId) {
      if (targetId === fromUserId) {
        throw new ApiError(400, '不能给自己发送互动提醒');
      }
      const targetExists = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, targetId);
      if (!targetExists) throw new ApiError(404, '目标队友不在小队中');
    }

    const cooldownMs = INTERACTION_COOLDOWN_MS[kind] ?? 15_000;
    const now = Date.now();
    const cooldownKey = `${code}:${fromUserId}:${targetId || 'all'}:${kind}`;
    const memLastAt = this.interactionCooldowns.get(cooldownKey) || 0;
    if (now - memLastAt < cooldownMs) {
      const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - (now - memLastAt)) / 1000));
      throw new ApiError(429, `发送太频繁啦，请 ${retryAfterSec} 秒后再试`, { retryAfterSec });
    }

    const recent = targetId
      ? this.db
          .prepare(
            'SELECT created_at FROM room_interactions WHERE room_code = ? AND from_user_id = ? AND to_user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1',
          )
          .get(code, fromUserId, targetId, kind)
      : this.db
          .prepare(
            'SELECT created_at FROM room_interactions WHERE room_code = ? AND from_user_id = ? AND to_user_id IS NULL AND kind = ? ORDER BY created_at DESC LIMIT 1',
          )
          .get(code, fromUserId, kind);

    if (recent && now - recent.created_at < cooldownMs) {
      const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - (now - recent.created_at)) / 1000));
      this.interactionCooldowns.set(cooldownKey, recent.created_at);
      throw new ApiError(429, `发送太频繁啦，请 ${retryAfterSec} 秒后再试`, { retryAfterSec });
    }

    const defaultMsg =
      kind === 'nudge'
        ? '戳了你一下，该开工学习啦'
        : kind === 'coffee'
          ? '给你递了一杯热咖啡，稳住专注'
          : '为你加油打气，继续冲';
    const cleanMsg = sanitizeText(message, 40, defaultMsg);
    const id = generateId('act');
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          'INSERT INTO room_interactions (id, room_code, from_user_id, to_user_id, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, code, fromUserId, targetId, kind, cleanMsg, now);

      // 仅保留最新 N 条互动，防数据库膨胀
      this.db
        .prepare(
          `DELETE FROM room_interactions
           WHERE room_code = ? AND id NOT IN (
             SELECT id FROM room_interactions WHERE room_code = ? ORDER BY created_at DESC LIMIT ?
           )`,
        )
        .run(code, code, MAX_ROOM_INTERACTIONS);
    });

    this.interactionCooldowns.set(cooldownKey, now);
    if (this.interactionCooldowns.size > 5000) {
      const expireAt = now - 60_000;
      for (const [k, ts] of this.interactionCooldowns.entries()) {
        if (ts < expireAt) this.interactionCooldowns.delete(k);
      }
    }

    const fromUser = this.db.prepare('SELECT id, nickname, avatar_color FROM users WHERE id = ?').get(fromUserId);
    const toUser = targetId
      ? this.db.prepare('SELECT id, nickname FROM users WHERE id = ?').get(targetId)
      : null;

    return {
      id,
      roomCode: code,
      fromUserId,
      fromNickname: fromUser?.nickname ?? '队友',
      fromAvatarColor: fromUser?.avatar_color ?? '#2563EB',
      toUserId: targetId,
      toNickname: toUser?.nickname ?? null,
      kind,
      message: cleanMsg,
      createdAt: now,
    };
  }

  shareTemplate(authorId, rawCode, tpl) {
    const code = normalizeRoomCode(rawCode);
    const member = this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, authorId);
    if (!member) throw new ApiError(403, '你不在该小队中');

    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM room_templates WHERE room_code = ?')
      .get(code);
    if ((countRow?.cnt ?? 0) >= MAX_ROOM_TEMPLATES) {
      throw new ApiError(409, `小队共享模板已达上限（${MAX_ROOM_TEMPLATES} 套），请先清理旧模板`);
    }

    const id = generateId('rtpl');
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO room_templates (id, room_code, author_id, name, category, description, items_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, code, authorId, tpl.name, tpl.category, tpl.description, JSON.stringify(tpl.items), now);

    const author = this.db.prepare('SELECT nickname FROM users WHERE id = ?').get(authorId);
    return {
      id,
      roomCode: code,
      authorId,
      authorNickname: author?.nickname ?? '队友',
      name: tpl.name,
      category: tpl.category,
      description: tpl.description,
      items: tpl.items,
      createdAt: now,
    };
  }

  deleteTemplate(userId, rawCode, templateId) {
    const code = normalizeRoomCode(rawCode);
    const member = this.db
      .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, userId);
    if (!member) throw new ApiError(403, '你不在该小队中');

    const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) throw new ApiError(404, '小队不存在');
    const tpl = this.db
      .prepare('SELECT * FROM room_templates WHERE id = ? AND room_code = ?')
      .get(templateId, code);
    if (!tpl) throw new ApiError(404, '模板不存在');
    if (tpl.author_id !== userId && room.owner_id !== userId) {
      throw new ApiError(403, '只有分享者或队长可以删除该模板');
    }
    this.db.prepare('DELETE FROM room_templates WHERE id = ?').run(templateId);
  }

  getRoomSnapshot(rawCode, onlineUserIds = new Set()) {
    const code = normalizeRoomCode(rawCode);
    const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) return null;

    const now = Date.now();
    const todayKey = getLocalDateKey(new Date(now));
    const currentWeekKey = getCurrentWeekKey(new Date(now));

    const memberRows = this.db
      .prepare(
        `SELECT rm.role, rm.joined_at, u.id, u.nickname, u.avatar_color,
                p.status, p.task_title, p.subject_name, p.subject_color,
                p.started_at, p.target_duration_sec, p.strict_mode, p.force_lock,
                p.force_lock_enabled, p.leave_grace_sec, p.allowed_apps_json,
                p.today_date_key, p.today_minutes, p.today_score, p.today_tasks_done,
                p.week_key, p.week_minutes, p.streak_days, p.updated_at AS presence_updated_at
         FROM room_members rm
         JOIN users u ON u.id = rm.user_id
         LEFT JOIN member_presence p ON p.user_id = rm.user_id
         WHERE rm.room_code = ?
         ORDER BY CASE WHEN rm.role = 'owner' THEN 0 ELSE 1 END, rm.joined_at ASC`,
      )
      .all(code);

    const members = memberRows.map((row) => {
      const online = onlineUserIds.has(row.id);
      const sameDay = row.today_date_key === todayKey;
      const sameWeek = row.week_key === currentWeekKey;
      let status = row.status || 'idle';
      if (!online && status !== 'idle') {
        const updatedAt = row.presence_updated_at ?? 0;
        const staleByAge = !updatedAt || now - updatedAt > STALE_OFFLINE_FOCUS_MS;
        const staleByTimer =
          row.target_duration_sec > 0 &&
          row.started_at > 0 &&
          now > row.started_at + row.target_duration_sec * 1000 + TIMED_FOCUS_GRACE_MS;
        if (staleByAge || staleByTimer) {
          status = 'idle';
        }
      }
      let allowedAppNames = [];
      if (row.allowed_apps_json) {
        try {
          const parsed = JSON.parse(row.allowed_apps_json);
          if (Array.isArray(parsed)) allowedAppNames = parsed.filter((s) => typeof s === 'string');
        } catch {
          allowedAppNames = [];
        }
      }
      return {
        userId: row.id,
        nickname: row.nickname,
        avatarColor: row.avatar_color,
        role: row.role,
        joinedAt: row.joined_at,
        online,
        presence: {
          status,
          taskTitle: status === 'idle' ? '' : row.task_title || '',
          subjectName: status === 'idle' ? '' : row.subject_name || '',
          subjectColor: row.subject_color || '#2563EB',
          startedAt: status === 'idle' ? null : (row.started_at ?? null),
          targetDurationSec: status === 'idle' ? 0 : (row.target_duration_sec ?? 0),
          strictMode: status === 'idle' ? false : Boolean(row.strict_mode),
          forceLock: status === 'idle' ? false : Boolean(row.force_lock),
          forceLockEnabled: Boolean(row.force_lock_enabled ?? row.force_lock),
          leaveGraceSec: row.leave_grace_sec ?? 20,
          allowedAppNames,
          todayMinutes: sameDay ? (row.today_minutes ?? 0) : 0,
          todayScore: sameDay ? (row.today_score ?? 0) : 0,
          todayTasksDone: sameDay ? (row.today_tasks_done ?? 0) : 0,
          weekMinutes: sameWeek ? (row.week_minutes ?? 0) : 0,
          streakDays: row.streak_days ?? 0,
          updatedAt: row.presence_updated_at ?? row.joined_at,
        },
      };
    });

    const interactionRows = this.db
      .prepare(
        `SELECT a.id, a.room_code, a.from_user_id, a.to_user_id, a.kind, a.message, a.created_at,
                fu.nickname AS from_nickname, fu.avatar_color AS from_avatar_color,
                tu.nickname AS to_nickname
         FROM room_interactions a
         JOIN users fu ON fu.id = a.from_user_id
         LEFT JOIN users tu ON tu.id = a.to_user_id
         WHERE a.room_code = ?
         ORDER BY a.created_at DESC
         LIMIT 30`,
      )
      .all(code);

    const interactions = interactionRows.map((row) => ({
      id: row.id,
      roomCode: row.room_code,
      fromUserId: row.from_user_id,
      fromNickname: row.from_nickname,
      fromAvatarColor: row.from_avatar_color,
      toUserId: row.to_user_id ?? null,
      toNickname: row.to_nickname ?? null,
      kind: row.kind,
      message: row.message,
      createdAt: row.created_at,
    }));

    const templateRows = this.db
      .prepare(
        `SELECT t.*, u.nickname AS author_nickname
         FROM room_templates t
         JOIN users u ON u.id = t.author_id
         WHERE t.room_code = ?
         ORDER BY t.created_at DESC`,
      )
      .all(code);

    const templates = templateRows.map((row) => {
      let items = [];
      try {
        items = JSON.parse(row.items_json);
      } catch {
        items = [];
      }
      return {
        id: row.id,
        roomCode: row.room_code,
        authorId: row.author_id,
        authorNickname: row.author_nickname,
        name: row.name,
        category: row.category,
        description: row.description,
        items,
        createdAt: row.created_at,
      };
    });

    const teamWeekMinutes = members.reduce((sum, m) => sum + m.presence.weekMinutes, 0);
    const teamTodayMinutes = members.reduce((sum, m) => sum + m.presence.todayMinutes, 0);

    return {
      room: {
        code: room.code,
        name: room.name,
        ownerId: room.owner_id,
        maxMembers: room.max_members,
        weeklyGoalMin: room.weekly_goal_min,
        focusConfig: mapRoomFocusConfig(room),
        activeRound: mapActiveRound(room, now),
        createdAt: room.created_at,
        updatedAt: room.updated_at,
      },
      weekKey: currentWeekKey,
      teamTodayMinutes,
      teamWeekMinutes,
      members,
      interactions,
      templates,
      serverTime: now,
    };
  }
}
