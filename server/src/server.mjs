import http from 'node:http';
import { MultiplayerDb } from './db.mjs';
import { WsHub } from './wsHub.mjs';
import { createHttpHandler } from './httpRouter.mjs';
import { IpRateLimiter } from './rateLimit.mjs';

/** 创建并编排轻学伴多人共学服务实例 */
export function createMultiplayerServer({
  host = '0.0.0.0',
  port = 3780,
  dbPath = './data/qingxueban.db',
  maxRooms = 500,
  maxConnections = 1000,
  accessKey = process.env.ACCESS_KEY || '',
  trustProxy = process.env.TRUST_PROXY === '1',
  rateLimit = undefined,
  unlockCooldownMs = undefined,
} = {}) {
  const db = new MultiplayerDb(dbPath, { maxRooms, unlockCooldownMs });
  const hub = new WsHub(db, { maxConnections });
  const limiterEnabled = rateLimit !== undefined ? Boolean(rateLimit) : dbPath !== ':memory:';
  const rateLimiter = new IpRateLimiter({
    enabled: limiterEnabled,
    trustProxy,
    ...(typeof rateLimit === 'object' && rateLimit ? { rules: rateLimit.rules } : {}),
  });
  const server = http.createServer(createHttpHandler(db, hub, { accessKey, rateLimiter }));

  server.on('upgrade', (req, socket, head) => {
    hub.handleUpgrade(req, socket, head);
  });

  server.on('clientError', (_err, socket) => {
    try {
      if (socket.writable) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  return {
    server,
    db,
    hub,
    rateLimiter,
    async start() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      return { host, port: actualPort };
    },
    async close() {
      rateLimiter.close();
      hub.closeAll();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}
