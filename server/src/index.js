import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import fastifyCors from '@fastify/cors'
import { existsSync } from 'node:fs'
import { config } from './config.js'
import proxyPlugin from './plugins/proxy.js'
import healthRoutes from './routes/health.js'
import settingsRoutes from './routes/settings.js'
import dashboardRoutes from './routes/dashboard.js'
import keyRoutes from './routes/keys.js'

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
    transport: process.env.NODE_ENV === 'production' ? undefined : { target: 'pino-pretty' },
  },
  // new-api 部分接口体积较大（日志/数据），放宽 body 限制
  bodyLimit: 10 * 1024 * 1024,
})

// 开发期跨域：vite dev(5173) 直连后端(3000)。生产同源无需。
await app.register(fastifyCors, {
  origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
  credentials: true,
})

// 自定义接口 + 健康检查
await app.register(healthRoutes)
await app.register(settingsRoutes)
await app.register(dashboardRoutes)
await app.register(keyRoutes)

// 反向代理 /newapi/* → new-api
await app.register(proxyPlugin)

// 生产：托管前端打包产物，SPA fallback
if (existsSync(config.webDist)) {
  await app.register(fastifyStatic, { root: config.webDist, prefix: '/' })
  app.setNotFoundHandler((request, reply) => {
    // 非 API 路径回退到 index.html，交给前端路由
    if (request.raw.url.startsWith('/newapi') || request.raw.url.startsWith('/app-api')) {
      return reply.code(404).send({ success: false, message: 'Not Found' })
    }
    return reply.sendFile('index.html')
  })
} else {
  app.log.warn(`前端产物目录不存在（${config.webDist}），仅以 API 模式运行。dev 模式请用 vite。`)
}

try {
  await app.listen({ port: config.port, host: config.host })
  app.log.info(`服务已启动 http://${config.host}:${config.port}  mock=${config.mock}`)
} catch (err) {
  app.log.error(err)
  process.exit(1)
}
