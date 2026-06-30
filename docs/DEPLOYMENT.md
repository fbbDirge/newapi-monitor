# 部署文档

本文档说明 new-api Monitor 的本地开发、生产构建、Docker 部署和运行时配置方式。

## 1. 环境要求

- Node.js 18 或更高版本
- npm 9 或更高版本
- Docker 20+ 和 Docker Compose v2，生产部署推荐
- 一个可访问的 new-api 实例
- new-api 管理员用户 ID 和系统访问令牌

## 2. 配置项

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `NEWAPI_BASE_URL` | 生产建议填写 | 空 | new-api 服务地址，不带末尾斜杠 |
| `NEWAPI_TOKEN` | 生产建议填写 | 空 | new-api 系统访问令牌 |
| `NEWAPI_USER_ID` | 生产建议填写 | 空 | new-api 管理员用户 ID |
| `PORT` | 否 | `3000` | 后端监听端口 |
| `HOST` | 否 | `0.0.0.0` | 后端监听地址 |
| `MOCK` | 否 | `0` | `1` 或 `true` 时使用样例数据 |
| `CORS_ORIGIN` | 否 | `http://localhost:5173` | 开发期允许的前端来源，多个值用逗号分隔 |
| `DATA_DIR` | 否 | `server/data` | 运行时配置持久化目录 |

连接配置优先级：

```text
DATA_DIR/config.json > 环境变量 > 空配置
```

也就是说，在登录页或设置面板保存过连接信息后，会优先使用 `DATA_DIR/config.json` 中的配置。

## 3. 本地开发

### 3.1 使用 MOCK 数据开发

```bash
cd server
npm install
MOCK=1 npm run dev
```

另开一个终端：

```bash
cd web
npm install
npm run dev
```

访问：

```text
http://localhost:5173
```

Vite 会把 `/app-api` 和 `/newapi` 请求代理到 `http://localhost:3000`。

### 3.2 连接真实 new-api

方式一：通过环境变量启动后端。

```bash
cd server
cp .env.example .env
# 编辑 server/.env，填入 NEWAPI_BASE_URL / NEWAPI_TOKEN / NEWAPI_USER_ID
npm run dev
```

方式二：不写环境变量，启动后在登录页填写连接信息。验证成功后，配置会保存到 `DATA_DIR/config.json`。

登录页可以选择两种模式：

- 管理员：查看全局用量，需要账号具备 new-api 管理接口权限。
- 个人用户：只查看当前账号用量，适合非管理员账号。

## 4. 生产构建

```bash
cd web
npm ci
npm run build

cd ../server
npm ci --omit=dev
NODE_ENV=production npm start
```

后端会托管 `web/dist`，访问：

```text
http://服务器IP:3000
```

## 5. Docker 部署

复制示例环境变量文件：

```bash
cp .env.example .env
```

编辑 `.env`：

```env
NEWAPI_BASE_URL=https://your-newapi.example.com
NEWAPI_TOKEN=
NEWAPI_USER_ID=1
MOCK=0
```

启动：

```bash
docker compose up -d --build
```

默认端口映射：

```text
宿主机 8080 -> 容器 3000
```

访问：

```text
http://服务器IP:8080
```

查看日志：

```bash
docker compose logs -f newapi-dashboard
```

停止：

```bash
docker compose down
```

## 6. Docker 网络注意事项

容器内必须能访问 `NEWAPI_BASE_URL`。

常见部署方式：

- new-api 在公网域名下：`NEWAPI_BASE_URL=https://api.example.com`
- new-api 在同一台服务器宿主机端口：Linux 可使用宿主机内网 IP 或 `host.docker.internal` 需额外配置
- new-api 与本项目都在 Docker Compose：建议加入同一 Docker network，并用服务名访问

同 Compose 网络示例：

```yaml
services:
  newapi-dashboard:
    environment:
      NEWAPI_BASE_URL: http://new-api:3000
    networks:
      - app-net

networks:
  app-net:
    external: true
```

## 7. 运行时配置和退出登录

- 登录页提交配置后，后端会先访问 new-api 轻量管理接口验证凭据。
- 验证成功后写入 `DATA_DIR/config.json`。
- 设置面板中的退出登录会删除该文件并清空内存配置。

如果手动清除配置：

```bash
rm -f data/config.json
docker compose restart newapi-dashboard
```

## 8. 健康检查

```bash
curl http://localhost:3000/healthz
```

返回示例：

```json
{
  "status": "ok",
  "mock": false,
  "time": "2026-01-01T00:00:00.000Z"
}
```

## 9. 安全建议

- 不要把真实 `.env`、`DATA_DIR/config.json`、系统访问令牌提交到 Git。
- 不建议把本看板直接暴露到公网。
- 生产建议加一层反向代理访问控制，例如 Basic Auth、VPN、IP 白名单或 SSO。
- 建议为本看板使用专门的 new-api 系统访问令牌，便于单独吊销。
- 如果令牌曾泄露，请立即在 new-api 中重新生成。

## 10. 常见问题

### 页面跳到登录页

说明后端当前没有有效连接配置。请填写 new-api 地址、系统访问令牌和管理员用户 ID，或设置环境变量后重启。

### 连接测试失败

优先检查：

- `NEWAPI_BASE_URL` 是否能从后端容器内访问
- 令牌是否是系统访问令牌
- 用户 ID 是否为管理员用户
- new-api 是否开启对应管理接口

### Docker 内访问不到内网地址

进入容器测试：

```bash
docker compose exec newapi-dashboard sh
wget -S -O- "$NEWAPI_BASE_URL/api/user/?p=1&page_size=1"
```

如果容器无法访问，请调整 Docker 网络或改用容器可达地址。
