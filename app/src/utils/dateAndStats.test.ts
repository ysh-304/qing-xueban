import { describe, expect, it } from 'vitest';
import {
  buildSessionsCsv,
  calculateFocusScore,
  calculateStreaks,
  computeFocusTiming,
  computeRecommendedBreakMin,
  escapeCsvCell,
  getModeLabel,
} from './dateAndStats';
import type { DailySummary, ExamCountdown, FocusSession, StudyTask, Subject } from '../types/models';
import { buildWidgetSnapshot } from './widgetBridge';
import { buildApkCandidateUrls, compareVersions } from './updater';
import {
  filterInstalledApps,
  generateRandomPin,
  normalizeLockMotto,
  validateCustomPin,
  verifyLockPin,
  type InstalledAppInfo,
} from './focusGuard';
import { createDefaultSettings, DEFAULT_LOCK_MOTTO } from '../db/defaults';
import { buildFocusSessionRecord } from './focusSessionBuilder';
import { buildImportedTasks, buildTaskRecord } from './appDataBuilders';
import {
  buildDailyHabitTasksForDate,
  buildRolloverUpdates,
  findYesterdayPendingTasks,
} from './taskRollover';

describe('computeFocusTiming 时间戳防漂移计算', () => {
  it('模拟锁屏跨后台 2 分钟，精确还原经过秒数与剩余秒数', () => {
    const start = 1_700_000_000_000;
    const res = computeFocusTiming(
      {
        accumulatedMs: 0,
        segmentStartedAt: start,
        isRunning: true,
        targetDurationSec: 1500, // 25 分钟
      },
      start + 120_000,
    );
    expect(res.elapsedSec).toBe(120);
    expect(res.remainingSec).toBe(1380);
    expect(res.isTimeUp).toBe(false);
  });

  it('支持多次暂停后恢复，累计耗时准确无漂移', () => {
    const resumeAt = 1_700_000_500_000;
    const res = computeFocusTiming(
      {
        accumulatedMs: 300_000, // 前段已运行 5 分钟
        segmentStartedAt: resumeAt,
        isRunning: true,
        targetDurationSec: 600, // 目标 10 分钟
      },
      resumeAt + 301_000, // 恢复后又过 301 秒，已到点
    );
    expect(res.elapsedSec).toBe(600);
    expect(res.remainingSec).toBe(0);
    expect(res.isTimeUp).toBe(true);
    expect(res.progress).toBe(1);
  });

  it('正计时模式下 isTimeUp 始终为 false', () => {
    const start = 1_700_000_000_000;
    const res = computeFocusTiming(
      {
        accumulatedMs: 60_000,
        segmentStartedAt: start,
        isRunning: true,
        targetDurationSec: 0,
      },
      start + 3_600_000,
    );
    expect(res.elapsedSec).toBe(3660);
    expect(res.isTimeUp).toBe(false);
  });
});

describe('calculateFocusScore 每日自律分计算', () => {
  it('达标 + 无分心 + 任务全完成为满分 100', () => {
    const score = calculateFocusScore({
      effectiveSec: 1800,
      distractionTotalSec: 0,
      distractionCount: 0,
      dailyGoalMin: 30,
      completedTasks: 3,
      totalTasks: 3,
    });
    expect(score).toEqual({ total: 100, goalPart: 45, purityPart: 35, taskPart: 20 });
  });

  it('存在分心时纯净分合理扣减且总分不超过 100', () => {
    const score = calculateFocusScore({
      effectiveSec: 1800,
      distractionTotalSec: 600,
      distractionCount: 2,
      dailyGoalMin: 30,
      completedTasks: 1,
      totalTasks: 2,
    });
    expect(score.goalPart).toBe(45);
    expect(score.purityPart).toBeLessThan(35);
    expect(score.purityPart).toBeGreaterThan(0);
    expect(score.taskPart).toBe(10);
    expect(score.total).toBe(score.goalPart + score.purityPart + score.taskPart);
  });

  it('无任何有效专注时为 0 分', () => {
    const score = calculateFocusScore({
      effectiveSec: 0,
      distractionTotalSec: 0,
      distractionCount: 0,
      dailyGoalMin: 30,
      completedTasks: 0,
      totalTasks: 2,
    });
    expect(score.total).toBe(0);
  });
});

