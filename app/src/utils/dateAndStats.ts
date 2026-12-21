import type { ActiveFocusState, DailySummary, FocusMode, FocusSession } from '../types/models';
import { getLocalDateKey } from '../db/defaults';

export { getLocalDateKey };

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + deltaDays);
  return getLocalDateKey(d);
}

export function getDaysDiffFromToday(targetDateKey: string, todayKey: string = getLocalDateKey()): number {
  const t = parseDateKey(targetDateKey).getTime();
  const base = parseDateKey(todayKey).getTime();
  return Math.round((t - base) / (24 * 60 * 60 * 1000));
}

export function getRecentDateKeys(days: number, endDateKey: string = getLocalDateKey()): string[] {
  const list: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    list.push(shiftDateKey(endDateKey, -i));
  }
  return list;
}

export function getHeatmapDateKeys(weeks: number = 12, todayKey: string = getLocalDateKey()): string[] {
  const today = parseDateKey(todayKey);
  const weekday = (today.getDay() + 6) % 7; // 周一=0 ... 周日=6
  const totalDays = weeks * 7 - (6 - weekday);
  return getRecentDateKeys(totalDays, todayKey);
}

export function formatDateLabel(dateKey: string): string {
  const d = parseDateKey(dateKey);
  const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekNames[d.getDay()]}`;
}

export function formatShortDate(dateKey: string): string {
  const d = parseDateKey(dateKey);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatClockTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatTimerSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationZh(totalSec: number): string {
  const mins = Math.floor(Math.max(0, totalSec) / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} 小时` : `${h}h ${m}m`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 基于绝对时间戳计算专注计时状态，锁屏/切后台回来分秒不差 */
export function computeFocusTiming(
  state: Pick<ActiveFocusState, 'accumulatedMs' | 'segmentStartedAt' | 'isRunning' | 'targetDurationSec'>,
  nowMs: number = Date.now(),
): {
  elapsedMs: number;
  elapsedSec: number;
  remainingSec: number;
  progress: number;
  isTimeUp: boolean;
} {
  const extraMs =
    state.isRunning && state.segmentStartedAt !== null
      ? Math.max(0, nowMs - state.segmentStartedAt)
      : 0;
  const elapsedMs = Math.max(0, state.accumulatedMs + extraMs);
  const rawElapsedSec = Math.floor(elapsedMs / 1000);

  if (state.targetDurationSec <= 0) {
    return {
      elapsedMs,
      elapsedSec: rawElapsedSec,
      remainingSec: 0,
      progress: Math.min(1, (rawElapsedSec % 3600) / 3600),
      isTimeUp: false,
    };
  }

  const targetMs = state.targetDurationSec * 1000;
  const clampedElapsedMs = Math.min(elapsedMs, targetMs);
  const elapsedSec = Math.floor(clampedElapsedMs / 1000);
  const remainingSec = Math.max(0, Math.ceil((targetMs - clampedElapsedMs) / 1000));
  return {
    elapsedMs: clampedElapsedMs,
    elapsedSec,
    remainingSec,
    progress: Math.min(1, clampedElapsedMs / targetMs),
    isTimeUp: elapsedMs >= targetMs,
  };
}

export interface FocusScoreBreakdown {
  total: number;
  goalPart: number; // 0~45
  purityPart: number; // 0~35
  taskPart: number; // 0~20
}

/** 每日自律分透明计算（0~100 分，V2 靠谱值基础） */
export function calculateFocusScore(args: {
  effectiveSec: number;
  distractionTotalSec: number;
  distractionCount: number;
  dailyGoalMin: number;
  completedTasks: number;
  totalTasks: number;
}): FocusScoreBreakdown {
  const goalSec = Math.max(1, args.dailyGoalMin) * 60;
  const goalRatio = Math.min(1, Math.max(0, args.effectiveSec) / goalSec);
  const goalPart = Math.round(goalRatio * 45);

  let purityPart = 0;
  if (args.effectiveSec > 0) {
    const denominator = args.effectiveSec + Math.max(0, args.distractionTotalSec);
    const timePurity = denominator > 0 ? args.effectiveSec / denominator : 1;
    const countPenalty = Math.min(0.45, Math.max(0, args.distractionCount) * 0.08);
    purityPart = Math.round(Math.max(0, timePurity - countPenalty) * 35);
  }

  let taskPart = 0;
  if (args.totalTasks > 0) {
    const taskRatio = Math.min(1, Math.max(0, args.completedTasks) / args.totalTasks);
    taskPart = Math.round(taskRatio * 20);
  } else if (args.effectiveSec >= goalSec) {
    // 若用户未建待办但直接完成当日最低专注目标，给予全额任务分避免误伤
    taskPart = 20;
  } else if (args.effectiveSec > 0) {
    taskPart = Math.round(goalRatio * 12);
  }

  return {
    total: Math.min(100, goalPart + purityPart + taskPart),
    goalPart,
    purityPart,
    taskPart,
  };
}

