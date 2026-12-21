import { WebSocketServer } from 'ws';

/** WebSocket 实时广播中心：按 userId 管理多连接，支持房间推送与心跳检测 */
export class WsHub {
  constructor(db) {
    this.db = db;
    this.wss = new WebSocketServer({ noServer: true });
    this.userSockets = new Map();
    this.aliveMap = new WeakMap();

    this.heartbeatTimer = setInterval(() => {
      for (const sockets of this.userSockets.values()) {
        for (const ws of sockets) {
          if (this.aliveMap.get(ws) === false) {
            ws.terminate();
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
    }, 35_000);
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
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (urlObj.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    const token = urlObj.searchParams.get('token') || '';
    const user = this.db.getUserByToken(token);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.registerSocket(user.id, ws);
    });
  }

  registerSocket(userId, ws) {
    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(ws);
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
      const sockets = this.userSockets.get(userId);
      if (sockets) {
        sockets.delete(ws);
        if (sockets.size === 0) this.userSockets.delete(userId);
      }
      if (this.closed) return;
      const roomCode = this.db.getUserRoomCode(userId);
      if (roomCode) this.broadcastRoomSnapshot(roomCode);
    });

    ws.on('error', () => {
      // 错误由 close 事件统一清理
    });

    const roomCode = this.db.getUserRoomCode(userId);
    if (roomCode) {
      this.broadcastRoomSnapshot(roomCode);
    } else {
      this.sendJson(ws, { type: 'connected', serverTime: Date.now() });
    }
  }

  sendJson(ws, payload) {
    if (ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // 忽略单连接发送失败
    }
  }

  sendToUser(userId, payload) {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return;
    for (const ws of sockets) {
      this.sendJson(ws, payload);
    }
  }

  broadcastToRoom(roomCode, payload) {
    const memberIds = this.db.getRoomMemberIds(roomCode);
    for (const userId of memberIds) {
      this.sendToUser(userId, payload);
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
    this.wss.close();
  }
}
