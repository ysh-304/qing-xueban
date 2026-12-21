import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createMultiplayerServer } from './server.mjs';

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
    instance = createMultiplayerServer({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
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

    // 队长退出，B 自动接任队长
    const leaveA = await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: a.token });
    assert.equal(leaveA.status, 200);
    assert.equal(leaveA.data.roomDeleted, false);
    assert.equal(leaveA.data.nextOwnerId, b.user.id);

    // B 现为队长，可删除模板；全员退出后房间自动清理
    const delTpl = await reqJson(`/api/rooms/${code}/templates/${tplId}`, {
      method: 'DELETE',
      token: b.token,
    });
    assert.equal(delTpl.status, 200);

    const leaveB = await reqJson(`/api/rooms/${code}/leave`, { method: 'POST', token: b.token });
    assert.equal(leaveB.status, 200);
    assert.equal(leaveB.data.roomDeleted, true);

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
});
