import { DEFAULT_WEEKLY_GOAL_MIN } from '../protocol.mjs';

const txDepthMap = new WeakMap();

/** 初始化数据库 PRAGMA、建表、索引与平滑列迁移 */
export function initSchema(db) {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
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
      focus_mode TEXT NOT NULL DEFAULT 'pomodoro',
      focus_duration_min INTEGER NOT NULL DEFAULT 25,
      focus_strict_mode INTEGER NOT NULL DEFAULT 1,
      focus_force_lock INTEGER NOT NULL DEFAULT 0,
      focus_leave_grace_sec INTEGER NOT NULL DEFAULT 20,
      focus_task_title TEXT NOT NULL DEFAULT '',
      active_round_id TEXT,
      active_round_started_at INTEGER,
      active_round_ends_at INTEGER,
      active_round_started_by TEXT,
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
      force_lock_enabled INTEGER NOT NULL DEFAULT 0,
      leave_grace_sec INTEGER NOT NULL DEFAULT 20,
      allowed_apps_json TEXT NOT NULL DEFAULT '[]',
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

    CREATE TABLE IF NOT EXISTS unlock_requests (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      target_user_id TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'abandon',
      session_id TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      resolved_at INTEGER,
      FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE,
      FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_unlock_requests_room_status
      ON unlock_requests(room_code, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_unlock_requests_status_exp
      ON unlock_requests(status, expires_at);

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

  // 兼容已有数据库文件的平滑列迁移
  const cols = new Set(db.prepare('PRAGMA table_info(member_presence)').all().map((c) => c.name));
  if (!cols.has('leave_grace_sec')) {
    db.exec('ALTER TABLE member_presence ADD COLUMN leave_grace_sec INTEGER NOT NULL DEFAULT 20;');
  }
  if (!cols.has('allowed_apps_json')) {
    db.exec("ALTER TABLE member_presence ADD COLUMN allowed_apps_json TEXT NOT NULL DEFAULT '[]';");
  }
  if (!cols.has('force_lock_enabled')) {
    db.exec('ALTER TABLE member_presence ADD COLUMN force_lock_enabled INTEGER NOT NULL DEFAULT 0;');
  }

  const roomCols = new Set(db.prepare('PRAGMA table_info(rooms)').all().map((c) => c.name));
  const roomMigrations = [
    ['focus_mode', "ALTER TABLE rooms ADD COLUMN focus_mode TEXT NOT NULL DEFAULT 'pomodoro';"],
    ['focus_duration_min', 'ALTER TABLE rooms ADD COLUMN focus_duration_min INTEGER NOT NULL DEFAULT 25;'],
    ['focus_strict_mode', 'ALTER TABLE rooms ADD COLUMN focus_strict_mode INTEGER NOT NULL DEFAULT 1;'],
    ['focus_force_lock', 'ALTER TABLE rooms ADD COLUMN focus_force_lock INTEGER NOT NULL DEFAULT 0;'],
    ['focus_leave_grace_sec', 'ALTER TABLE rooms ADD COLUMN focus_leave_grace_sec INTEGER NOT NULL DEFAULT 20;'],
    ['focus_task_title', "ALTER TABLE rooms ADD COLUMN focus_task_title TEXT NOT NULL DEFAULT '';"],
    ['active_round_id', 'ALTER TABLE rooms ADD COLUMN active_round_id TEXT;'],
    ['active_round_started_at', 'ALTER TABLE rooms ADD COLUMN active_round_started_at INTEGER;'],
    ['active_round_ends_at', 'ALTER TABLE rooms ADD COLUMN active_round_ends_at INTEGER;'],
    ['active_round_started_by', 'ALTER TABLE rooms ADD COLUMN active_round_started_by TEXT;'],
  ];
  for (const [col, sql] of roomMigrations) {
    if (!roomCols.has(col)) db.exec(sql);
  }
}

/** 在 BEGIN IMMEDIATE 写事务内执行多步操作，支持安全嵌套计数 */
export function runInTransaction(db, fn) {
  const depth = txDepthMap.get(db) || 0;
  if (depth > 0) {
    txDepthMap.set(db, depth + 1);
    try {
      return fn();
    } finally {
      txDepthMap.set(db, depth);
    }
  }
  db.exec('BEGIN IMMEDIATE;');
  txDepthMap.set(db, 1);
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // 忽略回滚二次异常
    }
    throw err;
  } finally {
    txDepthMap.set(db, 0);
  }
}
