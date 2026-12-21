import { WebSocketServer } from 'ws';

const MAX_WS_PAYLOAD_BYTES = 16 * 1024;
const MAX_BUFFERED_AMOUNT_BYTES = 512 * 1024;
const HEARTBEAT_INTERVAL_MS = 25_000;

/** WebSocket 实时广播中心：按 userId 管理多连接，带背压保护、限额与断线补推 */
export class WsHub {
  constructor(db, options = {}) {
    this.db = db;
    this.closed = false;
    this.maxConnections = Number.isFinite(options.maxConnections) ? options.maxConnections : 1000;
    this.maxSocketsPerUser = Number.isFinite(options.maxSocketsPerUser) ? options.maxSocketsPerUser : 3;
    this.totalConnections = 0;

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });
    this.userSockets = new Map();
    this.aliveMap = new WeakMap();

    this.heartbeatTimer = setInterval(() => {
      for (const sockets of this.userSockets.values()) {
        for (const ws of sockets) {
          if (this.aliveMap.get(ws) === false) {
            try {
              ws.terminate();
            } catch {
              // 忽略断开异常
            }
            continue;
          }
          this.aliveMap.set(ws, false);
          try {
            ws.ping();
          } catch {
            ws.terminate();
          }
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  getOnlineUserIds() {
    const online = new Set();
    for (const [userId, sockets] of this.userSockets.entries()) {
      if (sockets.size > 0) online.add(userId);
    }
    return online;
  }

  handleUpgrade(req, socket, head) {
    socket.on('error', () => {
      // 防止客户端 RST 导致未捕获异常退出进程
    });
    if (this.closed) {
      socket.destroy();
      return;
    }
    if (this.totalConnections >= this.maxConnections) {
      try {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      } catch {
        // 忽略写入异常
      }
      socket.destroy();
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (urlObj.pathname !== '/ws') {
      try {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      } catch {
        // 忽略写入异常
      }
      socket.destroy();
      return;
    }

    const token = urlObj.searchParams.get('token') || '';
    let user = null;
    try {
      user = this.db.getUserByToken(token);
    } catch (err) {
      console.error('[WS 鉴权读库异常]', err);
      try {
        socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      } catch {
        // 忽略写入异常
      }
      socket.destroy();
      return;
    }

    if (!user) {
      try {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      } catch {
        // 忽略写入异常
      }
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.registerSocket(user.id, ws);
    });
  }

  registerSocket(userId, ws) {
    if (this.closed) {
      try {
        ws.close(1001, 'server_shutdown');
      } catch {
        ws.terminate();
      }
      return;
    }

    let set = this.userSockets.get(userId);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }

    // 单用户超过上限时踢掉最早的旧连接，防止重连风暴堆积
    while (set.size >= this.maxSocketsPerUser) {
      const oldest = set.values().next().value;
      if (!oldest) break;
      set.delete(oldest);
      this.totalConnections = Math.max(0, this.totalConnections - 1);
      try {
        oldest.close(4000, 'replaced_by_newer_connection');
      } catch {
        oldest.terminate();
      }
    }

    set.add(ws);
    this.totalConnections += 1;
    this.aliveMap.set(ws, true);

    ws.on('pong', () => {
      this.aliveMap.set(ws, true);
    });

    ws.on('message', (raw) => {
      this.aliveMap.set(ws, true);
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') {
          this.sendJson(ws, { type: 'pong', serverTime: Date.now() });
        }
      } catch {
        // 忽略非法心跳帧
      }
    });

    ws.on('close', () => {
      let becameOffline = false;
      const sockets = this.userSockets.get(userId);
      if (sockets && sockets.delete(ws)) {
        this.totalConnections = Math.max(0, this.totalConnections - 1);
        if (sockets.size === 0) {
          this.userSockets.delete(userId);
          becameOffline = true;
        }
      }
      if (this.closed || !becameOffline) return;
      try {
        const roomCode = this.db.getUserRoomCode(userId);
        if (roomCode) this.broadcastRoomSnapshot(roomCode);
      } catch (err) {
        console.error('[WS 断连广播异常]', err);
      }
    });

    ws.on('error', () => {
      // 错误由 close 事件统一清理
    });

    try {
      const roomCode = this.db.getUserRoomCode(userId);
      if (roomCode) {
        if (wasOffline) {
          this.broadcastRoomSnapshot(roomCode);
        } else {
          const snapshot = this.db.getRoomSnapshot(roomCode, this.getOnlineUserIds());
          if (snapshot) this.sendJson(ws, { type: 'room_snapshot', snapshot });
        }
        const requests = this.db.getUserUnlockRequests(userId, roomCode);
        if (requests.length > 0) {
          this.sendJson(ws, { type: 'unlock_sync', requests });
        }
      } else {
        this.sendJson(ws, { type: 'connected', serverTime: Date.now() });
      }
    } catch (err) {
      console.error('[WS 建连同步异常]', err);
    }
  }

  sendRaw(ws, serialized) {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > MAX_BUFFERED_AMOUNT_BYTES) {
      try {
        ws.terminate();
      } catch {
        // 忽略慢连接强制断开异常
      }
      return;
    }
    try {
      ws.send(serialized);
    } catch {
      // 忽略单连接发送失败
    }
  }

  sendJson(ws, payload) {
    if (ws.readyState !== 1) return;
    let serialized;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return;
    }
    this.sendRaw(ws, serialized);
  }

  sendToUser(userId, payload) {
    const sockets = this.userSockets.get(userId);
    if (!sockets || sockets.size === 0) return;
    let serialized;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return;
    }
    for (const ws of sockets) {
      this.sendRaw(ws, serialized);
    }
  }

  broadcastToRoom(roomCode, payload) {
    let serialized;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return;
    }
    const memberIds = this.db.getRoomMemberIds(roomCode);
    for (const userId of memberIds) {
      const sockets = this.userSockets.get(userId);
      if (!sockets) continue;
      for (const ws of sockets) {
        this.sendRaw(ws, serialized);
      }
    }
  }

  broadcastRoomSnapshot(roomCode) {
    const snapshot = this.db.getRoomSnapshot(roomCode, this.getOnlineUserIds());
    if (!snapshot) return;
    this.broadcastToRoom(roomCode, { type: 'room_snapshot', snapshot });
  }

  closeAll() {
    this.closed = true;
    clearInterval(this.heartbeatTimer);
    for (const sockets of this.userSockets.values()) {
      for (const ws of sockets) {
        try {
          ws.close(1001, 'server_shutdown');
        } catch {
          ws.terminate();
        }
      }
    }
    this.userSockets.clear();
    this.totalConnections = 0;
    this.wss.close();
  }
}
