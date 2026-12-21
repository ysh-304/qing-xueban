import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../db/defaults';
import type { DailySummary, FocusSession, StudyTask } from '../types/models';
import {
  computeGroupRoundTiming,
  computeLocalStudyStats,
  getIsoWeekKey,
  getMultiplayerExitBlockReason,
  getWeekDateKeys,
  normalizeServerUrl,
  resolveEffectiveFocusRule,
  resolveInitialServerUrl,
  shouldEnforceCoopLock,
  toWebSocketUrl,
} from './multiplayerApi';
import { decodeTemplateShareCode, encodeTemplateShareCode } from './templateShareCode';
import { mergeImportedSettings, sanitizeSettingsForBackup, validateAndDecodeBackupPayload } from './exportImport';

describe('多人共学模式单人默认隔离与工具函数', () => {
  it('默认设置必须关闭多人模式，确保 100% 保持单人离线行为', () => {
    const settings = createDefaultSettings();
    expect(settings.multiplayerEnabled).toBe(false);
  });

  it('模板口令支持中文往返编解码、混杂文本提取与异常拒收', () => {
    const code = encodeTemplateShareCode(
      {
        name: '考研高数晚自习',
        category: '考研',
        description: '两小时黄金时段',
        items: [
          { title: '线代特征值习题', subjectId: 'math', estimatedMinutes: 50, microStep: '先抄第 1 题' },
          { title: '英语阅读一篇', subjectId: 'english', estimatedMinutes: 25 },
        ],
      },
      '小林',
    );
    expect(code.startsWith('QXB-TPL-1:')).toBe(true);

    const parsed = decodeTemplateShareCode(`这是我整理的自习节奏：${code} 欢迎直接导入！`);
    expect(parsed.name).toBe('考研高数晚自习');
    expect(parsed.authorLabel).toBe('小林');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].estimatedMinutes).toBe(50);

    expect(() => decodeTemplateShareCode('无效文本')).toThrow();
    expect(() => decodeTemplateShareCode('QXB-TPL-1:###损坏###')).toThrow();
    // 边界正则：非独立前缀（如 XXQXB-TPL-1:...）不应被误匹配
    expect(() => decodeTemplateShareCode(`XX${code}`)).toThrow();
    // 空标题条目应被过滤
    const mixedCode = encodeTemplateShareCode(
      {
        name: '过滤空标题测试',
        category: '测试',
        items: [
          { title: '   ', subjectId: 'other', estimatedMinutes: 15 },
          { title: '有效任务', subjectId: 'math', estimatedMinutes: 30 },
        ],
      },
      '测试员',
    );
    const filteredParsed = decodeTemplateShareCode(mixedCode);
    expect(filteredParsed.items).toHaveLength(1);
    expect(filteredParsed.items[0].title).toBe('有效任务');
  });

  it('服务器地址规范化与 WebSocket URL 转换正确', () => {
    expect(normalizeServerUrl('192.168.1.100:3780/')).toBe('http://192.168.1.100:3780');
    expect(normalizeServerUrl('https://qxb.example.com///')).toBe('https://qxb.example.com');
    expect(toWebSocketUrl('http://192.168.1.100:3780', 'abc 123')).toBe(
      'ws://192.168.1.100:3780/ws?token=abc%20123',
    );
    expect(toWebSocketUrl('https://qxb.example.com', 'tok')).toBe(
      'wss://qxb.example.com/ws?token=tok',
    );
    expect(() => normalizeServerUrl('ftp://bad.host')).toThrow();
  });

  it('ISO 周键与今日/本周学习统计聚合准确', () => {
    // 2026-12-21 为周一
    expect(getWeekDateKeys('2026-12-21')).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
    expect(getIsoWeekKey('2026-12-21')).toBe(getIsoWeekKey('2026-12-27'));

    const sessions: FocusSession[] = [
      {
        id: 's1',
        taskTitleSnapshot: '高数',
        subjectId: 'math',
        dateKey: '2026-12-21',
        mode: 'pomodoro',
        targetDurationSec: 1500,
        effectiveDurationSec: 1500,
        startedAt: 1,
        endedAt: 2,
        pausedTotalSec: 0,
        strictMode: false,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 's2',
        taskTitleSnapshot: '英语',
        subjectId: 'english',
        dateKey: '2026-12-22',
        mode: 'countdown',
        targetDurationSec: 1800,
        effectiveDurationSec: 1800,
        startedAt: 3,
        endedAt: 4,
        pausedTotalSec: 0,
        strictMode: true,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: 3,
        updatedAt: 3,
      },
      {
        id: 's3',
        taskTitleSnapshot: '上周记录',
        subjectId: 'math',
        dateKey: '2026-12-19',
        mode: 'pomodoro',
        targetDurationSec: 3600,
        effectiveDurationSec: 3600,
        startedAt: 5,
        endedAt: 6,
        pausedTotalSec: 0,
        strictMode: false,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: 5,
        updatedAt: 5,
      },
    ];
    const tasks: StudyTask[] = [
      {
        id: 't1',
        title: '背单词',
        subjectId: 'english',
        dateKey: '2026-12-21',
        estimatedMinutes: 25,
        priority: 'medium',
        completed: true,
        sortOrder: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const summaries: DailySummary[] = [
      {
        dateKey: '2026-12-21',
        totalEffectiveSec: 1500,
        completedSessions: 1,
        completedTasks: 1,
        distractionCount: 0,
        focusScore: 91,
        goalMet: true,
        protectedByCard: false,
        updatedAt: 1,
      },
    ];

    const stats = computeLocalStudyStats({
      todayKey: '2026-12-21',
      sessions,
      tasks,
      dailySummaries: summaries,
      streakDays: 4,
    });
    expect(stats.todayMinutes).toBe(25);
    expect(stats.weekMinutes).toBe(55);
    expect(stats.todayScore).toBe(91);
    expect(stats.todayTasksDone).toBe(1);
    expect(stats.streakDays).toBe(4);
  });

  it('双人定向联锁判定覆盖单人/1人/2人/3人/休息/非锁机全部边界', () => {
    expect(shouldEnforceCoopLock({ enabled: false, memberCount: 3, forceLock: true, phase: 'focus' })).toBe(false);
    expect(shouldEnforceCoopLock({ enabled: true, memberCount: 1, forceLock: true, phase: 'focus' })).toBe(false);
    expect(shouldEnforceCoopLock({ enabled: true, memberCount: 2, forceLock: false, phase: 'focus' })).toBe(false);
    expect(shouldEnforceCoopLock({ enabled: true, memberCount: 3, forceLock: true, phase: 'break' })).toBe(false);
    expect(shouldEnforceCoopLock({ enabled: true, memberCount: 2, forceLock: true, phase: 'focus' })).toBe(true);
    expect(shouldEnforceCoopLock({ enabled: true, memberCount: 6, forceLock: true, phase: 'focus' })).toBe(true);
  });

  it('resolveInitialServerUrl 优先使用已保存自定义地址，否则回退内置默认云服', () => {
    expect(resolveInitialServerUrl('', 'http://cloud.example:3780')).toBe('http://cloud.example:3780');
    expect(resolveInitialServerUrl('  ', 'http://cloud.example:3780 ')).toBe('http://cloud.example:3780');
    expect(resolveInitialServerUrl('http://custom.local:3780', 'http://cloud.example:3780')).toBe(
      'http://custom.local:3780',
    );
    expect(resolveInitialServerUrl('', '')).toBe('');
  });

  it('ISO 周键跨夏令时窗口保持一致', () => {
    expect(getIsoWeekKey('2026-03-08')).toBe('2026-W10');
    expect(getIsoWeekKey('2026-03-09')).toBe('2026-W11');
    expect(getIsoWeekKey('2026-11-01')).toBe('2026-W44');
    expect(getIsoWeekKey('2026-11-02')).toBe('2026-W45');
  });

  it('备份脱敏剥离 Token 与 PIN，合并导入保留本机凭证', () => {
    const existing = {
      ...createDefaultSettings(),
      dailyGoalMin: 120,
      multiplayerEnabled: true,
      multiplayerServerUrl: 'https://mp.example.com',
      multiplayerRoomCode: 'ABC234',
      multiplayerToken: 'secret-token-xyz',
      focusLockPin: '246810',
    };
    const sanitized = sanitizeSettingsForBackup(existing);
    expect(sanitized.multiplayerToken).toBe('');
    expect(sanitized.focusLockPin).toBe('');
    expect(sanitized.dailyGoalMin).toBe(120);

    const merged = mergeImportedSettings(existing, {
      dailyGoalMin: 180,
      multiplayerToken: '',
      focusLockPin: '',
    });
    expect(merged.dailyGoalMin).toBe(180);
    expect(merged.multiplayerToken).toBe('secret-token-xyz');
    expect(merged.focusLockPin).toBe('246810');
    expect(merged.multiplayerServerUrl).toBe('https://mp.example.com');
    expect(merged.multiplayerRoomCode).toBe('ABC234');
    expect(merged.multiplayerEnabled).toBe(true);
  });

  it('computeGroupRoundTiming 精确校准服务端时钟偏移并识别过期与心流模式', () => {
    const round = {
      id: 'rnd_1',
      mode: 'pomodoro' as const,
      durationMin: 25,
      targetDurationSec: 1500,
      strictMode: true,
      forceLock: false,
      leaveGraceSec: 20,
      taskTitle: '测试',
      startedAt: 100_000,
      endsAt: 100_000 + 1500_000,
      startedBy: 'u1',
    };
    // 本机慢服务端 10 秒：localNow=150_000 对应 serverNow=160_000（已过 60 秒，剩 1440 秒）
    const t1 = computeGroupRoundTiming(round, 150_000, 10_000);
    expect(t1.isExpired).toBe(false);
    expect(t1.elapsedSec).toBe(60);
    expect(t1.remainingSec).toBe(1440);

    const tExpired = computeGroupRoundTiming(round, 2_000_000, 0);
    expect(tExpired.isExpired).toBe(true);
    expect(tExpired.remainingSec).toBe(0);

    const flow = { ...round, mode: 'stopwatch' as const, durationMin: 0, targetDurationSec: 0, endsAt: null };
    const tFlow = computeGroupRoundTiming(flow, 165_000, 0);
    expect(tFlow.isExpired).toBe(false);
    expect(tFlow.elapsedSec).toBe(65);
    expect(tFlow.remainingSec).toBe(0);
  });

  it('resolveEffectiveFocusRule 在组内强制锁定全组规则且不可降级，单人保持个人配置', () => {
    const personal = {
      mode: 'pomodoro' as const,
      durationMin: 25,
      strictMode: false,
      forceLock: false,
      leaveGraceSec: 30,
    };
    const solo = resolveEffectiveFocusRule(personal, null);
    expect(solo.lockedByGroup).toBe(false);
    expect(solo.durationMin).toBe(25);
    expect(solo.strictMode).toBe(false);
    expect(solo.leaveGraceSec).toBe(30);

    const grouped = resolveEffectiveFocusRule(personal, {
      mode: 'countdown',
      durationMin: 45,
      strictMode: false,
      forceLock: true,
      leaveGraceSec: 10,
      taskTitle: '全队冲刺',
    });
    expect(grouped.lockedByGroup).toBe(true);
    expect(grouped.mode).toBe('countdown');
    expect(grouped.targetDurationSec).toBe(2700);
    expect(grouped.forceLock).toBe(true);
    expect(grouped.strictMode).toBe(true);
    expect(grouped.leaveGraceSec).toBe(10);

    const groupedFlow = resolveEffectiveFocusRule(personal, {
      mode: 'stopwatch',
      durationMin: 60,
      strictMode: true,
      forceLock: true,
      leaveGraceSec: 5,
      taskTitle: '',
    });
    expect(groupedFlow.forceLock).toBe(false);
    expect(groupedFlow.targetDurationSec).toBe(0);
  });

  it('getMultiplayerExitBlockReason 在断网与在房状态下严格拦截绕过', () => {
    const lockedFocus = {
      sessionId: 's1',
      phase: 'focus' as const,
      mode: 'pomodoro' as const,
      taskTitle: '测试',
      subjectId: 'other',
      targetDurationSec: 1500,
      startedAt: 1,
      segmentStartedAt: 1,
      accumulatedMs: 0,
      pausedTotalMs: 0,
      pauseStartedAt: null,
      strictMode: true,
      forceLock: true,
      coopLockRequired: true,
      leaveGraceSec: 10,
      distractionCount: 0,
      distractionTotalMs: 0,
      lastLeftAppAt: null,
      isRunning: true,
      completedPomodoroRound: 0,
    };
    // 断网且双人联锁锁机中必须拦截
    expect(getMultiplayerExitBlockReason({ active: lockedFocus, snapshot: null })).toBeTruthy();

    // 在线普通成员 >=2 人拦截，在线房主允许（走关房流程）
    const snap = { room: { ownerId: 'u_owner' }, members: [{}, {}] };
    expect(getMultiplayerExitBlockReason({ active: null, snapshot: snap, userId: 'u_member' })).toBeTruthy();
    expect(getMultiplayerExitBlockReason({ active: null, snapshot: snap, userId: 'u_owner' })).toBeUndefined();

    // 离线但本地持久化仍在房内：成员与房主均须先联网，防止留僵尸成员
    expect(
      getMultiplayerExitBlockReason({
        active: null,
        snapshot: null,
        savedRoomCode: 'ABC234',
        savedRoomRole: 'member',
        savedMemberCount: 2,
      }),
    ).toBeTruthy();
    expect(
      getMultiplayerExitBlockReason({
        active: null,
        snapshot: null,
        savedRoomCode: 'ABC234',
        savedRoomRole: 'owner',
        savedMemberCount: 2,
      }),
    ).toBeTruthy();

    // 大厅未入房离线态允许自由切换或关闭
    expect(
      getMultiplayerExitBlockReason({
        active: null,
        snapshot: null,
        savedRoomCode: '',
        savedRoomRole: '',
        savedMemberCount: 0,
      }),
    ).toBeUndefined();
  });

  it('validateAndDecodeBackupPayload 预先拦截损坏记录，避免清空原库', async () => {
    await expect(
      validateAndDecodeBackupPayload(JSON.stringify({ app: 'qingxueban', data: { tasks: [{ bad: 1 }] } })),
    ).rejects.toThrow(/损坏/);
    await expect(
      validateAndDecodeBackupPayload(JSON.stringify({ app: 'qingxueban', data: { images: [{ id: 'i1' }] } })),
    ).rejects.toThrow(/图片/);
    const ok = await validateAndDecodeBackupPayload(
      JSON.stringify({ app: 'qingxueban', data: { tasks: [{ id: 't1', title: 'OK' }], images: [] } }),
    );
    expect(ok.tasks).toHaveLength(1);
  });
});
