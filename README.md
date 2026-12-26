# new-api Monitor

面向 [new-api](https://github.com/QuantumNous/new-api) 管理接口的用量监控看板。项目用 Node 后端代理 new-api 管理接口，前端只访问本项目后端，避免把系统访问令牌暴露给浏览器。

## 功能概览

- 用量总览：累计消耗、区间消耗、请求数、Token、活跃用户、RPM/TPM。
- 多维筛选：时间范围、用户名、模型名，支持筛选摘要和一键清空。
- 图表分析：用量趋势、模型消耗分布、用户用量排行、模型调用占比。
- Key 排名：查看 Key 余额、累计消耗、状态、分组和所属用户；配置数据库后支持全部用户 Key。
- 调用明细：最近调用、全部调用记录弹窗、用户/模型/渠道/令牌筛选。
- 风险观察：高消耗、慢响应、首字慢、大 Token 调用提示。
- 连接管理：登录页或设置面板填写 new-api 地址、系统访问令牌、管理员用户 ID。
- 登录模式：支持管理员模式查看全局，也支持个人用户模式只查看当前账号用量。
- MOCK 模式：无真实 new-api 环境时可用样例数据开发和预览。

## 快速开始

本地预览样例数据：

```bash
cd server
npm install
MOCK=1 npm run dev

cd ../web
npm install
npm run dev
```

打开 `http://localhost:5173`。

Docker 部署：

```bash
cp .env.example .env
# 编辑 .env，填入 NEWAPI_BASE_URL / NEWAPI_TOKEN / NEWAPI_USER_ID
docker compose up -d --build
```

访问 `http://服务器IP:8080`。

## 文档

- [部署文档](docs/DEPLOYMENT.md)
- [技术架构](docs/ARCHITECTURE.md)

## 安全说明

- 不要提交 `.env`、`data/`、`server/data/` 或任何真实系统访问令牌。
- 运行时保存的连接配置位于 `DATA_DIR/config.json`，已被 `.gitignore` 排除。
- 建议把看板部署在内网、VPN 或带访问控制的反向代理后面。
- 如果系统访问令牌曾经出现在聊天、日志或仓库历史中，请在 new-api 中重新生成令牌。

## 项目结构

```text
.
├─ server/                 # Fastify 后端：代理、聚合接口、运行时配置
├─ web/                    # Vue 3 + Vite 前端
├─ docs/                   # 部署和架构文档
├─ Dockerfile              # 多阶段构建镜像
├─ docker-compose.yml      # 单容器部署编排
├─ .env.example            # Docker 部署环境变量示例
└─ README.md
```