describe('calculateStreaks 连续火苗与保护卡衔接', () => {
  const mk = (dateKey: string, goalMet: boolean, protectedByCard = false): DailySummary => ({
    dateKey,
    totalEffectiveSec: goalMet ? 1800 : 0,
    completedSessions: goalMet ? 1 : 0,
    completedTasks: 0,
    distractionCount: 0,
    focusScore: goalMet ? 80 : 0,
    goalMet,
    protectedByCard,
    updatedAt: 0,
  });

  it('保护卡能无缝桥接连胜天数', () => {
    const info = calculateStreaks(
      [mk('2026-12-16', true), mk('2026-12-17', false, true), mk('2026-12-18', true), mk('2026-12-19', true)],
      '2026-12-19',
    );
    expect(info.currentStreak).toBe(4);
    expect(info.longestStreak).toBe(4);
    expect(info.todayDone).toBe(true);
    expect(info.canProtectYesterday).toBe(false);
  });

  it('昨日断签且更早有记录时提示可使用保护卡', () => {
    const info = calculateStreaks([mk('2026-12-17', true)], '2026-12-19');
    expect(info.currentStreak).toBe(0);
    expect(info.longestStreak).toBe(1);
    expect(info.yesterdayMissed).toBe(true);
    expect(info.canProtectYesterday).toBe(true);
  });
});

describe('CSV 导出与 UTF-8 BOM', () => {
  it('正确转义双引号、逗号与换行，并防止公式注入', () => {
    expect(escapeCsvCell('高数, "极限"')).toBe('"高数, ""极限"""');
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('\tprefixed')).toBe("'\tprefixed");
  });

  it('生成的 CSV 以 UTF-8 BOM 开头且包含中文表头与记录', () => {
    const sample: FocusSession = {
      id: 's1',
      taskTitleSnapshot: '六级阅读,真题',
      subjectId: 'english',
      dateKey: '2026-12-19',
      mode: 'pomodoro',
      targetDurationSec: 1500,
      effectiveDurationSec: 1500,
      startedAt: new Date(2026, 11, 19, 9, 0).getTime(),
      endedAt: new Date(2026, 11, 19, 9, 25).getTime(),
      pausedTotalSec: 0,
      strictMode: true,
      distractionCount: 0,
      distractionTotalSec: 0,
      status: 'completed',
      reflection: '手感很好',
      createdAt: 0,
      updatedAt: 0,
    };
    const csv = buildSessionsCsv([sample], new Map([['english', '英语/四六级']]));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('日期,开始时间,结束时间');
    expect(csv).toContain('"六级阅读,真题"');
    expect(csv).toContain('英语/四六级');
    expect(csv).toContain('25.0');
  });
});

describe('buildWidgetSnapshot 桌面小组件快照生成', () => {
  it('按未完成优先排序、正确统计今日完成数与倒计时天数', () => {
    const subjects: Subject[] = [
      { id: 'math', name: '高数', color: '#2563EB', icon: 'Calculator', sortOrder: 1, createdAt: 0, updatedAt: 0 },
    ];
    const tasks: StudyTask[] = [
      { id: 't1', title: '已做完', subjectId: 'math', dateKey: '2026-12-19', estimatedMinutes: 25, priority: 'medium', completed: true, sortOrder: 1, createdAt: 0, updatedAt: 0 },
      { id: 't2', title: '未做完', subjectId: 'math', dateKey: '2026-12-19', estimatedMinutes: 45, priority: 'high', completed: false, sortOrder: 2, createdAt: 0, updatedAt: 0 },
      { id: 't3', title: '明天任务', subjectId: 'math', dateKey: '2026-12-20', estimatedMinutes: 30, priority: 'low', completed: false, sortOrder: 3, createdAt: 0, updatedAt: 0 },
    ];
    const countdowns: ExamCountdown[] = [
      { id: 'c1', title: '期末考试周', targetDate: '2026-12-29', color: '#2563EB', pinned: true, createdAt: 0, updatedAt: 0 },
    ];
    const sessions: FocusSession[] = [
      {
        id: 's1', taskTitleSnapshot: '刷题', subjectId: 'math', dateKey: '2026-12-19',
        mode: 'pomodoro', targetDurationSec: 1500, effectiveDurationSec: 1800,
        startedAt: 0, endedAt: 0, pausedTotalSec: 0, strictMode: false,
        distractionCount: 0, distractionTotalSec: 0, status: 'completed', createdAt: 0, updatedAt: 0,
      },
    ];
    const snap = buildWidgetSnapshot({
      todayKey: '2026-12-19',
      isDark: true,
      tasks,
      sessions,
      subjects,
      countdowns,
      dailyGoalMin: 30,
      streakDays: 5,
    });
    expect(snap.isDark).toBe(true);
    expect(snap.totalTodayTasks).toBe(2);
    expect(snap.completedTodayTasks).toBe(1);
    expect(snap.tasks[0].id).toBe('t2');
    expect(snap.todayEffectiveMin).toBe(30);
    expect(snap.countdownTitle).toBe('期末考试周');
    expect(snap.countdownDays).toBe(10);
    expect(snap.countdownTargetDate).toBe('2026-12-29');
  });
});

