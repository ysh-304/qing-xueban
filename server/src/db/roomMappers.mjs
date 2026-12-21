import { DEFAULT_ROOM_FOCUS_CONFIG, normalizeRoomFocusConfig } from '../protocol.mjs';

export function mapRoomFocusConfig(roomRow) {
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

export function mapActiveRound(roomRow, now = Date.now()) {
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
