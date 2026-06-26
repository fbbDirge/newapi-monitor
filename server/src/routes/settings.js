import {
  getNewApiConfig,
  saveNewApiConfig,
  clearNewApiConfig,
  isConfigured,
  config,
} from '../config.js'

// 用一组凭证实测 new-api 连通性（命中一个轻量管理接口）。
async function probe({ baseUrl, token, userId }) {
  if (config.mock) return { ok: true, message: 'MOCK 模式，未连接真实服务' }
  try {
    const res = await fetch(`${baseUrl}/api/user/?p=1&page_size=1`, {
      headers: { authorization: `Bearer ${token}`, 'new-api-user': String(userId) },
    })
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        status: 502,
        message: '该地址未返回有效的 new-api 接口响应，请检查服务器地址是否正确',
      }
    }
    const body = await res.json().catch(() => null)
    // 必须是 new-api 风格的 {success,...} 响应才认定为有效
    if (res.ok && body && typeof body === 'object' && body.success === true) {
      return { ok: true, message: '连接成功' }
    }
    return {
      ok: false,
      status: res.status === 200 ? 401 : res.status,
      message: (body && body.message) || `连接失败（HTTP ${res.status}），请检查令牌与用户ID`,
    }
  } catch (err) {
    return { ok: false, status: 502, message: `无法连接：${err.message}` }
  }
}

/**
 * 连接配置 / 登录态接口（自定义，非透传）。前缀 /app-api。
 * GET 不返回完整 token，只返回是否已配置 + 掩码。
 */
export default async function settingsRoutes(fastify) {
  // 当前登录态 / 配置状态
  fastify.get('/app-api/settings', async () => {
    const { baseUrl, token, userId } = getNewApiConfig()
    return {
      success: true,
      data: {
        baseUrl,
        userId,
        tokenConfigured: Boolean(token),
        tokenMask: token ? `${token.slice(0, 4)}****${token.slice(-4)}` : '',
        configured: config.mock || isConfigured(),
        mock: config.mock,
      },
    }
  })

  // 登录：保存连接信息 + 实测连通，失败不落盘。
  fastify.post('/app-api/login', async (request, reply) => {
    const { baseUrl, token, userId, remember = true } = request.body || {}
    if (config.mock) {
      return { success: true, data: { baseUrl: baseUrl || '', userId: userId || '', mock: true } }
    }
    if (!baseUrl || !token) {
      return reply.code(400).send({ success: false, message: '请填写服务器地址和访问令牌' })
    }
    const normalized = baseUrl.replace(/\/+$/, '')
    const result = await probe({ baseUrl: normalized, token, userId })
    if (!result.ok) {
      return reply.code(result.status || 401).send({ success: false, message: result.message })
    }
    // 验证通过才保存。remember=false 时仅当次内存生效（仍写盘，简化实现；
    // 重启容器若不希望保留，用 clear 退出即可）。
    const saved = saveNewApiConfig({ baseUrl: normalized, token, userId })
    return {
      success: true,
      data: { baseUrl: saved.baseUrl, userId: saved.userId, remember },
    }
  })

  // 登出：清除已保存的连接配置。
  fastify.post('/app-api/logout', async () => {
    clearNewApiConfig()
    return { success: true }
  })

  // 兼容旧的「设置」页保存（token 留空则沿用）
  fastify.put('/app-api/settings', async (request, reply) => {
    const { baseUrl, token, userId } = request.body || {}
    if (!baseUrl) {
      return reply.code(400).send({ success: false, message: 'baseUrl 不能为空' })
    }
    const current = getNewApiConfig()
    const saved = saveNewApiConfig({
      baseUrl,
      token: token || current.token,
      userId: userId ?? current.userId,
    })
    return {
      success: true,
      data: { baseUrl: saved.baseUrl, userId: saved.userId, tokenConfigured: Boolean(saved.token) },
    }
  })

  // 连通性测试（用当前已保存配置）
  fastify.get('/app-api/test-connection', async (request, reply) => {
    if (config.mock) return { success: true, message: 'MOCK 模式，未连接真实服务' }
    const cfg = getNewApiConfig()
    if (!cfg.baseUrl) return reply.code(400).send({ success: false, message: '未配置 baseUrl' })
    const result = await probe(cfg)
    if (result.ok) return { success: true, message: result.message }
    return reply.code(result.status || 502).send({ success: false, message: result.message })
  })
}
