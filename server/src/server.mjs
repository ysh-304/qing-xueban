import http from 'node:http';
import { MultiplayerDb } from './db.mjs';
import { WsHub } from './wsHub.mjs';
import { createHttpHandler } from './httpRouter.mjs';

/** 创建并编排轻学伴多人共学服务实例 */
export function createMultiplayerServer({
  host = '0.0.0.0',
  port = 3780,
  dbPath = './data/qingxueban.db',
} = {}) {
  const db = new MultiplayerDb(dbPath);
  const hub = new WsHub(db);
  const server = http.createServer(createHttpHandler(db, hub));

  server.on('upgrade', (req, socket, head) => {
    hub.handleUpgrade(req, socket, head);
  });

  return {
    server,
    db,
    hub,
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
      hub.closeAll();
      await new Promise((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}
