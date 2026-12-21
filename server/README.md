# 轻学伴多人共学服务端

基于 **Node.js 22+（内置 `node:sqlite`）+ WebSocket（`ws`）** 的超轻量独立后端，无 C++ 原生编译依赖，1 核 2G 学生云服务器或家用电脑即可承载数百人同时自习。

> 本服务完全可选。未开启「多人共学模式」或断网时，「轻学伴」App 仍 100% 保持单人离线可用。

---

## 一、本机 / 局域网快速联调（免费）

1. 确保电脑已安装 Node.js `>= 22.5.0`。
2. 在本目录执行：

```powershell
cd "d:\AI智能体\软件\轻学伴\server"
npm.cmd install
npm.cmd start
```

3. 终端会自动打印本机全部局域网地址，例如：
   `http://192.168.1.100:3780`
4. 确保手机与电脑连在同一 Wi-Fi，在 App 中打开 **「我的 → 多人共学模式」**，切到 **「共学」** 页填入上述地址，点「测试连接」通过后输入昵称即可建队 / 6 位邀请码加队。

---

## 二、国内云服务器一键部署（阿里云 / 腾讯云 / 华为云）

### 方式 A：Docker Compose（推荐）

```bash
git clone https://github.com/ysh-304/qing-xueban.git
cd qing-xueban/server
docker compose up -d --build
```

查看日志：

```bash
docker compose logs -f
```

数据库保存在 `./data/qingxueban.db`，备份时直接拷贝 `data/` 目录即可。

### 方式 B：直接运行 Node.js 22+

```bash
cd qing-xueban/server
npm install --omit=dev
PORT=3780 DB_PATH=./data/qingxueban.db node src/index.mjs
```

可配合 `pm2` 或 `systemd` 常驻后台：

```bash
npm i -g pm2
pm2 start src/index.mjs --name qxb-server
pm2 save
```

---

## 三、防火墙与 Nginx HTTPS/WSS 反向代理

- **临时纯 IP 访问（小范围熟人测试）**：在云服务器安全组放行 TCP `3780` 端口，App 内直接填 `http://你的服务器IP:3780`（Android 已放行局域网/自建 HTTP 流量）。
- **域名 HTTPS/WSS 生产访问（推荐）**：将域名解析到服务器并配置证书后，使用以下 Nginx 模板：

```nginx
server {
    listen 443 ssl http2;
    server_name qxb.example.com;

    ssl_certificate     /etc/letsencrypt/live/qxb.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/qxb.example.com/privkey.pem;

    location /ws {
        proxy_pass http://127.0.0.1:3780;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 120s;
    }

    location / {
        proxy_pass http://127.0.0.1:3780;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

配置完成后，在 App 内填 `https://qxb.example.com` 即可自动走加密 `HTTPS + WSS`。

---

## 四、环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `HOST` | `0.0.0.0` | 监听网卡 |
| `PORT` | `3780` | 服务端口 |
| `DB_PATH` | `./data/qingxueban.db` | SQLite 数据文件路径 |

## 五、接口测试

```powershell
npm.cmd test
```
