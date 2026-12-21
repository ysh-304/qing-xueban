import { getModeLabel } from '../../utils/dateAndStats';
import type { RoomFocusConfig, RoomFocusMode } from '../../types/multiplayer';

export const GROUP_MODE_TABS: Array<{ key: RoomFocusMode; label: string }> = [
  { key: 'pomodoro', label: '番茄钟' },
  { key: 'countdown', label: '倒计时' },
  { key: 'stopwatch', label: '心流' },
  { key: 'micro5', label: '5分起步' },
];

export const POMODORO_PRESETS = [25, 45, 50, 60];
export const COUNTDOWN_PRESETS = [15, 30, 45, 60, 90, 120];
export const GRACE_OPTIONS = [5, 10, 20, 30];

export function getGuardLevel(
  cfg: Pick<RoomFocusConfig, 'mode' | 'strictMode' | 'forceLock'>,
): 'normal' | 'strict' | 'lock' {
  if (cfg.mode !== 'stopwatch' && cfg.forceLock) return 'lock';
  if (cfg.strictMode) return 'strict';
  return 'normal';
}

export function getGuardLabel(
  cfg: Pick<RoomFocusConfig, 'mode' | 'strictMode' | 'forceLock' | 'leaveGraceSec'>,
): string {
  const level = getGuardLevel(cfg);
  if (level === 'lock') return `强制锁机 · 宽限 ${cfg.leaveGraceSec}s`;
  if (level === 'strict') return `严格专注 · 宽限 ${cfg.leaveGraceSec}s`;
  return '普通计时';
}

export function formatRuleSummary(cfg: RoomFocusConfig): string {
  const modeText = getModeLabel(cfg.mode);
  const durText = cfg.mode === 'stopwatch' ? '正计时' : `${cfg.durationMin} 分钟`;
  return `${modeText} · ${durText}`;
}
