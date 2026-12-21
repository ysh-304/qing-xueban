import os from 'node:os';
import path from 'node:path';
import { createMultiplayerServer } from './server.mjs';

function parseListenPort(raw) {
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  return 3780;
}

const host = process.env.HOST || '0.0.0.0';
const port = parseListenPort(process.env.PORT);
const dbPath = path.resolve(process.env.DB_PATH || './data/qingxueban.db');
const maxRoomsRaw = Number(process.env.MAX_ROOMS);
const maxRooms = Number.isInteger(maxRoomsRaw) && maxRoomsRaw > 0 ? maxRoomsRaw : 500;
const maxConnRaw = Number(process.env.MAX_CONNECTIONS);
const maxConnections = Number.isInteger(maxConnRaw) && maxConnRaw > 0 ? maxConnRaw : 1000;
const accessKey = (process.env.ACCESS_KEY || '').trim();

const app = createMultiplayerServer({
  host,
  port,
  dbPath,
  maxRooms,
  maxConnections,
  accessKey,
  rateLimit: true,
});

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
console.log(`接入暗号：${accessKey ? '已启用' : '未启用（开放免配）'}`);
console.log('========================================');

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\n收到 ${signal}，正在安全关闭服务...`);
  try {
    await app.close();
  } catch (err) {
    console.error('关闭服务异常：', err);
  }
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => {
  console.error('[未处理的 Promise 异常]', err);
});
process.on('uncaughtException', (err) => {
  console.error('[未捕获异常]', err);
});