export interface StreakInfo {
  currentStreak: number;
  longestStreak: number;
  todayDone: boolean;
  yesterdayMissed: boolean;
  canProtectYesterday: boolean;
  yesterdayKey: string;
}

/** 连续自律火苗与保护卡衔接计算 */
export function calculateStreaks(
  summaries: DailySummary[],
  todayKey: string = getLocalDateKey(),
): StreakInfo {
  const qualified = new Set<string>();
  for (const s of summaries) {
    if (s.goalMet || s.protectedByCard) {
      qualified.add(s.dateKey);
    }
  }

  const todayDone = qualified.has(todayKey);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const yesterdayDone = qualified.has(yesterdayKey);

  // 当前火苗：若今天已达标则从今天往回数；否则只要昨天达标，今天仍算维持火苗中
  let currentStreak = 0;
  let cursor = todayDone ? todayKey : yesterdayKey;
  if (qualified.has(cursor)) {
    while (qualified.has(cursor)) {
      currentStreak += 1;
      cursor = shiftDateKey(cursor, -1);
    }
  }

  // 最长历史连胜
  const sortedDates = Array.from(qualified).sort();
  let longestStreak = 0;
  let run = 0;
  let prev = '';
  for (const key of sortedDates) {
    if (prev && shiftDateKey(prev, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = key;
  }

  const hasEarlierStreak = sortedDates.some((d) => d < yesterdayKey);
  const yesterdayMissed = !yesterdayDone && hasEarlierStreak;

  return {
    currentStreak,
    longestStreak,
    todayDone,
    yesterdayMissed,
    canProtectYesterday: yesterdayMissed,
    yesterdayKey,
  };
}

/** 计算本轮专注结束后的推荐休息时长（与番茄钟档位显示同源） */
export function computeRecommendedBreakMin(args: {
  mode: FocusMode;
  targetDurationSec: number;
  completedPomodoroRound: number;
  shortBreakMin: number;
  longBreakMin: number;
}): number {
  const shortMin = Math.max(1, args.shortBreakMin);
  if (
    args.mode === 'pomodoro' &&
    args.completedPomodoroRound > 0 &&
    args.completedPomodoroRound % 4 === 0
  ) {
    return Math.max(10, args.longBreakMin);
  }
  if (args.targetDurationSec >= 45 * 60) {
    return Math.max(10, shortMin);
  }
  return shortMin;
}

/** CSV 字段转义（含防 Excel/WPS 公式注入处理） */
export function escapeCsvCell(value: string | number | undefined | null): string {
  let str = value === undefined || value === null ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** 构建带 UTF-8 BOM 的学习记录 CSV */
export function buildSessionsCsv(
  sessions: FocusSession[],
  subjectNameMap: Map<string, string>,
): string {
  const header = [
    '日期',
    '开始时间',
    '结束时间',
    '模式',
    '科目',
    '任务名称',
    '状态',
    '有效时长(分钟)',
    '分心次数',
    '分心时长(秒)',
    '严格模式',
    '放弃原因',
    '学习心得',
  ];

  const modeLabel: Record<string, string> = {
    pomodoro: '番茄钟',
    stopwatch: '心流正计时',
    countdown: '自定义倒计时',
    micro5: '5分钟微起步',
    manual: '线下补录',
  };

  const rows = sessions
    .slice()
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) =>
      [
        s.dateKey,
        formatClockTime(s.startedAt),
        formatClockTime(s.endedAt),
        modeLabel[s.mode] ?? s.mode,
        subjectNameMap.get(s.subjectId) ?? '其他',
        s.taskTitleSnapshot,
        s.status === 'completed' ? '已完成' : '已放弃',
        (s.effectiveDurationSec / 60).toFixed(1),
        s.distractionCount,
        s.distractionTotalSec,
        s.strictMode ? '是' : '否',
        s.abandonReason ?? '',
        s.reflection ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );

  return '\uFEFF' + [header.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function getModeLabel(mode: string): string {
  switch (mode) {
    case 'pomodoro':
      return '番茄钟';
    case 'stopwatch':
      return '心流正计时';
    case 'countdown':
      return '自定义倒计时';
    case 'micro5':
      return '5分钟微起步';
    case 'manual':
      return '线下补录';
    default:
      return mode;
  }
}