describe('应用内自动更新工具函数', () => {
  it('正确比较语义版本号', () => {
    expect(compareVersions('1.2.0', '1.1.0')).toBe(1);
    expect(compareVersions('2.0.0', '1.9.0')).toBe(1);
    expect(compareVersions('v1.2.0', '1.2.0')).toBe(0);
    expect(compareVersions('1.1.0', '1.2.0')).toBe(-1);
  });

  it('构建包含加速镜像与官方直链的多线路候选地址', () => {
    const raw = 'https://github.com/ysh-304/qing-xueban/releases/download/v1.9.0/QingXueBan-v1.9.0.apk';
    const list = buildApkCandidateUrls(raw);
    expect(list.length).toBe(5);
    expect(list[list.length - 1]).toBe(raw);
    expect(list.some((u) => u.includes('edgeone.gh-proxy.org'))).toBe(true);
    expect(list.some((u) => u.includes('gh-proxy.org'))).toBe(true);
    expect(list.some((u) => u.includes('gh-proxy.com'))).toBe(true);
    expect(list.some((u) => u.includes('hk.gh-proxy.org'))).toBe(true);
    expect(list.some((u) => u.includes('ghfast.top'))).toBe(false);
    expect(list.some((u) => u.includes('ghproxy.net'))).toBe(false);
  });
});

describe('强制专注纯数字密码锁校验', () => {
  it('校验 4~6 位纯数字密码格式', () => {
    expect(validateCustomPin('1234').ok).toBe(true);
    expect(validateCustomPin('654321').ok).toBe(true);
    expect(validateCustomPin('123').ok).toBe(false);
    expect(validateCustomPin('12ab').ok).toBe(false);
    expect(validateCustomPin('1234567').ok).toBe(false);
  });

  it('生成 6 位纯数字随机口令并精确比对，且拒收空预期密码', () => {
    const pin = generateRandomPin(6);
    expect(pin).toMatch(/^\d{6}$/);
    expect(verifyLockPin(pin, pin)).toBe(true);
    expect(verifyLockPin('000000', pin === '000000' ? '111111' : pin)).toBe(false);
    expect(verifyLockPin('', '')).toBe(false);
    expect(verifyLockPin('1234', '')).toBe(false);
    expect(verifyLockPin('   ', '   ')).toBe(false);
  });
});

