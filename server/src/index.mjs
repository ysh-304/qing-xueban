import os from 'node:os';
import path from 'node:path';
import { createMultiplayerServer } from './server.mjs';

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3780);
const dbPath = path.resolve(process.env.DB_PATH || './data/qingxueban.db');

const app = createMultiplayerServer({ host, port, dbPath });

function listLanUrls(listenPort) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${listenPort}`);
      }
    }
  }
  return urls;
}

const started = await app.start();
console.log('========================================');
console.log('轻学伴多人共学服务端已启动');
console.log(`本机访问：http://127.0.0.1:${started.port}`);
for (const url of listLanUrls(started.port)) {
  console.log(`局域网手机填写：${url}`);
}
console.log(`数据库文件：${dbPath}`);
console.log('========================================');

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\n收到 ${signal}，正在安全关闭服务...`);
  await app.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
