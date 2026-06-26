import { config } from '../config.js'

/** 健康检查 + 运行时状态。 */
export default async function healthRoutes(fastify) {
  fastify.get('/healthz', async () => ({
    status: 'ok',
    mock: config.mock,
    time: new Date().toISOString(),
  }))
}