describe('锁屏激励语、允许应用筛选与默认设置兼容', () => {
  it('规范化锁屏激励语（空值回退默认、超长截断、多空白折叠）', () => {
    expect(normalizeLockMotto('   ', DEFAULT_LOCK_MOTTO)).toBe(DEFAULT_LOCK_MOTTO);
    expect(normalizeLockMotto('  稳住   心态  ', DEFAULT_LOCK_MOTTO)).toBe('稳住 心态');
    expect(normalizeLockMotto('学'.repeat(80), DEFAULT_LOCK_MOTTO, 60).length).toBe(60);
  });

  it('按分类与关键词筛选已安装应用', () => {
    const mockApps: InstalledAppInfo[] = [
      { packageName: 'com.jiongji.andriod.card', appName: '百词斩', isSystemApp: false },
      { packageName: 'com.android.calculator2', appName: '计算器', isSystemApp: true },
      { packageName: 'com.youdao.dict', appName: '网易有道词典', isSystemApp: false },
    ];
    expect(filterInstalledApps(mockApps, '', 'user').map((a) => a.appName)).toEqual([
      '百词斩',
      '网易有道词典',
    ]);
    expect(filterInstalledApps(mockApps, '', 'system').map((a) => a.appName)).toEqual(['计算器']);
    expect(filterInstalledApps(mockApps, 'youdao', 'all').map((a) => a.appName)).toEqual([
      '网易有道词典',
    ]);
    expect(filterInstalledApps(mockApps, '词典', 'user').map((a) => a.appName)).toEqual([
      '网易有道词典',
    ]);
  });

  it('默认设置不包含白噪音字段且包含默认激励语与空允许应用列表', () => {
    const defaults = createDefaultSettings() as unknown as Record<string, unknown>;
    expect('defaultWhiteNoise' in defaults).toBe(false);
    expect('whiteNoiseVolume' in defaults).toBe(false);
    expect(defaults.focusLockMotto).toBe(DEFAULT_LOCK_MOTTO);
    expect(defaults.focusAllowedApps).toEqual([]);
  });

  it('buildFocusSessionRecord 正确构造完成与放弃记录字段', () => {
    const start = new Date(2026, 11, 19, 10, 0).getTime();
    const rec = buildFocusSessionRecord(
      {
        mode: 'pomodoro',
        taskId: 't1',
        taskTitle: '高数习题',
        subjectId: 'math',
        targetDurationSec: 1500,
        effectiveDurationSec: 1500,
        startedAt: start,
        endedAt: start + 1500_000,
        pausedTotalSec: 0,
        strictMode: true,
        distractionCount: 1,
        distractionTotalSec: 12,
        status: 'completed',
        reflection: '  思路顺畅  ',
      },
      start + 1500_000,
    );
    expect(rec.id.startsWith('ses_')).toBe(true);
    expect(rec.uuid?.startsWith('uuid_')).toBe(true);
    expect(rec.dateKey).toBe('2026-12-19');
    expect(rec.taskTitleSnapshot).toBe('高数习题');
    expect(rec.reflection).toBe('思路顺畅');
    expect(rec.syncStatus).toBe('local');
    expect(rec.peerReviewStatus).toBe('none');
  });

  it('buildTaskRecord 正确保留默认值并规范化空白与最小时长', () => {
    const task = buildTaskRecord(
      { title: '  刷完高数卷  ', subjectId: '', dateKey: '2026-12-19', estimatedMinutes: 2, microStep: '  打开题册  ' },
      undefined,
      1000,
    );
    expect(task.id.startsWith('task_')).toBe(true);
    expect(task.title).toBe('刷完高数卷');
    expect(task.subjectId).toBe('other');
    expect(task.estimatedMinutes).toBe(5);
    expect(task.microStep).toBe('打开题册');
    expect(task.completed).toBe(false);
  });

  it('buildImportedTasks 自动过滤重复标题并回退无效科目至 other', () => {
    const imported = buildImportedTasks(
      {
        id: 'tpl_1',
        name: '模板',
        category: '测试',
        isBuiltin: false,
        createdAt: 1,
        updatedAt: 1,
        syncStatus: 'local',
        items: [
          { title: '背单词', subjectId: 'eng', estimatedMinutes: 20 },
          { title: '  整理错题  ', subjectId: 'unknown', estimatedMinutes: 30 },
          { title: '   ', subjectId: 'eng', estimatedMinutes: 10 },
        ],
      },
      '2026-12-19',
      new Set(['背单词']),
      new Set(['eng']),
      2000,
    );
    expect(imported).toHaveLength(1);
    expect(imported[0].title).toBe('整理错题');
    expect(imported[0].subjectId).toBe('other');
    expect(imported[0].sourceTemplateId).toBe('tpl_1');
  });
});

