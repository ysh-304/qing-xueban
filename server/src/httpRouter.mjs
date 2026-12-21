import {
  ApiError,
  PROTOCOL_VERSION,
  normalizeRoomCode,
  validatePresencePayload,
  validateTemplatePayload,
  validateUnlockRequestPayload,
} from './protocol.mjs';
import {
  applyCors,
  decodePathParam,
  notifyCancelledUnlockRequests,
  notifyRoomClosed,
  readJsonBody,
  requireUser,
  sendJson,
  verifyAccessKeyIfNeeded,
} from './httpUtils.mjs';

async function handleAuthAndPresenceRoutes(ctx) {
  const { req, res, method, pathname, db, hub, accessKey, rateLimiter } = ctx;

  if (method === 'POST' && pathname === '/api/auth/register') {
    if (rateLimiter) rateLimiter.consume(req, 'register');
    const body = await readJsonBody(req);
    verifyAccessKeyIfNeeded(accessKey, req, body);
    const created = db.createUser({
      nickname: body.nickname,
      avatarColor: body.avatarColor,
    });
    sendJson(res, 201, created);
    return true;
  }

  if (method === 'PATCH' && pathname === '/api/auth/profile') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const updated = db.updateUserProfile(user.id, {
      nickname: body.nickname,
      avatarColor: body.avatarColor,
    });
    const roomCode = db.getUserRoomCode(user.id);
    if (roomCode) hub.broadcastRoomSnapshot(roomCode);
    sendJson(res, 200, { user: updated });
    return true;
  }

  if (method === 'GET' && pathname === '/api/me') {
    const user = requireUser(req, db);
    const roomCode = db.getUserRoomCode(user.id);
    const snapshot = roomCode ? db.getRoomSnapshot(roomCode, hub.getOnlineUserIds()) : null;
    const unlockRequests = roomCode ? db.getUserUnlockRequests(user.id, roomCode) : [];
    sendJson(res, 200, { user, snapshot, unlockRequests });
    return true;
  }

  if (method === 'POST' && pathname === '/api/presence') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const payload = validatePresencePayload(body);
    db.upsertPresence(user.id, payload);
    const roomCode = db.getUserRoomCode(user.id);
    if (roomCode) hub.broadcastRoomSnapshot(roomCode);
    sendJson(res, 200, { ok: true, serverTime: Date.now() });
    return true;
  }

  return false;
}

