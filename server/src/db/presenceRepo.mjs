import { getCurrentWeekKey, getLocalDateKey, normalizeRoomCode } from '../protocol.mjs';
import { mapActiveRound, mapRoomFocusConfig } from './roomMappers.mjs';

const STALE_OFFLINE_FOCUS_MS = 2 * 3600_000;
const TIMED_FOCUS_GRACE_MS = 10 * 60_000;

/** 成员实时状态上报与小队快照聚合仓储 */
export class PresenceRepo {
  constructor(db) {
    this.db = db;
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
