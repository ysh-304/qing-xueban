import {
  ApiError,
  UNLOCK_REQUEST_COOLDOWN_MS,
  UNLOCK_REQUEST_TTL_MS,
  generateId,
  normalizeRoomCode,
} from '../protocol.mjs';
import { runInTransaction } from './schema.mjs';

const UNLOCK_HISTORY_RETENTION_MS = 24 * 60 * 60_000;

function mapUnlockRequestRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    roomCode: row.room_code,
    requesterId: row.requester_id,
    requesterNickname: row.requester_nickname ?? '队友',
    requesterAvatarColor: row.requester_avatar_color ?? '#2563EB',
    targetUserId: row.target_user_id,
    targetNickname: row.target_nickname ?? '队友',
    action: row.action,
    sessionId: row.session_id,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

/** 定向双人联锁解锁申请仓储 */
export class UnlockRepo {
  constructor(db, options = {}) {
    this.db = db;
    this.lastRequestAtByUser = new Map();
    this.unlockCooldownMs = Number.isFinite(options.unlockCooldownMs)
      ? Math.max(0, options.unlockCooldownMs)
      : UNLOCK_REQUEST_COOLDOWN_MS;
  }

  expireStaleUnlockRequests(now = Date.now()) {
    this.db
      .prepare(
        "UPDATE unlock_requests SET status = 'expired', resolved_at = ? WHERE status = 'pending' AND expires_at <= ?",
      )
      .run(now, now);
    const pruneCutoff = now - UNLOCK_HISTORY_RETENTION_MS;
    this.db
      .prepare(
        "DELETE FROM unlock_requests WHERE status != 'pending' AND resolved_at IS NOT NULL AND resolved_at < ?",
      )
      .run(pruneCutoff);
  }

  getUnlockRequestById(requestId) {
    const row = this.db
      .prepare(
        `SELECT r.*,
                ru.nickname AS requester_nickname, ru.avatar_color AS requester_avatar_color,
                tu.nickname AS target_nickname
         FROM unlock_requests r
         JOIN users ru ON ru.id = r.requester_id
         JOIN users tu ON tu.id = r.target_user_id
         WHERE r.id = ?`,
      )
      .get(requestId);
    return mapUnlockRequestRow(row);
  }

  cancelPendingUnlockForUser(rawCode, userId) {
    const code = normalizeRoomCode(rawCode);
    const now = Date.now();
    const rows = this.db
      .prepare(
        "SELECT id FROM unlock_requests WHERE room_code = ? AND status = 'pending' AND (requester_id = ? OR target_user_id = ?)",
      )
      .all(code, userId, userId);
    if (rows.length === 0) return [];
    const results = [];
    for (const r of rows) {
      this.db
        .prepare("UPDATE unlock_requests SET status = 'cancelled', resolved_at = ? WHERE id = ?")
        .run(now, r.id);
      const mapped = this.getUnlockRequestById(r.id);
      if (mapped) results.push(mapped);
    }
    return results;
  }

  createUnlockRequest(requesterId, rawCode, { targetUserId, action, sessionId, reason }) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const now = Date.now();
      this.expireStaleUnlockRequests(now);

      const rawCleanSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
      const cleanSessionId = rawCleanSessionId || (action === 'leave_room' ? 'leave_room' : '');
      if (!cleanSessionId) {
        throw new ApiError(400, '缺少当前专注会话标识');
      }