describe('v1.8.0 单人自律增强纯函数', () => {
  it('computeRecommendedBreakMin 正确匹配短档位、长档位与第 4 轮长休息', () => {
    expect(
      computeRecommendedBreakMin({
        mode: 'pomodoro',
        targetDurationSec: 25 * 60,
        completedPomodoroRound: 1,
        shortBreakMin: 5,
        longBreakMin: 15,
      }),
    ).toBe(5);
    expect(
      computeRecommendedBreakMin({
        mode: 'pomodoro',
        targetDurationSec: 45 * 60,
        completedPomodoroRound: 1,
        shortBreakMin: 5,
        longBreakMin: 15,
      }),
    ).toBe(10);
    expect(
      computeRecommendedBreakMin({
        mode: 'pomodoro',
        targetDurationSec: 25 * 60,
        completedPomodoroRound: 4,
        shortBreakMin: 5,
        longBreakMin: 15,
      }),
    ).toBe(15);
  });

  it('findYesterdayPendingTasks 与 buildRolloverUpdates 正确筛选并顺延昨日未完成', () => {
    const tasks: StudyTask[] = [
      { id: 't1', title: '高数错题', subjectId: 'math', dateKey: '2026-12-19', estimatedMinutes: 30, priority: 'high', completed: false, sortOrder: 1, createdAt: 0, updatedAt: 0 },
      { id: 't2', title: '已完成任务', subjectId: 'math', dateKey: '2026-12-19', estimatedMinutes: 20, priority: 'low', completed: true, sortOrder: 2, createdAt: 0, updatedAt: 0 },
      { id: 't3', title: '背单词', subjectId: 'eng', dateKey: '2026-12-19', estimatedMinutes: 25, priority: 'medium', completed: false, sortOrder: 3, createdAt: 0, updatedAt: 0 },
      { id: 't4', title: '背单词', subjectId: 'eng', dateKey: '2026-12-20', estimatedMinutes: 25, priority: 'medium', completed: false, sortOrder: 4, createdAt: 0, updatedAt: 0 },
    ];
    const pending = findYesterdayPendingTasks(tasks, '2026-12-19', '2026-12-20');
    expect(pending.map((t) => t.id)).toEqual(['t1']);
    const updates = buildRolloverUpdates(pending, '2026-12-20', 9999);
    expect(updates[0].dateKey).toBe('2026-12-20');
    expect(updates[0].completed).toBe(false);
    expect(updates[0].updatedAt).toBe(9999);
  });

  it('buildDailyHabitTasksForDate 按最新记录判断，习惯关闭后不会死灰复燃', () => {
    const tasks: StudyTask[] = [
      { id: 'h1', title: '晨读英语', subjectId: 'eng', dateKey: '2026-12-18', estimatedMinutes: 20, priority: 'medium', completed: true, repeatDaily: true, sortOrder: 1, createdAt: 1, updatedAt: 10 },
      { id: 'h2', title: '晨读英语', subjectId: 'eng', dateKey: '2026-12-19', estimatedMinutes: 30, priority: 'high', completed: false, repeatDaily: true, sortOrder: 2, createdAt: 2, updatedAt: 20 },
      { id: 'h3', title: '刷算法题', subjectId: 'cs', dateKey: '2026-12-19', estimatedMinutes: 45, priority: 'medium', completed: true, repeatDaily: true, sortOrder: 3, createdAt: 3, updatedAt: 30 },
      { id: 'h4', title: '刷算法题', subjectId: 'cs', dateKey: '2026-12-20', estimatedMinutes: 45, priority: 'medium', completed: false, repeatDaily: true, sortOrder: 4, createdAt: 4, updatedAt: 40 },
      { id: 'h5', title: '旧习惯', subjectId: 'other', dateKey: '2026-12-17', estimatedMinutes: 15, priority: 'low', completed: true, repeatDaily: true, sortOrder: 5, createdAt: 5, updatedAt: 50 },
      { id: 'h6', title: '旧习惯', subjectId: 'other', dateKey: '2026-12-19', estimatedMinutes: 15, priority: 'low', completed: true, repeatDaily: false, sortOrder: 6, createdAt: 6, updatedAt: 60 },
    ];
    const generated = buildDailyHabitTasksForDate(tasks, '2026-12-20', 5000);
    expect(generated).toHaveLength(1);
    expect(generated[0].title).toBe('晨读英语');
    expect(generated[0].estimatedMinutes).toBe(30);
    expect(generated[0].priority).toBe('high');
    expect(generated[0].repeatDaily).toBe(true);
    expect(generated[0].dateKey).toBe('2026-12-20');
  });

  it('线下补录模式标签与 CSV 导出正确输出中文', () => {
    expect(getModeLabel('manual')).toBe('线下补录');
    const manualSession: FocusSession = {
      id: 'm1',
      taskTitleSnapshot: '图书馆自习',
      subjectId: 'other',
      dateKey: '2026-12-20',
      mode: 'manual',
      targetDurationSec: 3600,
      effectiveDurationSec: 3600,
      startedAt: new Date(2026, 11, 20, 14, 0).getTime(),
      endedAt: new Date(2026, 11, 20, 15, 0).getTime(),
      pausedTotalSec: 0,
      strictMode: false,
      distractionCount: 0,
      distractionTotalSec: 0,
      status: 'completed',
      createdAt: 0,
      updatedAt: 0,
    };
    const csv = buildSessionsCsv([manualSession], new Map());
    expect(csv).toContain('线下补录');
    expect(csv).toContain('图书馆自习');
  });
});