async function handleRoomRoutes(ctx) {
  const { req, res, method, pathname, db, hub, accessKey, rateLimiter } = ctx;

  if (method === 'POST' && pathname === '/api/rooms') {
    if (rateLimiter) rateLimiter.consume(req, 'roomWrite');
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    verifyAccessKeyIfNeeded(accessKey, req, body);
    const code = db.createRoom(user.id, {
      name: body.name,
      maxMembers: body.maxMembers,
      weeklyGoalMin: body.weeklyGoalMin,
      focusConfig: body.focusConfig,
    });
    const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
    hub.broadcastToRoom(code, { type: 'room_snapshot', snapshot });
    sendJson(res, 201, { snapshot });
    return true;
  }

  if (method === 'POST' && pathname === '/api/rooms/join') {
    if (rateLimiter) rateLimiter.consume(req, 'roomWrite');
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    verifyAccessKeyIfNeeded(accessKey, req, body);
    const code = db.joinRoom(user.id, body.code);
    const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
    hub.broadcastToRoom(code, { type: 'room_snapshot', snapshot });
    sendJson(res, 200, { snapshot });
    return true;
  }

  const roomMatch = pathname.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomMatch && method === 'PATCH') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    verifyAccessKeyIfNeeded(accessKey, req, body);
    const code = db.updateRoomSettings(user.id, decodePathParam(roomMatch[1]), {
      name: body.name,
      maxMembers: body.maxMembers,
      weeklyGoalMin: body.weeklyGoalMin,
      focusConfig: body.focusConfig,
    });
    const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
    hub.broadcastToRoom(code, { type: 'room_snapshot', snapshot });
    sendJson(res, 200, { snapshot });
    return true;
  }

  const focusStartMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/focus\/start$/);
  if (focusStartMatch && method === 'POST') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const { code, round } = db.startGroupFocus(
      user.id,
      decodePathParam(focusStartMatch[1]),
      body.focusConfig,
    );
    const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
    hub.broadcastToRoom(code, { type: 'group_focus_started', round, snapshot });
    sendJson(res, 200, { round, snapshot });
    return true;
  }

  const focusStopMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/focus\/stop$/);
  if (focusStopMatch && method === 'POST') {
    const user = requireUser(req, db);
    const { code, stoppedRoundId } = db.stopGroupFocus(user.id, decodePathParam(focusStopMatch[1]));
    const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
    hub.broadcastToRoom(code, { type: 'group_focus_stopped', roundId: stoppedRoundId, snapshot });
    sendJson(res, 200, { ok: true, stoppedRoundId, snapshot });
    return true;
  }

  const closeMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/close$/);
  if (closeMatch && method === 'POST') {
    const user = requireUser(req, db);
    const { code, memberIds, closedByUserId, closedByNickname } = db.closeRoom(
      user.id,
      decodePathParam(closeMatch[1]),
    );
    notifyRoomClosed(hub, code, memberIds, closedByUserId, closedByNickname);
    sendJson(res, 200, { ok: true, roomDeleted: true, closedMemberCount: memberIds.length });
    return true;
  }

  const leaveMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/leave$/);
  if (leaveMatch && method === 'POST') {
    const user = requireUser(req, db);
    const code = normalizeRoomCode(decodePathParam(leaveMatch[1]));
    const result = db.leaveRoom(user.id, code);
    if (result.closedMemberIds && result.closedMemberIds.length > 0) {
      notifyRoomClosed(hub, code, result.closedMemberIds, user.id, result.closedByNickname || user.nickname);
    } else {
      notifyCancelledUnlockRequests(hub, result.cancelledRequests);
      if (!result.roomDeleted) hub.broadcastRoomSnapshot(code);
    }
    sendJson(res, 200, {
      ok: true,
      roomDeleted: result.roomDeleted,
      nextOwnerId: result.nextOwnerId,
    });
    return true;
  }

  const kickMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/kick$/);
  if (kickMatch && method === 'POST') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const { code, kickedUserId, cancelledRequests } = db.kickMember(
      user.id,
      decodePathParam(kickMatch[1]),
      body.userId,
    );
    notifyCancelledUnlockRequests(hub, cancelledRequests);
    hub.sendToUser(kickedUserId, { type: 'kicked', roomCode: code });
    hub.broadcastRoomSnapshot(code);
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

async function handleUnlockRoutes(ctx) {
  const { req, res, method, pathname, db, hub } = ctx;

  const unlockListMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/unlock-requests$/);
  if (unlockListMatch && method === 'GET') {
    const user = requireUser(req, db);
    const code = normalizeRoomCode(decodePathParam(unlockListMatch[1]));
    const unlockRequests = db.getUserUnlockRequests(user.id, code);
    sendJson(res, 200, { unlockRequests });
    return true;
  }
  if (unlockListMatch && method === 'POST') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const payload = validateUnlockRequestPayload(body);
    const { request, cancelledRequests } = db.createUnlockRequest(
      user.id,
      decodePathParam(unlockListMatch[1]),
      payload,
    );
    // 严禁群发：仅定向推送给申请人与指定受邀队友（以及被替换取消的旧受邀队友）
    notifyCancelledUnlockRequests(hub, cancelledRequests);
    hub.sendToUser(request.requesterId, { type: 'unlock_request', request });
    hub.sendToUser(request.targetUserId, { type: 'unlock_request', request });
    sendJson(res, 201, { request });
    return true;
  }

  const unlockRespondMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/unlock-requests\/([^/]+)\/respond$/);
  if (unlockRespondMatch && method === 'POST') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    if (body.decision !== 'approve' && body.decision !== 'reject') {
      throw new ApiError(400, '无效的审批决定，应为 approve 或 reject');
    }
    const { request, leftRoomUserId, cancelledRequests } = db.respondUnlockRequest(
      user.id,
      decodePathParam(unlockRespondMatch[1]),
      decodePathParam(unlockRespondMatch[2]),
      body.decision,
    );
    notifyCancelledUnlockRequests(hub, cancelledRequests);
    hub.sendToUser(request.requesterId, { type: 'unlock_resolved', request });
    hub.sendToUser(request.targetUserId, { type: 'unlock_resolved', request });
    if (leftRoomUserId) {
      hub.broadcastRoomSnapshot(normalizeRoomCode(decodePathParam(unlockRespondMatch[1])));
    }
    sendJson(res, 200, { request, leftRoomUserId });
    return true;
  }

  const unlockCancelMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/unlock-requests\/([^/]+)\/cancel$/);
  if (unlockCancelMatch && method === 'POST') {
    const user = requireUser(req, db);
    const request = db.cancelUnlockRequest(
      user.id,
      decodePathParam(unlockCancelMatch[1]),
      decodePathParam(unlockCancelMatch[2]),
    );
    hub.sendToUser(request.requesterId, { type: 'unlock_resolved', request });
    hub.sendToUser(request.targetUserId, { type: 'unlock_resolved', request });
    sendJson(res, 200, { request });
    return true;
  }

  return false;
}