      const requesterMember = this.db
        .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, requesterId);
      if (!requesterMember) throw new ApiError(403, '你不在该小队中');
      if (action === 'leave_room' && requesterMember.role === 'owner') {
        throw new ApiError(400, '房主请直接关闭房间，无需发起退房审批');
      }

      const memberCnt =
        this.db.prepare('SELECT COUNT(*) AS cnt FROM room_members WHERE room_code = ?').get(code)?.cnt ?? 0;
      if (memberCnt < 2) throw new ApiError(400, '小队当前少于 2 人，无需发起联锁解锁');

      if (targetUserId === requesterId) {
        throw new ApiError(400, '不能邀请自己协助解锁，请指定 1 位队友');
      }
      const targetMember = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, targetUserId);
      if (!targetMember) throw new ApiError(404, '所选队友不在当前小队中');

      // 冷却防轰炸：同一申请人 10 秒内最多发起 1 次解锁邀请
      if (this.unlockCooldownMs > 0) {
        const lastAt = this.lastRequestAtByUser.get(requesterId) || 0;
        if (now - lastAt < this.unlockCooldownMs) {
          const retryAfterSec = Math.max(1, Math.ceil((this.unlockCooldownMs - (now - lastAt)) / 1000));
          throw new ApiError(429, `发起解锁过于频繁，请 ${retryAfterSec} 秒后再试`, { retryAfterSec });
        }
      }

      // 若申请人已有旧的待审批申请，自动撤回并通知旧受邀人清理卡片
      const oldRows = this.db
        .prepare(
          "SELECT id FROM unlock_requests WHERE room_code = ? AND requester_id = ? AND status = 'pending'",
        )
        .all(code, requesterId);
      const cancelledRequests = [];
      for (const old of oldRows) {
        this.db
          .prepare("UPDATE unlock_requests SET status = 'cancelled', resolved_at = ? WHERE id = ?")
          .run(now, old.id);
        const mapped = this.getUnlockRequestById(old.id);
        if (mapped) cancelledRequests.push(mapped);
      }

      const id = generateId('ulr');
      const expiresAt = now + UNLOCK_REQUEST_TTL_MS;
      this.db
        .prepare(
          `INSERT INTO unlock_requests (
            id, room_code, requester_id, target_user_id, action, session_id, reason, status, created_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(id, code, requesterId, targetUserId, action, cleanSessionId, reason, now, expiresAt);

      this.lastRequestAtByUser.set(requesterId, now);
      if (this.lastRequestAtByUser.size > 5000) {
        const oldestCutoff = now - Math.max(this.unlockCooldownMs, UNLOCK_REQUEST_COOLDOWN_MS);
        for (const [k, ts] of this.lastRequestAtByUser.entries()) {
          if (ts < oldestCutoff) this.lastRequestAtByUser.delete(k);
        }
      }

      return {
        request: this.getUnlockRequestById(id),
        cancelledRequests,
      };
    });
  }

  respondUnlockRequest(targetUserId, rawCode, requestId, decision) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const now = Date.now();
      this.expireStaleUnlockRequests(now);

      const member = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, targetUserId);
      if (!member) throw new ApiError(403, '你不在该小队中');

      const row = this.db
        .prepare('SELECT * FROM unlock_requests WHERE id = ? AND room_code = ?')
        .get(requestId, code);
      if (!row) throw new ApiError(404, '解锁申请不存在或已失效');
      if (row.target_user_id !== targetUserId) {
        throw new ApiError(403, '仅被邀请的指定队友可以审批该解锁申请');
      }
      if (row.status !== 'pending') {
        throw new ApiError(409, '该解锁申请已处理或已过期');
      }
      if (decision !== 'approve' && decision !== 'reject') {
        throw new ApiError(400, '无效的审批决定');
      }
      const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
      this.db
        .prepare('UPDATE unlock_requests SET status = ?, resolved_at = ? WHERE id = ?')
        .run(nextStatus, now, requestId);
      const resolvedRequest = this.getUnlockRequestById(requestId);

      if (decision === 'approve' && row.action === 'leave_room') {
        const reqMember = this.db
          .prepare('SELECT role FROM room_members WHERE room_code = ? AND user_id = ?')
          .get(code, row.requester_id);
        if (reqMember && reqMember.role === 'owner') {
          this.db
            .prepare("UPDATE unlock_requests SET status = 'cancelled', resolved_at = ? WHERE id = ?")
            .run(now, requestId);
          throw new ApiError(409, '房主不可通过审批退房，请直接关闭房间');
        }
        const cancelledRequests = this.cancelPendingUnlockForUser(code, row.requester_id);
        this.db
          .prepare('DELETE FROM room_members WHERE room_code = ? AND user_id = ?')
          .run(code, row.requester_id);
        const remainingCnt =
          this.db.prepare('SELECT COUNT(*) AS cnt FROM room_members WHERE room_code = ?').get(code)?.cnt ?? 0;
        if (remainingCnt === 0) {
          this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
        }
        return {
          request: resolvedRequest,
          leftRoomUserId: row.requester_id,
          cancelledRequests,
        };
      }
      return {
        request: resolvedRequest,
        leftRoomUserId: null,
        cancelledRequests: [],
      };
    });
  }

  cancelUnlockRequest(requesterId, rawCode, requestId) {
    return runInTransaction(this.db, () => {
      const code = normalizeRoomCode(rawCode);
      const now = Date.now();
      this.expireStaleUnlockRequests(now);

      const member = this.db
        .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
        .get(code, requesterId);
      if (!member) throw new ApiError(403, '你不在该小队中');

      const row = this.db
        .prepare('SELECT * FROM unlock_requests WHERE id = ? AND room_code = ?')
        .get(requestId, code);
      if (!row) throw new ApiError(404, '解锁申请不存在');
      if (row.requester_id !== requesterId) {
        throw new ApiError(403, '只有申请人可以撤回该解锁申请');
      }
      if (row.status !== 'pending') {
        throw new ApiError(409, '该解锁申请已处理或已失效');
      }
      this.db
        .prepare("UPDATE unlock_requests SET status = 'cancelled', resolved_at = ? WHERE id = ?")
        .run(now, requestId);
      return this.getUnlockRequestById(requestId);
    });
  }

  getUserUnlockRequests(userId, rawCode) {
    if (!rawCode) return [];
    const code = normalizeRoomCode(rawCode);
    const member = this.db
      .prepare('SELECT user_id FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(code, userId);
    if (!member) return [];

    const now = Date.now();
    this.expireStaleUnlockRequests(now);
    const recentCutoff = now - 3 * 60_000;
    const rows = this.db
      .prepare(
        `SELECT r.*,
                ru.nickname AS requester_nickname, ru.avatar_color AS requester_avatar_color,
                tu.nickname AS target_nickname
         FROM unlock_requests r
         JOIN users ru ON ru.id = r.requester_id
         JOIN users tu ON tu.id = r.target_user_id
         WHERE r.room_code = ?
           AND (
             (r.status = 'pending' AND (r.requester_id = ? OR r.target_user_id = ?))
             OR (r.requester_id = ? AND r.status IN ('approved', 'rejected') AND r.resolved_at >= ?)
           )
         ORDER BY r.created_at DESC
         LIMIT 20`,
      )
      .all(code, userId, userId, userId, recentCutoff);
    return rows.map((row) => mapUnlockRequestRow(row));
  }
}
