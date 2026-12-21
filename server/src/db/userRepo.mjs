import {
  ApiError,
  DEFAULT_AVATAR_COLORS,
  generateId,
  generateToken,
  getCurrentWeekKey,
  getLocalDateKey,
  normalizeColor,
  sanitizeText,
} from '../protocol.mjs';
import { runInTransaction } from './schema.mjs';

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

/** 用户档案仓储 */
export class UserRepo {
  constructor(db) {
    this.db = db;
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
}
