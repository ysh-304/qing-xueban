import {
  ApiError,
  MAX_BODY_BYTES,
  PROTOCOL_VERSION,
  normalizeRoomCode,
  validatePresencePayload,
  validateTemplatePayload,
} from './protocol.mjs';

function applyCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, status, data) {
  applyCors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new ApiError(413, '请求体超出限制（最大 256KB）'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new ApiError(400, 'JSON 格式无效'));
      }
    });
    req.on('error', () => reject(new ApiError(400, '读取请求失败')));
  });
}

function requireUser(req, db) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const user = db.getUserByToken(token);
  if (!user) throw new ApiError(401, '登录凭证无效或已重置，请重新创建昵称档案');
  return user;
}

/** 创建轻学伴多人共学 REST 路由处理器 */
export function createHttpHandler(db, hub) {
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

      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const created = db.createUser({
          nickname: body.nickname,
          avatarColor: body.avatarColor,
        });
        sendJson(res, 201, created);
        return;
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
        return;
      }

      if (method === 'GET' && pathname === '/api/me') {
        const user = requireUser(req, db);
        const roomCode = db.getUserRoomCode(user.id);
        const snapshot = roomCode ? db.getRoomSnapshot(roomCode, hub.getOnlineUserIds()) : null;
        sendJson(res, 200, { user, snapshot });
        return;
      }

      if (method === 'POST' && pathname === '/api/rooms') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const code = db.createRoom(user.id, {
          name: body.name,
          maxMembers: body.maxMembers,
          weeklyGoalMin: body.weeklyGoalMin,
        });
        const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
        hub.broadcastToRoom(code, { type: 'room_snapshot', snapshot });
        sendJson(res, 201, { snapshot });
        return;
      }

      if (method === 'POST' && pathname === '/api/rooms/join') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const code = db.joinRoom(user.id, body.code);
        const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
        hub.broadcastToRoom(code, { type: 'room_snapshot', snapshot });
        sendJson(res, 200, { snapshot });
        return;
      }

      if (method === 'POST' && pathname === '/api/presence') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const payload = validatePresencePayload(body);
        db.upsertPresence(user.id, payload);
        const roomCode = db.getUserRoomCode(user.id);
        if (roomCode) hub.broadcastRoomSnapshot(roomCode);
        sendJson(res, 200, { ok: true, serverTime: Date.now() });
        return;
      }

      const roomMatch = pathname.match(/^\/api\/rooms\/([^/]+)$/);
      if (roomMatch && method === 'PATCH') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const code = db.updateRoomSettings(user.id, roomMatch[1], {
          name: body.name,
          maxMembers: body.maxMembers,
          weeklyGoalMin: body.weeklyGoalMin,
        });
        const snapshot = db.getRoomSnapshot(code, hub.getOnlineUserIds());
        hub.broadcastToRoom(code, { type: 'room_snapshot', snapshot });
        sendJson(res, 200, { snapshot });
        return;
      }

      const leaveMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/leave$/);
      if (leaveMatch && method === 'POST') {
        const user = requireUser(req, db);
        const code = normalizeRoomCode(leaveMatch[1]);
        const result = db.leaveRoom(user.id, code);
        if (!result.roomDeleted) hub.broadcastRoomSnapshot(code);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      const kickMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/kick$/);
      if (kickMatch && method === 'POST') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const { code, kickedUserId } = db.kickMember(user.id, kickMatch[1], body.userId);
        hub.sendToUser(kickedUserId, { type: 'kicked', roomCode: code });
        hub.broadcastRoomSnapshot(code);
        sendJson(res, 200, { ok: true });
        return;
      }

      const interactMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/interact$/);
      if (interactMatch && method === 'POST') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const interaction = db.createInteraction(user.id, interactMatch[1], {
          toUserId: body.toUserId,
          kind: body.kind,
          message: body.message,
        });
        const code = interaction.roomCode;
        hub.broadcastToRoom(code, { type: 'interaction', interaction });
        hub.broadcastRoomSnapshot(code);
        sendJson(res, 201, { interaction });
        return;
      }

      const tplMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/templates$/);
      if (tplMatch && method === 'POST') {
        const user = requireUser(req, db);
        const body = await readJsonBody(req);
        const valid = validateTemplatePayload(body);
        const template = db.shareTemplate(user.id, tplMatch[1], valid);
        hub.broadcastRoomSnapshot(template.roomCode);
        sendJson(res, 201, { template });
        return;
      }

      const tplDelMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/templates\/([^/]+)$/);
      if (tplDelMatch && method === 'DELETE') {
        const user = requireUser(req, db);
        const code = normalizeRoomCode(tplDelMatch[1]);
        db.deleteTemplate(user.id, code, tplDelMatch[2]);
        hub.broadcastRoomSnapshot(code);
        sendJson(res, 200, { ok: true });
        return;
      }

      sendJson(res, 404, { error: '接口不存在' });
    } catch (err) {
      if (err instanceof ApiError) {
        sendJson(res, err.status, { error: err.message, ...(err.extra || {}) });
        return;
      }
      console.error('[轻学伴服务端异常]', err);
      sendJson(res, 500, { error: '服务器内部错误' });
    }
  };
}
