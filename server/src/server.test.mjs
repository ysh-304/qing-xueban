import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createMultiplayerServer } from './server.mjs';
import {
  clampInt,
  getCurrentWeekKey,
  getLocalDateKey,
  normalizeMaxMembers,
  normalizeWeeklyGoalMin,
} from './protocol.mjs';

let instance;
let baseUrl;
let wsBaseUrl;

async function reqJson(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

function waitForMessage(ws, predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeListener('message', onMsg);
      reject(new Error('等待 WebSocket 消息超时'));
    }, timeoutMs);
    function onMsg(raw) {
      const msg = JSON.parse(String(raw));
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.removeListener('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

describe('轻学伴多人共学服务端端到端测试', () => {
  before(async () => {
    instance = createMultiplayerServer({
      host: '127.0.0.1',
      port: 0,
      dbPath: ':memory:',
      unlockCooldownMs: 0,
    });
    const info = await instance.start();
    baseUrl = `http://127.0.0.1:${info.port}`;
    wsBaseUrl = `ws://127.0.0.1:${info.port}`;
  });

  after(async () => {
    await instance.close();
  });

  it('健康检查与免手机注册、改名完整可用', async () => {
    const health = await reqJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const reg = await reqJson('/api/auth/register', {
      method: 'POST',
      body: { nickname: '小林', avatarColor: '#2563EB' },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.nickname, '小林');

    const renamed = await reqJson('/api/auth/profile', {
      method: 'PATCH',
      token: reg.data.token,
      body: { nickname: '林学长' },
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.data.user.nickname, '林学长');
  });

  it('支持建队、6 位码加队、上限拦截、实时状态广播、催学冷却与模板共享', async () => {
    const a = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '阿明' } })).data;
    const b = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '小夏' } })).data;
    const c = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '阿杰' } })).data;

    // 建 2 人搭子房
    const created = await reqJson('/api/rooms', {
      method: 'POST',
      token: a.token,
      body: { name: '考研数学同桌', maxMembers: 2, weeklyGoalMin: 300 },
    });
    assert.equal(created.status, 201);
    const code = created.data.snapshot.room.code;
    assert.match(code, /^[A-Z0-9]{6}$/);

    // B 通过邀请码加入
    const joined = await reqJson('/api/rooms/join', {
      method: 'POST',
      token: b.token,
      body: { code },
    });
    assert.equal(joined.status, 200);
    assert.equal(joined.data.snapshot.members.length, 2);

    // 第 3 人应被上限拦截
    const blocked = await reqJson('/api/rooms/join', {
      method: 'POST',
      token: c.token,
      body: { code },
    });
    assert.equal(blocked.status, 409);

    // A 建立 WS 监听 B 的状态上报与催学消息
    const wsA = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(a.token)}`);
    await new Promise((resolve) => wsA.once('open', resolve));

    const presenceEventPromise = waitForMessage(
      wsA,
      (m) =>
        m.type === 'room_snapshot' &&
        m.snapshot.members.some((mem) => mem.userId === b.user.id && mem.presence.status === 'focusing'),
    );
    const pushRes = await reqJson('/api/presence', {
      method: 'POST',
      token: b.token,
      body: {
        status: 'focusing',
        taskTitle: '高数极限习题',
        subjectName: '高数',
        subjectColor: '#2563EB',
        startedAt: Date.now(),
        targetDurationSec: 1500,
        strictMode: true,
        forceLock: true,
        todayMinutes: 85,
        todayScore: 92,
        todayTasksDone: 3,
        weekMinutes: 220,
        streakDays: 5,
      },
    });
    assert.equal(pushRes.status, 200);
    const presenceMsg = await presenceEventPromise;
    assert.equal(presenceMsg.snapshot.teamWeekMinutes, 220);

    // 催学实时触达 + 60 秒冷却拦截
    const interactPromise = waitForMessage(wsA, (m) => m.type === 'interaction' && m.interaction.kind === 'nudge');
    const nudgeOk = await reqJson(`/api/rooms/${code}/interact`, {
      method: 'POST',
      token: b.token,
      body: { toUserId: a.user.id, kind: 'nudge', message: '快翻开高数书' },
    });
    assert.equal(nudgeOk.status, 201);
    const interactMsg = await interactPromise;
    assert.equal(interactMsg.interaction.message, '快翻开高数书');

    const nudgeLimited = await reqJson(`/api/rooms/${code}/interact`, {
      method: 'POST',
      token: b.token,
      body: { toUserId: a.user.id, kind: 'nudge' },
    });
    assert.equal(nudgeLimited.status, 429);
    assert.ok(nudgeLimited.data.retryAfterSec >= 1);

    // 队长修改房间上限与周目标
    const upd = await reqJson(`/api/rooms/${code}`, {
      method: 'PATCH',
      token: a.token,
      body: { maxMembers: 4, weeklyGoalMin: 600 },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.snapshot.room.maxMembers, 4);
    assert.equal(upd.data.snapshot.room.weeklyGoalMin, 600);

    // 共享模板与权限校验
    const tplRes = await reqJson(`/api/rooms/${code}/templates`, {
      method: 'POST',
      token: b.token,
      body: {
        name: '晚自习冲刺模板',
        category: '考研',
        items: [{ title: '线代真题一套', subjectId: 'math', estimatedMinutes: 90 }],
      },
    });
    assert.equal(tplRes.status, 201);
    const tplId = tplRes.data.template.id;

    // 普通成员 B 在 >=2 人房间不可直接退房（403），B 作为分享者可删除模板
    const directLeaveB = await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: b.token });
    assert.equal(directLeaveB.status, 403);
    const delTpl = await reqJson(`/api/rooms/${code}/templates/${tplId}`, {
      method: 'DELETE',
      token: b.token,
    });
    assert.equal(delTpl.status, 200);

    // 房主退出直接关闭整个房间并销毁数据
    const leaveA = await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: a.token });
    assert.equal(leaveA.status, 200);
    assert.equal(leaveA.data.roomDeleted, true);
    assert.equal(leaveA.data.nextOwnerId, null);

    wsA.close();
    await new Promise((resolve) => wsA.once('close', resolve));
  });

  it('3 人小队透明展示可用应用与切屏提醒，且解锁邀请严格定向仅送达指定队友', async () => {
    const a = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '甲同学' } })).data;
    const b = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '乙同学' } })).data;
    const c = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '丙同学' } })).data;

    const created = await reqJson('/api/rooms', {
      method: 'POST',
      token: a.token,
      body: { name: '三人互监小队', maxMembers: 4, weeklyGoalMin: 600 },
    });
    const code = created.data.snapshot.room.code;
    await reqJson('/api/rooms/join', { method: 'POST', token: b.token, body: { code } });
    await reqJson('/api/rooms/join', { method: 'POST', token: c.token, body: { code } });

    // 上报规则透明字段
    await reqJson('/api/presence', {
      method: 'POST',
      token: b.token,
      body: {
        status: 'focusing',
        taskTitle: '考研英语',
        strictMode: true,
        forceLock: true,
        forceLockEnabled: true,
        leaveGraceSec: 5,
        allowedAppNames: ['欧路词典', 'Notion', '欧路词典'],
        todayMinutes: 40,
      },
    });
    const meA = await reqJson('/api/me', { token: a.token });
    const memberB = meA.data.snapshot.members.find((m) => m.userId === b.user.id);
    assert.equal(memberB.presence.leaveGraceSec, 5);
    assert.equal(memberB.presence.forceLockEnabled, true);
    assert.deepEqual(memberB.presence.allowedAppNames, ['欧路词典', 'Notion']);

    const wsA = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(a.token)}`);
    const wsB = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(b.token)}`);
    const wsC = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(c.token)}`);
    await Promise.all([
      new Promise((r) => wsA.once('open', r)),
      new Promise((r) => wsB.once('open', r)),
      new Promise((r) => wsC.once('open', r)),
    ]);

    const cReceivedUnlock = [];
    wsC.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type === 'unlock_request' || m.type === 'unlock_resolved') cReceivedUnlock.push(m);
    });

    // A 定向点名邀请 B 协助解锁
    const bReqPromise = waitForMessage(wsB, (m) => m.type === 'unlock_request');
    const createdReq = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: a.token,
      body: { targetUserId: b.user.id, action: 'pause', sessionId: 'ses_1', reason: '接导师电话' },
    });
    assert.equal(createdReq.status, 201);
    const reqId = createdReq.data.request.id;
    const bMsg = await bReqPromise;
    assert.equal(bMsg.request.requesterId, a.user.id);
    assert.equal(bMsg.request.targetUserId, b.user.id);

    // 丙同学无权审批，也不应收到任何定向推送
    const cForbidden = await reqJson(`/api/rooms/${code}/unlock-requests/${reqId}/respond`, {
      method: 'POST',
      token: c.token,
      body: { decision: 'approve' },
    });
    assert.equal(cForbidden.status, 403);

    // A 改邀 C 后再改邀 B，校验自动撤回旧申请
    const bCancelPromise = waitForMessage(wsB, (m) => m.type === 'unlock_resolved' && m.request.status === 'cancelled');
    const req2 = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: a.token,
      body: { targetUserId: c.user.id, action: 'abandon', sessionId: 'ses_1' },
    });
    assert.equal(req2.status, 201);
    await bCancelPromise;

    // 恢复为 B 测试批准流（先等 C 收到旧申请被撤回通知，再清空校验批准阶段零打扰）
    const cCancelledPromise = waitForMessage(
      wsC,
      (m) => m.type === 'unlock_resolved' && m.request.targetUserId === c.user.id && m.request.status === 'cancelled',
    );
    const bReq3Promise = waitForMessage(wsB, (m) => m.type === 'unlock_request');
    const req3 = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: a.token,
      body: { targetUserId: b.user.id, action: 'abandon', sessionId: 'ses_1' },
    });
    await Promise.all([bReq3Promise, cCancelledPromise]);
    cReceivedUnlock.length = 0;

    const aApprovedPromise = waitForMessage(
      wsA,
      (m) => m.type === 'unlock_resolved' && m.request.id === req3.data.request.id && m.request.status === 'approved',
    );
    const approveRes = await reqJson(`/api/rooms/${code}/unlock-requests/${req3.data.request.id}/respond`, {
      method: 'POST',
      token: b.token,
      body: { decision: 'approve' },
    });
    assert.equal(approveRes.status, 200);
    await aApprovedPromise;

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(cReceivedUnlock.length, 0, '未受邀的丙同学绝不应收到定向解锁推送');

    // 断网重连场景：/api/me 仍保留 3 分钟内已批准结果
    const meAAfter = await reqJson('/api/me', { token: a.token });
    assert.ok(meAAfter.data.unlockRequests.some((r) => r.id === req3.data.request.id && r.status === 'approved'));

    await Promise.all([wsA, wsB, wsC].map((ws) => {
      ws.close();
      return new Promise((r) => ws.once('close', r));
    }));
  });

  it('protocol 东八区时区计算与数值边界校验准确', () => {
    // 2026-12-20T16:30:00Z = 北京时间 2026-12-21 00:30（周一）
    const bjMondayEarly = new Date('2026-12-20T16:30:00.000Z');
    const bjMondayDay = new Date('2026-12-21T02:00:00.000Z');
    assert.equal(getLocalDateKey(bjMondayEarly), '2026-12-21');
    assert.equal(getCurrentWeekKey(bjMondayEarly), getCurrentWeekKey(bjMondayDay));

    assert.equal(clampInt(null, 5, 60, 20), 20);
    assert.equal(clampInt(undefined, 5, 60, 20), 20);
    assert.equal(clampInt('', 5, 60, 20), 20);
    assert.equal(clampInt(false, 5, 60, 20), 20);
    assert.equal(normalizeMaxMembers(false, 6), 6);
    assert.equal(normalizeWeeklyGoalMin('', 600), 600);
  });

  it('拦截畸形 JSON、超大请求体 413、强锁退队/踢人 409、离队权限 403、自互动与 WS 超大帧', async () => {
    // 畸形 JSON: null 与数组均应返回 400
    for (const raw of ['null', '[1,2,3]']) {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: raw,
      });
      assert.equal(res.status, 400);
    }

    // 超 256KB 应返回合法 413 JSON
    const bigRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'a'.repeat(270 * 1024) }),
    });
    assert.equal(bigRes.status, 413);
    const bigJson = await bigRes.json();
    assert.ok(bigJson.error);

    const a = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '锁队甲' } })).data;
    const b = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '锁队乙' } })).data;
    const created = await reqJson('/api/rooms', {
      method: 'POST',
      token: a.token,
      body: { name: '强锁防护测试', maxMembers: 3, weeklyGoalMin: 300 },
    });
    const code = created.data.snapshot.room.code;
    await reqJson('/api/rooms/join', { method: 'POST', token: b.token, body: { code } });

    // 自互动与全队 nudge 均返回 400
    const selfInteract = await reqJson(`/api/rooms/${code}/interact`, {
      method: 'POST',
      token: a.token,
      body: { toUserId: a.user.id, kind: 'cheer' },
    });
    assert.equal(selfInteract.status, 400);
    const broadcastNudge = await reqJson(`/api/rooms/${code}/interact`, {
      method: 'POST',
      token: a.token,
      body: { kind: 'nudge' },
    });
    assert.equal(broadcastNudge.status, 400);

    // 共享模板后，乙离队再删除模板应返 403
    const tplRes = await reqJson(`/api/rooms/${code}/templates`, {
      method: 'POST',
      token: b.token,
      body: {
        name: '归属测试模板',
        category: '测试',
        items: [{ title: '任务A', subjectId: 'other', estimatedMinutes: 25 }],
      },
    });
    const tplId = tplRes.data.template.id;

    // 正常校验普通 pause 空 sessionId 400、非 pending 撤回 409、普通成员 >=2 人直退 403
    const emptySess = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: b.token,
      body: { targetUserId: a.user.id, action: 'pause', sessionId: '   ' },
    });
    assert.equal(emptySess.status, 400);

    const ulr = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: b.token,
      body: { targetUserId: a.user.id, action: 'pause', sessionId: 'ses_cancel' },
    });
    const ulrId = ulr.data.request.id;
    const cancelOk = await reqJson(`/api/rooms/${code}/unlock-requests/${ulrId}/cancel`, {
      method: 'POST',
      token: b.token,
    });
    assert.equal(cancelOk.status, 200);
    const cancelAgain = await reqJson(`/api/rooms/${code}/unlock-requests/${ulrId}/cancel`, {
      method: 'POST',
      token: b.token,
    });
    assert.equal(cancelAgain.status, 409);

    // 普通成员 >=2 人房间不可直接退房
    const leaveBBlocked = await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: b.token });
    assert.equal(leaveBBlocked.status, 403);

    // 房主在 2 人双人联锁强锁专注中仍可随时踢出队友乙（返回 200）
    await reqJson('/api/presence', {
      method: 'POST',
      token: a.token,
      body: { status: 'focusing', taskTitle: '锁机任务', forceLock: true, forceLockEnabled: true },
    });
    const kickLocked = await reqJson(`/api/rooms/${code}/kick`, {
      method: 'POST',
      token: a.token,
      body: { userId: b.user.id },
    });
    assert.equal(kickLocked.status, 200);

    // 乙被踢出后无权删模板与撤回解锁申请
    const delTplOut = await reqJson(`/api/rooms/${code}/templates/${tplId}`, {
      method: 'DELETE',
      token: b.token,
    });
    assert.equal(delTplOut.status, 403);
    const cancelOut = await reqJson(`/api/rooms/${code}/unlock-requests/${ulrId}/cancel`, {
      method: 'POST',
      token: b.token,
    });
    assert.equal(cancelOut.status, 403);

    // 房主仅剩 1 人时即使仍标记 forceLock 也直接关闭房间
    const leaveSolo = await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: a.token });
    assert.equal(leaveSolo.status, 200);
    assert.equal(leaveSolo.data.roomDeleted, true);

    // WS 超 16KB 帧应被服务端断开
    const wsBig = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(a.token)}`);
    await new Promise((r) => wsBig.once('open', r));
    const closePromise = new Promise((r) => wsBig.once('close', (codeVal) => r(codeVal)));
    wsBig.on('error', () => {});
    wsBig.send('x'.repeat(20 * 1024));
    const closeCode = await closePromise;
    assert.equal(closeCode, 1009);
  });

  it('默认 10 秒解锁申请冷却、可选 ACCESS_KEY 403 与 IP 限流 429 正常生效', async () => {
    const guarded = createMultiplayerServer({
      host: '127.0.0.1',
      port: 0,
      dbPath: ':memory:',
      accessKey: 'secret-123',
      rateLimit: {
        rules: {
          register: { limit: 4, windowMs: 60_000 },
          roomWrite: { limit: 20, windowMs: 60_000 },
          general: { limit: 60, windowMs: 60_000 },
        },
      },
    });
    const info = await guarded.start();
    const gUrl = `http://127.0.0.1:${info.port}`;
    try {
      const gReq = async (path, { method = 'GET', token, accessKey, body } = {}) => {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        if (accessKey) headers['X-Access-Key'] = accessKey;
        const res = await fetch(`${gUrl}${path}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, data: await res.json() };
      };

      // ACCESS_KEY 缺/错返 403
      assert.equal((await gReq('/api/auth/register', { method: 'POST', body: { nickname: '无密' } })).status, 403);
      assert.equal(
        (await gReq('/api/auth/register', { method: 'POST', accessKey: 'wrong', body: { nickname: '错密' } })).status,
        403,
      );

      // 前 2 次 403 + 2 次 201 恰好填满 register 桶（limit=4），第 5 次应触发 IP 限流 429
      const u1 = await gReq('/api/auth/register', {
        method: 'POST',
        accessKey: 'secret-123',
        body: { nickname: '用户1' },
      });
      const u2 = await gReq('/api/auth/register', {
        method: 'POST',
        accessKey: 'secret-123',
        body: { nickname: '用户2' },
      });
      assert.equal(u1.status, 201);
      assert.equal(u2.status, 201);
      const u3 = await gReq('/api/auth/register', {
        method: 'POST',
        accessKey: 'secret-123',
        body: { nickname: '用户3' },
      });
      assert.equal(u3.status, 429);

      // 解锁申请 10 秒冷却 429
      const room = await gReq('/api/rooms', {
        method: 'POST',
        token: u1.data.token,
        accessKey: 'secret-123',
        body: { name: '冷却测试房', maxMembers: 2 },
      });
      assert.equal(room.status, 201);
      const code = room.data.snapshot.room.code;
      const joined = await gReq('/api/rooms/join', {
        method: 'POST',
        token: u2.data.token,
        accessKey: 'secret-123',
        body: { code },
      });
      assert.equal(joined.status, 200);

      const first = await gReq(`/api/rooms/${code}/unlock-requests`, {
        method: 'POST',
        token: u1.data.token,
        body: { targetUserId: u2.data.user.id, action: 'pause', sessionId: 'ses_cool_1' },
      });
      assert.equal(first.status, 201);
      const second = await gReq(`/api/rooms/${code}/unlock-requests`, {
        method: 'POST',
        token: u1.data.token,
        body: { targetUserId: u2.data.user.id, action: 'abandon', sessionId: 'ses_cool_1' },
      });
      assert.equal(second.status, 429);
      assert.ok(second.data.retryAfterSec >= 1);
    } finally {
      await guarded.close();
    }
  });

  it('全组统一专注模式支持规则规范化、队长同频开停广播、非队长 403 与强锁防绕过 409', async () => {
    const owner = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '同步队长' } })).data;
    const member = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '同步队员' } })).data;

    // 建房时带入初始 focusConfig（stopwatch 自动禁止 forceLock，forceLock=true 时自动开 strictMode）
    const created = await reqJson('/api/rooms', {
      method: 'POST',
      token: owner.token,
      body: {
        name: '同频自习组',
        maxMembers: 4,
        focusConfig: {
          mode: 'stopwatch',
          durationMin: 90,
          strictMode: false,
          forceLock: true,
          leaveGraceSec: 12,
          taskTitle: '  早读冲刺  ',
        },
      },
    });
    assert.equal(created.status, 201);
    const code = created.data.snapshot.room.code;
    assert.deepEqual(created.data.snapshot.room.focusConfig, {
      mode: 'stopwatch',
      durationMin: 0,
      strictMode: false,
      forceLock: false,
      leaveGraceSec: 12,
      taskTitle: '早读冲刺',
    });
    assert.equal(created.data.snapshot.room.activeRound, null);

    await reqJson('/api/rooms/join', { method: 'POST', token: member.token, body: { code } });

    const wsOwner = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(owner.token)}`);
    const wsMember = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(member.token)}`);
    await Promise.all([
      new Promise((r) => wsOwner.once('open', r)),
      new Promise((r) => wsMember.once('open', r)),
    ]);

    // 队长更新规则为 30 分钟倒计时 + 严格专注
    const updatedCfg = await reqJson(`/api/rooms/${code}`, {
      method: 'PATCH',
      token: owner.token,
      body: {
        focusConfig: {
          mode: 'countdown',
          durationMin: 30,
          strictMode: true,
          forceLock: false,
          leaveGraceSec: 10,
          taskTitle: '高数真题',
        },
      },
    });
    assert.equal(updatedCfg.status, 200);
    assert.equal(updatedCfg.data.snapshot.room.focusConfig.mode, 'countdown');
    assert.equal(updatedCfg.data.snapshot.room.focusConfig.durationMin, 30);

    // 非队长无权发起全队专注
    const memberStart = await reqJson(`/api/rooms/${code}/focus/start`, {
      method: 'POST',
      token: member.token,
      body: {},
    });
    assert.equal(memberStart.status, 403);

    // 队长发起后全员 WS 实时收到 group_focus_started
    const memberStartedPromise = waitForMessage(wsMember, (m) => m.type === 'group_focus_started');
    const startRes = await reqJson(`/api/rooms/${code}/focus/start`, {
      method: 'POST',
      token: owner.token,
      body: {},
    });
    assert.equal(startRes.status, 200);
    const roundId = startRes.data.round.id;
    assert.ok(roundId.startsWith('rnd_'));
    const wsStartMsg = await memberStartedPromise;
    assert.equal(wsStartMsg.round.id, roundId);
    assert.equal(wsStartMsg.round.targetDurationSec, 1800);

    // 进行中重复开卷与修改规则均应拦截 409
    assert.equal(
      (await reqJson(`/api/rooms/${code}/focus/start`, { method: 'POST', token: owner.token, body: {} })).status,
      409,
    );
    assert.equal(
      (
        await reqJson(`/api/rooms/${code}`, {
          method: 'PATCH',
          token: owner.token,
          body: { focusConfig: { mode: 'pomodoro', durationMin: 25 } },
        })
      ).status,
      409,
    );

    // 非强锁轮次队长可结束并广播 group_focus_stopped
    const memberStoppedPromise = waitForMessage(wsMember, (m) => m.type === 'group_focus_stopped');
    const stopRes = await reqJson(`/api/rooms/${code}/focus/stop`, {
      method: 'POST',
      token: owner.token,
    });
    assert.equal(stopRes.status, 200);
    assert.equal(stopRes.data.stoppedRoundId, roundId);
    const wsStopMsg = await memberStoppedPromise;
    assert.equal(wsStopMsg.roundId, roundId);
    assert.equal(wsStopMsg.snapshot.room.activeRound, null);

    // 开启强锁轮次且队员处于强锁专注时，房主拥有最高权限可直接结束本轮（200）并广播
    const lockStart = await reqJson(`/api/rooms/${code}/focus/start`, {
      method: 'POST',
      token: owner.token,
      body: { focusConfig: { mode: 'pomodoro', durationMin: 25, forceLock: true, leaveGraceSec: 15 } },
    });
    assert.equal(lockStart.status, 200);
    assert.equal(lockStart.data.round.strictMode, true);
    assert.equal(lockStart.data.round.forceLock, true);

    await reqJson('/api/presence', {
      method: 'POST',
      token: member.token,
      body: { status: 'focusing', taskTitle: '锁机同频', forceLock: true, forceLockEnabled: true },
    });
    const lockStopMsgPromise = waitForMessage(
      wsMember,
      (m) => m.type === 'group_focus_stopped' && m.roundId === lockStart.data.round.id,
    );
    const forceStopRes = await reqJson(`/api/rooms/${code}/focus/stop`, {
      method: 'POST',
      token: owner.token,
    });
    assert.equal(forceStopRes.status, 200);
    await lockStopMsgPromise;

    await Promise.all([wsOwner, wsMember].map((ws) => {
      ws.close();
      return new Promise((r) => ws.once('close', r));
    }));
  });

  it('房主可一键关闭房间广播全员退出，普通成员需经任意队友双人密码审批原子退房', async () => {
    const owner = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '大房主' } })).data;
    const m1 = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '成员甲' } })).data;
    const m2 = (await reqJson('/api/auth/register', { method: 'POST', body: { nickname: '成员乙' } })).data;

    const created = await reqJson('/api/rooms', {
      method: 'POST',
      token: owner.token,
      body: { name: '权责清晰房间', maxMembers: 4 },
    });
    const code = created.data.snapshot.room.code;
    await reqJson('/api/rooms/join', { method: 'POST', token: m1.token, body: { code } });
    await reqJson('/api/rooms/join', { method: 'POST', token: m2.token, body: { code } });

    const wsOwner = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(owner.token)}`);
    const wsM1 = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(m1.token)}`);
    const wsM2 = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(m2.token)}`);
    await Promise.all([
      new Promise((r) => wsOwner.once('open', r)),
      new Promise((r) => wsM1.once('open', r)),
      new Promise((r) => wsM2.once('open', r)),
    ]);

    // 普通成员无权关闭整个房间（403）且不可直接退房（403）
    assert.equal(
      (await reqJson(`/api/rooms/${code}/close`, { method: 'POST', token: m1.token })).status,
      403,
    );
    assert.equal(
      (await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: m1.token })).status,
      403,
    );

    // 房主不可发起 leave_room 审批（须直接关闭房间，防止产生无房主孤儿房）
    const ownerLeaveReq = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: owner.token,
      body: { targetUserId: m1.user.id, action: 'leave_room', reason: '误操作测试' },
    });
    assert.equal(ownerLeaveReq.status, 400);

    // 成员甲（空闲态不传 sessionId）任选队友乙发起 leave_room 退房申请
    const m2ReqPromise = waitForMessage(
      wsM2,
      (m) => m.type === 'unlock_request' && m.request.action === 'leave_room',
    );
    const leaveReq = await reqJson(`/api/rooms/${code}/unlock-requests`, {
      method: 'POST',
      token: m1.token,
      body: { targetUserId: m2.user.id, action: 'leave_room', reason: '临时有课' },
    });
    assert.equal(leaveReq.status, 201);
    assert.equal(leaveReq.data.request.action, 'leave_room');
    await m2ReqPromise;

    // 队友乙批准后：原子移出成员甲，房主收到不含甲的最新快照，甲收到 unlock_resolved
    const m1ResolvedPromise = waitForMessage(
      wsM1,
      (m) => m.type === 'unlock_resolved' && m.request.action === 'leave_room' && m.request.status === 'approved',
    );
    const ownerSnapPromise = waitForMessage(
      wsOwner,
      (m) =>
        m.type === 'room_snapshot' &&
        !m.snapshot.members.some((mem) => mem.userId === m1.user.id),
    );
    const approveLeave = await reqJson(
      `/api/rooms/${code}/unlock-requests/${leaveReq.data.request.id}/respond`,
      { method: 'POST', token: m2.token, body: { decision: 'approve' } },
    );
    assert.equal(approveLeave.status, 200);
    assert.equal(approveLeave.data.leftRoomUserId, m1.user.id);
    await Promise.all([m1ResolvedPromise, ownerSnapPromise]);
    assert.equal((await reqJson('/api/me', { token: m1.token })).data.snapshot, null);

    // 房主一键关闭整个房间，房主与成员乙均收到 room_closed，查询 /api/me 均为空
    const ownerClosePromise = waitForMessage(wsOwner, (m) => m.type === 'room_closed' && m.roomCode === code);
    const m2ClosePromise = waitForMessage(wsM2, (m) => m.type === 'room_closed' && m.roomCode === code);
    const closeRes = await reqJson(`/api/rooms/${code}/close`, { method: 'POST', token: owner.token });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.data.roomDeleted, true);
    assert.equal(closeRes.data.closedMemberCount, 2);
    await Promise.all([ownerClosePromise, m2ClosePromise]);
    assert.equal((await reqJson('/api/me', { token: owner.token })).data.snapshot, null);
    assert.equal((await reqJson('/api/me', { token: m2.token })).data.snapshot, null);

    await Promise.all([wsOwner, wsM1, wsM2].map((ws) => {
      ws.close();
      return new Promise((r) => ws.once('close', r));
    }));
  });

  it('闲置房间定时回收且满房创建前自动清理僵死房防永久 503', async () => {
    const capped = createMultiplayerServer({
      host: '127.0.0.1',
      port: 0,
      dbPath: ':memory:',
      maxRooms: 1,
      pruneIntervalMs: 0,
    });
    const info = await capped.start();
    const cUrl = `http://127.0.0.1:${info.port}`;
    try {
      const cReq = async (path, { method = 'GET', token, body } = {}) => {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`${cUrl}${path}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, data: await res.json() };
      };

      const u1 = (await cReq('/api/auth/register', { method: 'POST', body: { nickname: '旧房主' } })).data;
      const u2 = (await cReq('/api/auth/register', { method: 'POST', body: { nickname: '新房主' } })).data;
      const r1 = await cReq('/api/rooms', { method: 'POST', token: u1.token, body: { name: '僵死测试房' } });
      assert.equal(r1.status, 201);
      const oldCode = r1.data.snapshot.room.code;

      // 房尚活跃时，达到上限返回 503
      const blocked = await cReq('/api/rooms', { method: 'POST', token: u2.token, body: { name: '新房' } });
      assert.equal(blocked.status, 503);

      // 在线成员保护：即便时间很旧但在线，不应被误清理
      const oldTs = Date.now() - 10 * 24 * 3600_000;
      capped.db.db.prepare('UPDATE rooms SET updated_at = ? WHERE code = ?').run(oldTs, oldCode);
      capped.db.db.prepare('UPDATE room_members SET joined_at = ? WHERE room_code = ?').run(oldTs, oldCode);
      capped.db.db.prepare('UPDATE member_presence SET updated_at = ? WHERE user_id = ?').run(oldTs, u1.user.id);
      assert.equal(capped.db.pruneInactiveRooms(7 * 24 * 3600_000, new Set([u1.user.id]), Date.now()), 0);

      // 全部离线且超 3 天后，新房创建触发自动腾退并成功建房
      const r2 = await cReq('/api/rooms', { method: 'POST', token: u2.token, body: { name: '回收后新房' } });
      assert.equal(r2.status, 201);
      assert.equal(capped.db.getRoomSnapshot(oldCode), null);
    } finally {
      await capped.close();
    }
  });
});
