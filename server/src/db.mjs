import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ApiError,
  DEFAULT_AVATAR_COLORS,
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
  normalizeWeeklyGoalMin,
  sanitizeText,
} from './protocol.mjs';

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

/** 基于 node:sqlite 的轻量数据访问层 */
export class MultiplayerDb {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        token TEXT UNIQUE NOT NULL,
        nickname TEXT NOT NULL,
        avatar_color TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        max_members INTEGER NOT NULL DEFAULT 6,
        weekly_goal_min INTEGER NOT NULL DEFAULT ${DEFAULT_WEEKLY_GOAL_MIN},
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS room_members (
        room_code TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (room_code, user_id),
        UNIQUE (user_id),
        FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS member_presence (
        user_id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'idle',
        task_title TEXT NOT NULL DEFAULT '',
        subject_name TEXT NOT NULL DEFAULT '',
        subject_color TEXT NOT NULL DEFAULT '#2563EB',
        started_at INTEGER,
        target_duration_sec INTEGER NOT NULL DEFAULT 0,
        strict_mode INTEGER NOT NULL DEFAULT 0,
        force_lock INTEGER NOT NULL DEFAULT 0,
        today_date_key TEXT NOT NULL DEFAULT '',
        today_minutes INTEGER NOT NULL DEFAULT 0,
        today_score INTEGER NOT NULL DEFAULT 0,
        today_tasks_done INTEGER NOT NULL DEFAULT 0,
        week_key TEXT NOT NULL DEFAULT '',
        week_minutes INTEGER NOT NULL DEFAULT 0,
        streak_days INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS room_interactions (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        from_user_id TEXT NOT NULL,
        to_user_id TEXT,
        kind TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE,
        FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_interactions_room_time
        ON room_interactions(room_code, created_at DESC);

      CREATE TABLE IF NOT EXISTS room_templates (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        author_id TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        items_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE,
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_templates_room_time
        ON room_templates(room_code, created_at DESC);
    `);
  }

  close() {
    this.db.close();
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

  createRoom(ownerId, { name, maxMembers, weeklyGoalMin }) {
    const cleanName = sanitizeText(name, 20);
    if (!cleanName) throw new ApiError(400, '请填写小队名称');
    const currentRoom = this.getUserRoomCode(ownerId);
    if (currentRoom) {
      throw new ApiError(409, `你当前已在小队 ${currentRoom} 中，请先退出后再创建`);
    }
    const max = normalizeMaxMembers(maxMembers, 6);
    const weeklyGoal = normalizeWeeklyGoalMin(weeklyGoalMin, DEFAULT_WEEKLY_GOAL_MIN);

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
        'INSERT INTO rooms (code, name, owner_id, max_members, weekly_goal_min, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(code, cleanName, ownerId, max, weeklyGoal, now, now);
    this.db
      .prepare('INSERT INTO room_members (room_code, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
      .run(code, ownerId, 'owner', now);
    return code;
  }

  joinRoom(userId, rawCode) {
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
  }

  updateRoomSettings(userId, rawCode, { name, maxMembers, weeklyGoalMin }) {
    const code = normalizeRoomCode(rawCode);
    const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) throw new ApiError(404, '小队不存在');
    if (room.owner_id !== userId) throw new ApiError(403, '只有队长可以修改小队设置');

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
    this.db
      .prepare('UPDATE rooms SET name = ?, max_members = ?, weekly_goal_min = ?, updated_at = ? WHERE code = ?')
      .run(nextName, nextMax, nextWeekly, Date.now(), code);
    return code;
  }

  leaveRoom(userId, rawCode) {
    const code = normalizeRoomCode(rawCode);
    const membership = this.db
      .prepare('SELECT * FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, userId);
    if (!membership) throw new ApiError(404, '你不在此小队中');

    this.db.prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?').run(code, userId);
    const remaining = this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ? ORDER BY joined_at ASC')
      .all(code);
    if (remaining.length === 0) {
      this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
      return { roomDeleted: true, nextOwnerId: null };
    }
    if (membership.role === 'owner') {
      const nextOwnerId = remaining[0].user_id;
      this.db
        .prepare('UPDATE room_members SET role = ? WHERE room_code = ? AND user_id = ?')
        .run('owner', code, nextOwnerId);
      this.db
        .prepare('UPDATE rooms SET owner_id = ?, updated_at = ? WHERE code = ?')
        .run(nextOwnerId, Date.now(), code);
      return { roomDeleted: false, nextOwnerId };
    }
    return { roomDeleted: false, nextOwnerId: null };
  }

  kickMember(ownerId, rawCode, targetUserId) {
    const code = normalizeRoomCode(rawCode);
    const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) throw new ApiError(404, '小队不存在');
    if (room.owner_id !== ownerId) throw new ApiError(403, '只有队长可以移出成员');
    if (!targetUserId || targetUserId === ownerId) throw new ApiError(400, '不能移出自己');
    const target = this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, targetUserId);
    if (!target) throw new ApiError(404, '该成员不在小队中');
    this.db.prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?').run(code, targetUserId);
    return { code, kickedUserId: targetUserId };
  }

  upsertPresence(userId, payload) {
    const now = Date.now();
    const todayDateKey = getLocalDateKey();
    const weekKey = payload.weekKey || getCurrentWeekKey();
    this.db
      .prepare(
        `INSERT INTO member_presence (
          user_id, status, task_title, subject_name, subject_color,
          started_at, target_duration_sec, strict_mode, force_lock,
          today_date_key, today_minutes, today_score, today_tasks_done,
          week_key, week_minutes, streak_days, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          status = excluded.status,
          task_title = excluded.task_title,
          subject_name = excluded.subject_name,
          subject_color = excluded.subject_color,
          started_at = excluded.started_at,
          target_duration_sec = excluded.target_duration_sec,
          strict_mode = excluded.strict_mode,
          force_lock = excluded.force_lock,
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
    if (targetId) {
      if (targetId === fromUserId && kind === 'nudge') {
        throw new ApiError(400, '不能催学自己');
      }
      const targetExists = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, targetId);
      if (!targetExists) throw new ApiError(404, '目标队友不在小队中');
    }

    const cooldownMs = INTERACTION_COOLDOWN_MS[kind] ?? 15_000;
    const now = Date.now();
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

  getRoomMemberIds(rawCode) {
    const code = normalizeRoomCode(rawCode);
    return this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ?')
      .all(code)
      .map((r) => r.user_id);
  }

  getRoomSnapshot(rawCode, onlineUserIds = new Set()) {
    const code = normalizeRoomCode(rawCode);
    const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) return null;

    const todayKey = getLocalDateKey();
    const currentWeekKey = getCurrentWeekKey();

    const memberRows = this.db
      .prepare(
        `SELECT rm.role, rm.joined_at, u.id, u.nickname, u.avatar_color,
                p.status, p.task_title, p.subject_name, p.subject_color,
                p.started_at, p.target_duration_sec, p.strict_mode, p.force_lock,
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
      const sameDay = row.today_date_key === todayKey;
      const sameWeek = row.week_key === currentWeekKey;
      return {
        userId: row.id,
        nickname: row.nickname,
        avatarColor: row.avatar_color,
        role: row.role,
        joinedAt: row.joined_at,
        online: onlineUserIds.has(row.id),
        presence: {
          status: row.status || 'idle',
          taskTitle: row.task_title || '',
          subjectName: row.subject_name || '',
          subjectColor: row.subject_color || '#2563EB',
          startedAt: row.started_at ?? null,
          targetDurationSec: row.target_duration_sec ?? 0,
          strictMode: Boolean(row.strict_mode),
          forceLock: Boolean(row.force_lock),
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
        createdAt: room.created_at,
        updatedAt: room.updated_at,
      },
      weekKey: currentWeekKey,
      teamTodayMinutes,
      teamWeekMinutes,
      members,
      interactions,
      templates,
      serverTime: Date.now(),
    };
  }
}
