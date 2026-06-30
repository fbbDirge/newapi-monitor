# 技术架构

new-api Monitor 是一个前后端分离、生产同源部署的监控看板。前端负责数据展示和交互，后端负责鉴权代理、运行时配置和部分聚合接口。

## 1. 总体架构

```mermaid
flowchart LR
  User["Browser"] --> Web["Vue 3 SPA"]
  Web --> AppApi["/app-api<br/>Fastify 自定义接口"]
  Web --> Proxy["/newapi<br/>Fastify 代理"]
  AppApi --> NewAPI["new-api 管理接口"]
  Proxy --> NewAPI
  AppApi --> Config["DATA_DIR/config.json"]
```

核心原则：

- 浏览器不直接访问 new-api。
- 浏览器不保存完整系统访问令牌。
- 后端统一注入 `Authorization` 和 `New-Api-User` 请求头。
- 生产环境由 Fastify 同源托管前端静态文件和 API。

## 2. 模块划分

### 2.1 前端 `web/`

技术栈：

- Vue 3
- Vite
- Vue Router
- Pinia
- ECharts
- Axios

主要目录：

```text
web/src
├─ api/             # Axios 实例和接口封装
├─ components/      # 图表、日期选择、用户筛选、设置面板等组件
├─ stores/          # 连接配置、全局筛选、主题、用户映射
├─ styles/          # 全局样式和主题变量
├─ utils/           # 时间和配额换算工具
└─ views/           # 登录页和看板页
```

主要职责：

- 登录页收集 new-api 连接信息。
- 登录页支持管理员模式和个人用户模式；个人模式会锁定当前用户。
- 看板页展示 KPI、趋势、分布、排行、风险调用和日志。
- 通过 Pinia 保存当前筛选和连接状态。
- 用 ECharts 渲染趋势、饼图、横向条形图。
- 在前端做用户展示名归一和筛选摘要展示。

### 2.2 后端 `server/`

技术栈：

- Node.js 18+
- Fastify
- @fastify/cors
- @fastify/static
- dotenv

主要目录：

```text
server/src
├─ index.js              # Fastify 启动、路由注册、静态托管
├─ config.js             # 环境变量、运行时配置读写
├─ mock.js               # MOCK 样例数据
├─ plugins/proxy.js      # /newapi/* 代理到 new-api
└─ routes/
   ├─ health.js          # 健康检查
   ├─ settings.js        # 登录、设置、退出、连接测试
   └─ dashboard.js       # 看板聚合接口
```

主要职责：

- 从环境变量或 `DATA_DIR/config.json` 读取 new-api 连接信息。
- 登录时验证 new-api 凭据，验证成功才保存。
- 对 `/newapi/*` 请求进行服务端代理和鉴权头注入。
- 提供 `/app-api/dashboard/summary` 聚合接口，减少前端请求次数。
- 生产模式托管 `web/dist` 并提供 SPA fallback。

## 3. 请求链路

### 3.1 登录和连接验证

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Fastify
  participant N as new-api
  B->>S: POST /app-api/login
  S->>N: GET /api/user/?p=1&page_size=1
  N-->>S: new-api JSON
  S->>S: 保存 DATA_DIR/config.json
  S-->>B: configured=true
```

后端只在验证通过后保存连接配置。`GET /app-api/settings` 不返回完整令牌，只返回是否已配置和掩码。

登录模式：

- 管理员模式：验证 `/api/user/self` 和 `/api/user/?p=1&page_size=1`，用于确认账号具备管理接口权限。
- 个人用户模式：只验证 `/api/user/self`，保存当前 `username`，看板和代理层都会强制按该用户过滤。

### 3.2 看板汇总

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Fastify
  participant N as new-api
  B->>S: GET /app-api/dashboard/summary
  par 并发请求
    S->>N: GET /api/log/stat
    S->>N: GET /api/data/
    S->>N: GET /api/data/users
  end
  N-->>S: stat / daily / byUser
  S-->>B: 聚合后的 summary
```

聚合接口让前端一次获取 KPI、趋势数据和用户排行基础数据。

### 3.3 日志明细

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Fastify
  participant N as new-api
  B->>S: GET /newapi/api/log/
  S->>N: GET /api/log/ + 鉴权头
  N-->>S: 日志分页
  S-->>B: 原样返回
```

日志明细保持 new-api 原始分页结构，前端负责展示、风险评分和本地 UI 状态。

## 4. 数据处理规则

### 4.1 配额换算

默认按 new-api 常见规则：

```text
500000 quota = 1 货币单位
```

前端换算常量位于：

```text
web/src/utils/quota.js
```

如果 new-api 实例修改过配额倍率，需要同步调整 `QUOTA_PER_UNIT`。

### 4.2 用户名映射

new-api 历史数据可能同时出现 `username` 和 `display_name`。前端用户 store 会做保守映射：

- display_name 唯一且不与其他 username 冲突时，允许映射为 username。
- display_name 有歧义时保留原值，避免把两个人合并成一个人。

### 4.3 响应时间

日志中的时间字段处理：

- `use_time`：总用时，真实 new-api 返回通常是秒。
- `other.frt`：首字/首包时间，通常是毫秒。

前端会兼容异常大值：

- `use_time > 300` 时按毫秒兜底换算。
- `frt > 60` 时按毫秒换算。

### 4.4 风险评分

高风险模块扫描当前筛选下最近日志，按以下信号打分：

- 高消耗
- 慢响应
- 首字慢
- 大 Token

阈值集中在 `DashboardView.vue` 的 `RISK_LIMIT`，可按实际业务调整。

## 5. 安全边界

### 5.1 浏览器侧

浏览器只知道：

- 当前配置是否有效
- new-api baseUrl
- 用户 ID
- token 掩码

浏览器不知道完整系统访问令牌。

个人用户模式下，后端会拒绝全用户接口，并强制给日志、统计、数据接口注入当前用户名，避免通过前端手工改参数查看其他用户。

### 5.2 服务端侧

服务端可从两处读取敏感配置：

- 环境变量
- `DATA_DIR/config.json`

这两类内容都不应提交到 Git。

### 5.3 Git 提交范围

应提交：

- 源码
- `package-lock.json`
- Dockerfile 和 compose 模板
- `.env.example`
- 文档

不应提交：

- `.env`
- `server/data/`
- `data/`
- `web/dist/`
- `node_modules/`
- 本地截图、临时文件、IDE 本地配置

## 6. 部署形态

### 6.1 开发模式

```text
Browser -> Vite dev server :5173 -> Fastify :3000 -> new-api
```

Vite 通过 dev proxy 转发 `/app-api` 和 `/newapi`。

### 6.2 生产模式

```text
Browser -> Fastify :3000 -> new-api
```

Fastify 同时提供：

- Vue 静态资源
- `/app-api/*`
- `/newapi/*`

### 6.3 Docker 模式

Dockerfile 使用多阶段构建：

1. `web-builder`：安装前端依赖并执行 `npm run build`
2. `runtime`：安装后端生产依赖，复制后端源码和前端产物

运行时只有 Node、后端源码、前端静态产物和生产依赖。

## 7. 可扩展方向

- 增加访问控制中间件，支持 Basic Auth 或 SSO。
- 增加服务端缓存，降低日志和统计接口压力。
- 增加更细的异常规则，例如错误率、渠道失败率、用户预算告警。
- 增加导出能力，例如 CSV 或日报。
- 将 `RISK_LIMIT` 做成运行时可配置项。
