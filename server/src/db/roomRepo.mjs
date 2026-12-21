import {
  ApiError,
  DEFAULT_ROOM_FOCUS_CONFIG,
  DEFAULT_WEEKLY_GOAL_MIN,
  generateId,
  generateRoomCode,
  normalizeMaxMembers,
  normalizeRoomCode,
  normalizeRoomFocusConfig,
  normalizeWeeklyGoalMin,
  sanitizeText,
} from '../protocol.mjs';
import { mapActiveRound, mapRoomFocusConfig } from './roomMappers.mjs';
import { runInTransaction } from './schema.mjs';

/** 小队房间生命周期、成员管理与全组统一专注仓储 */
export class RoomRepo {
  constructor(db, unlockRepo, { maxRooms = 500 } = {}) {
    this.db = db;
    this.unlockRepo = unlockRepo;
    this.maxRooms = maxRooms;
  }

  requireRoomOwner(rawCode, userId, ownerErrMsg) {
    const code = normalizeRoomCode(rawCode);
    const member = this.db
      .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, userId);
    if (!member) throw new ApiError(403, '你不在该小队中');

    const room = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) throw new ApiError(404, '小队不存在');
    if (room.owner_id !== userId) throw new ApiError(403, ownerErrMsg);
    return { code, room };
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
      let roomCnt = this.db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get()?.cnt ?? 0;
      if (roomCnt >= this.maxRooms) {
        this.pruneInactiveRooms(3 * 24 * 3600_000, new Set(), Date.now());
        roomCnt = this.db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get()?.cnt ?? 0;
        if (roomCnt >= this.maxRooms) {
          throw new ApiError(503, '当前服务器房间数已达上限，请稍后再试');
        }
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
      const { code, room } = this.requireRoomOwner(rawCode, userId, '只有队长可以修改小队设置');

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
      const { code, room } = this.requireRoomOwner(rawCode, ownerId, '只有队长可以发起全队同步专注');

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
      const { code, room } = this.requireRoomOwner(rawCode, ownerId, '只有队长可以结束本轮全队专注');

      const now = Date.now();
      const activeRound = mapActiveRound(room, now);
      this.db
        .prepare(
          `UPDATE rooms SET
            active_round_id = NULL, active_round_started_at = NULL,
            active_round_ends_at = NULL, active_round_started_by = NULL,
            updated_at = ?
          WHERE code = ?`,
        )
        .run(now, code);
      return { code, stoppedRoundId: activeRound ? activeRound.id : null };
    });
  }

  closeRoom(ownerId, rawCode) {
    return runInTransaction(this.db, () => {
      const { code } = this.requireRoomOwner(rawCode, ownerId, '只有房主可以关闭整个房间');

      const memberIds = this.getRoomMemberIds(code);
      const ownerRow = this.db.prepare('SELECT nickname FROM users WHERE id = ?').get(ownerId);
      const closedByNickname = ownerRow?.nickname ?? '房主';
      this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
      return { code, memberIds, closedByUserId: ownerId, closedByNickname };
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
      if (membership.role === 'owner') {
        const closed = this.closeRoom(userId, code);
        return {
          roomDeleted: true,
          nextOwnerId: null,
          cancelledRequests: [],
          closedMemberIds: closed.memberIds,
          closedByNickname: closed.closedByNickname,
        };
      }
      if (memberCnt >= 2) {
        throw new ApiError(403, '退出房间需向房间内任意 1 位队友发起双人密码验证申请');
      }

      const cancelledRequests = this.unlockRepo.cancelPendingUnlockForUser(code, userId);
      this.db.prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?').run(code, userId);
      const remaining = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? ORDER BY joined_at ASC')
        .all(code);
      if (remaining.length === 0) {
        this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
      }
      return { roomDeleted: remaining.length === 0, nextOwnerId: null, cancelledRequests };
    });
  }

  kickMember(ownerId, rawCode, targetUserId) {
    return runInTransaction(this.db, () => {
      const { code } = this.requireRoomOwner(rawCode, ownerId, '只有队长可以移出成员');
      if (!targetUserId || targetUserId === ownerId) throw new ApiError(400, '不能移出自己');
      const target = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, targetUserId);
      if (!target) throw new ApiError(404, '该成员不在小队中');

      const cancelledRequests = this.unlockRepo.cancelPendingUnlockForUser(code, targetUserId);
      this.db.prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?').run(code, targetUserId);
      return { code, kickedUserId: targetUserId, cancelledRequests };
    });
  }

  /** 清理长期全员离线且无进行中轮次的僵死房间，防止房间数达到上限永久 503 */
  pruneInactiveRooms(staleMs = 7 * 24 * 3600_000, onlineUserIds = new Set(), now = Date.now()) {
    const cutoff = now - Math.max(0, staleMs);
    return runInTransaction(this.db, () => {
      const rooms = this.db.prepare('SELECT * FROM rooms').all();
      let deletedCount = 0;
      for (const room of rooms) {
        if (room.updated_at >= cutoff) continue;
        if (mapActiveRound(room, now) !== null) continue;
        const memberRows = this.db
          .prepare(
            `SELECT rm.user_id, rm.joined_at, p.updated_at AS presence_updated_at
             FROM room_members rm
             LEFT JOIN member_presence p ON p.user_id = rm.user_id
             WHERE rm.room_code = ?`,
          )
          .all(room.code);
        const hasOnlineOrRecent = memberRows.some((m) => {
          if (onlineUserIds.has(m.user_id)) return true;
          const lastSeen = m.presence_updated_at ?? m.joined_at ?? 0;
          return lastSeen >= cutoff;
        });
        if (!hasOnlineOrRecent) {
          this.db.prepare('DELETE FROM rooms WHERE code = ?').run(room.code);
          deletedCount += 1;
        }
      }
      return deletedCount;
    });
  }
}
