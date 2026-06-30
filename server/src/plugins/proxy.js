import { getNewApiConfig, config } from '../config.js'
import { mockResponse } from '../mock.js'

/**
 * 反向代理插件：把前端的 /newapi/* 请求透传到真实的 new-api 服务，
 * 并在服务端注入鉴权头（Authorization + New-Api-User），令牌不暴露给浏览器。
 *
 * 用 Node 原生 fetch 转发而非固定 upstream 的代理库，因为 baseUrl 允许在
 * 运行时通过「设置」页修改，需要每次请求时动态读取。
 */
export default async function proxyPlugin(fastify) {
  const PREFIX = '/newapi'

  fastify.all(`${PREFIX}/*`, async (request, reply) => {
    const upstreamPath = request.url.slice(PREFIX.length) // 保留 /api/... 与 query

    // MOCK 模式：不连真实服务，直接返回构造的样例数据，供前端独立开发。
    if (config.mock) {
      const mock = mockResponse(request.method, upstreamPath)
      if (mock) return reply.code(200).send(mock)
      return reply.code(404).send({ success: false, message: `mock 未覆盖该接口: ${upstreamPath}` })
    }

    const cfg = getNewApiConfig()
    const { baseUrl, token, userId, accessMode, username } = cfg
    if (!baseUrl) {
      return reply.code(503).send({
        success: false,
        message: 'new-api 连接地址未配置，请在「设置」页填写或设置 NEWAPI_BASE_URL 环境变量。',
      })
    }

    const url = new URL(upstreamPath, 'http://newapi.local')
    if (
      url.pathname === '/api/user/token' ||
      url.pathname === '/api/token/batch/keys' ||
      /^\/api\/token\/\d+\/key$/.test(url.pathname)
    ) {
      return reply.code(403).send({ success: false, message: '该令牌相关接口不会通过监控面板代理访问' })
    }
    if (accessMode === 'personal') {
      if (!username) {
        return reply.code(401).send({ success: false, message: '个人模式缺少当前用户信息，请重新登录' })
      }
      if (url.pathname === '/api/user/' || url.pathname === '/api/user/search' || /^\/api\/user\/\d+$/.test(url.pathname)) {
        return reply.code(403).send({ success: false, message: '个人模式不允许访问用户管理接口' })
      }
      if (url.pathname === '/api/data/users') {
        return reply.code(403).send({ success: false, message: '个人模式不允许访问全用户聚合接口' })
      }
      if (url.pathname === '/api/log/' || url.pathname === '/api/log') {
        url.pathname = '/api/log/self'
        url.searchParams.delete('username')
      } else if (url.pathname === '/api/log/stat') {
        url.pathname = '/api/log/self/stat'
        url.searchParams.delete('username')
      } else if (url.pathname === '/api/data/' || url.pathname === '/api/data') {
        url.pathname = '/api/data/self'
        url.searchParams.delete('username')
      }
    }

    const target = `${baseUrl}${url.pathname}${url.search}`

    // 透传原始请求头，但剥离 hop-by-hop 与 host，再覆盖鉴权头。
    const headers = {}
    for (const [k, v] of Object.entries(request.headers)) {
      const key = k.toLowerCase()
      if (['host', 'connection', 'content-length', 'accept-encoding'].includes(key)) continue
      if (typeof v !== 'undefined') headers[key] = Array.isArray(v) ? v.join(',') : v
    }
    if (token) headers['authorization'] = `Bearer ${token}`
    if (userId) headers['new-api-user'] = String(userId)

    const init = { method: request.method, headers, redirect: 'manual' }
    if (!['GET', 'HEAD'].includes(request.method) && request.body != null) {
      init.body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body)
      if (!headers['content-type']) headers['content-type'] = 'application/json'
    }

    try {
      const upstream = await fetch(target, init)
      const text = await upstream.text()
      reply.code(upstream.status)
      const ct = upstream.headers.get('content-type')
      if (ct) reply.header('content-type', ct)
      return reply.send(text)
    } catch (err) {
      request.log.error({ err, target }, '代理转发到 new-api 失败')
      return reply.code(502).send({
        success: false,
        message: `无法连接 new-api（${baseUrl}）：${err.message}`,
      })
    }
  })
}
