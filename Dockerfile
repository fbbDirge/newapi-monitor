# 多阶段构建：前端 build → 后端托管静态产物

# --- 阶段 1：构建前端 ---
FROM node:18-alpine AS web-builder
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- 阶段 2：运行时（后端 + 前端产物）---
FROM node:18-alpine AS runtime
WORKDIR /app

# Hermes 绑定映射通过受限 SSH 强制命令读取，不向容器授予数据库权限。
RUN apk add --no-cache openssh-client

# 仅装生产依赖
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev

# 后端源码
COPY server/ ./server/
# 前端打包产物放到 server 期望的 ../web/dist
COPY --from=web-builder /web/dist ./web/dist

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data
EXPOSE 3000

# 运行时配置持久化目录
VOLUME ["/app/data"]

WORKDIR /app/server
CMD ["node", "src/index.js"]
