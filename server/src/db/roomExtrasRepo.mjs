import {
  ApiError,
  INTERACTION_COOLDOWN_MS,
  MAX_ROOM_INTERACTIONS,
  MAX_ROOM_TEMPLATES,
  VALID_INTERACTION_KINDS,
  generateId,
  normalizeRoomCode,
  sanitizeText,
} from '../protocol.mjs';
import { runInTransaction } from './schema.mjs';

/** 兼容层：小队互动督学与共享模板仓储 */
export class RoomExtrasRepo {
  constructor(db) {
    this.db = db;
    this.interactionCooldowns = new Map();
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
}
