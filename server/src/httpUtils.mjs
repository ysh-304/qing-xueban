import crypto from 'node:crypto';
import { ApiError, MAX_BODY_BYTES } from './protocol.mjs';

export function applyCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Access-Key');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Cache-Control', 'no-store');
}

export function sendJson(res, status, data) {
  if (res.writableEnded) return;
  applyCors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        chunks.length = 0;
        req.pause?.();
        fail(new ApiError(413, '请求体超出限制（最大 256KB）'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        settled = true;
        resolve({});
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        fail(new ApiError(400, 'JSON 格式无效'));
        return;
      }
      if (!isPlainObject(parsed)) {
        fail(new ApiError(400, '请求体必须为 JSON 对象'));
        return;
      }
      settled = true;
      resolve(parsed);
    });
    req.on('error', () => fail(new ApiError(400, '读取请求失败')));
  });
}

export function decodePathParam(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError(400, '请求路径参数编码无效');
  }
}

function safeEqualString(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAccessKeyIfNeeded(accessKey, req, body) {
  if (!accessKey) return;
  const headerKey = typeof req.headers['x-access-key'] === 'string' ? req.headers['x-access-key'].trim() : '';
  const bodyKey = body && typeof body.accessKey === 'string' ? body.accessKey.trim() : '';
  const candidate = headerKey || bodyKey;
  if (!candidate || !safeEqualString(candidate, accessKey)) {
    throw new ApiError(403, '服务器接入暗号无效或缺失');
  }
}

export function requireUser(req, db) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const user = db.getUserByToken(token);
  if (!user) throw new ApiError(401, '登录凭证无效或已重置，请重新创建昵称档案');
  return user;
}

export function notifyCancelledUnlockRequests(hub, cancelledRequests) {
  for (const reqItem of cancelledRequests || []) {
    hub.sendToUser(reqItem.requesterId, { type: 'unlock_resolved', request: reqItem });
    hub.sendToUser(reqItem.targetUserId, { type: 'unlock_resolved', request: reqItem });
  }
}

export function notifyRoomClosed(hub, code, memberIds, closedByUserId, closedByNickname) {
  for (const uid of memberIds) {
    hub.sendToUser(uid, {
      type: 'room_closed',
      roomCode: code,
      closedByUserId,
      closedByNickname,
    });
  }
}