async function handleRoomExtrasRoutes(ctx) {
  const { req, res, method, pathname, db, hub } = ctx;

  const interactMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/interact$/);
  if (interactMatch && method === 'POST') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const interaction = db.createInteraction(user.id, decodePathParam(interactMatch[1]), {
      toUserId: body.toUserId,
      kind: body.kind,
      message: body.message,
    });
    const code = interaction.roomCode;
    hub.broadcastToRoom(code, { type: 'interaction', interaction });
    hub.broadcastRoomSnapshot(code);
    sendJson(res, 201, { interaction });
    return true;
  }

  const tplMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/templates$/);
  if (tplMatch && method === 'POST') {
    const user = requireUser(req, db);
    const body = await readJsonBody(req);
    const valid = validateTemplatePayload(body);
    const template = db.shareTemplate(user.id, decodePathParam(tplMatch[1]), valid);
    hub.broadcastRoomSnapshot(template.roomCode);
    sendJson(res, 201, { template });
    return true;
  }

  const tplDelMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/templates\/([^/]+)$/);
  if (tplDelMatch && method === 'DELETE') {
    const user = requireUser(req, db);
    const code = normalizeRoomCode(decodePathParam(tplDelMatch[1]));
    db.deleteTemplate(user.id, code, decodePathParam(tplDelMatch[2]));
    hub.broadcastRoomSnapshot(code);
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

/** 创建轻学伴多人共学 REST 路由处理器 */
export function createHttpHandler(db, hub, options = {}) {
  const accessKey = typeof options.accessKey === 'string' ? options.accessKey.trim() : '';
  const rateLimiter = options.rateLimiter || null;

  return async (req, res) => {
    applyCors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { error: '非法请求地址' });
      return;
    }

    const { pathname } = urlObj;
    const method = req.method || 'GET';

    try {
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, {
          ok: true,
          app: 'qingxueban-server',
          protocolVersion: PROTOCOL_VERSION,
          serverTime: Date.now(),
        });
        return;
      }

      if (rateLimiter) {
        rateLimiter.consume(req, 'general');
      }

      const ctx = { req, res, method, pathname, db, hub, accessKey, rateLimiter };
      if (await handleAuthAndPresenceRoutes(ctx)) return;
      if (await handleRoomRoutes(ctx)) return;
      if (await handleUnlockRoutes(ctx)) return;
      if (await handleRoomExtrasRoutes(ctx)) return;

      sendJson(res, 404, { error: '接口不存在' });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 413 && !res.writableEnded) {
          res.setHeader('Connection', 'close');
          res.once('finish', () => {
            try {
              req.destroy?.();
            } catch {
              // 忽略断开异常
            }
          });
        }
        sendJson(res, err.status, { error: err.message, ...(err.extra || {}) });
        return;
      }
      console.error('[轻学伴服务端异常]', err);
      sendJson(res, 500, { error: '服务器内部错误' });
    }
  };
}
