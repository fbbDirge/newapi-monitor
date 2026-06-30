import {
  getNewApiConfig,
  saveNewApiConfig,
  clearNewApiConfig,
  isConfigured,
  config,
} from '../config.js'

function normalizeAccessMode(mode) {
  return mode === 'personal' ? 'personal' : 'admin'
}

async function callNewApiJson({ baseUrl, token, userId, path }) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { authorization: `Bearer ${token}`, 'new-api-user': String(userId) },
  })
  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('application/json')) {
    return {
      ok: false,
      status: 502,
      body: null,
      message: '该地址未返回有效的 new-api 接口响应，请检查服务器地址是否正确',
    }
  }
  const body = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, body, message: body?.message || `HTTP ${res.status}` }
}

function normalizeSelfUser(data, fallbackUserId) {
  const user = data || {}
  return {
    id: user.id ?? fallbackUserId ?? '',
    username: user.username || user.display_name || String(user.id || fallbackUserId || ''),
    displayName: user.display_name || user.username || '',
    role: Number(user.role) || 0,
    raw: user,
  }
}

// 用一组凭证实测 new-api 连通性。管理员模式命中管理接口，个人模式只命中当前用户接口。
async function probe({ baseUrl, token, userId, accessMode = 'admin' }) {
  if (config.mock) return { ok: true, message: 'MOCK 模式，未连接真实服务' }
  try {
    const mode = normalizeAccessMode(accessMode)
    const self = await callNewApiJson({ baseUrl, token, userId, path: '/api/user/self' })
    if (!self.ok || !self.body || typeof self.body !== 'object' || self.body.success !== true) {
      return {
        ok: false,
        status: self.status === 200 ? 401 : self.status,
        message: self.body?.message || self.message || '无法读取当前用户信息，请检查令牌与用户ID',
      }
    }
    const currentUser = normalizeSelfUser(self.body.data, userId)
    if (mode === 'personal') {
      return { ok: true, message: '个人模式连接成功', user: currentUser }
    }
    const admin = await callNewApiJson({ baseUrl, token, userId, path: '/api/user/?p=1&page_size=1' })
    return {
      ok: admin.ok && admin.body && typeof admin.body === 'object' && admin.body.success === true,
      status: admin.status === 200 ? 401 : admin.status,
      message:
        admin.ok && admin.body?.success === true
          ? '管理员模式连接成功'
          : admin.body?.message || '管理员接口不可用，请确认该账号具备管理员权限，或切换为个人模式',
      user: currentUser,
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
    const { baseUrl, token, userId, accessMode, username, displayName, role } = getNewApiConfig()
    return {
      success: true,
      data: {
        baseUrl,
        userId,
        accessMode,
        username,
        displayName,
        role,
        tokenConfigured: Boolean(token),
        tokenMask: token ? `${token.slice(0, 4)}****${token.slice(-4)}` : '',
        configured: config.mock || isConfigured(),
        mock: config.mock,
      },
    }
  })

  // 登录：保存连接信息 + 实测连通，失败不落盘。
  fastify.post('/app-api/login', async (request, reply) => {
    const { baseUrl, token, userId, accessMode = 'admin', remember = true } = request.body || {}
    const mode = normalizeAccessMode(accessMode)
    if (config.mock) {
      return { success: true, data: { baseUrl: baseUrl || '', userId: userId || '', accessMode: mode, mock: true } }
    }
    if (!baseUrl || !token) {
      return reply.code(400).send({ success: false, message: '请填写服务器地址和访问令牌' })
    }
    const normalized = baseUrl.replace(/\/+$/, '')
    const result = await probe({ baseUrl: normalized, token, userId, accessMode: mode })
    if (!result.ok) {
      return reply.code(result.status || 401).send({ success: false, message: result.message })
    }
    // 验证通过才保存。remember=false 时仅当次内存生效（仍写盘，简化实现；
    // 重启容器若不希望保留，用 clear 退出即可）。
    const saved = saveNewApiConfig({
      baseUrl: normalized,
      token,
      userId: userId || result.user?.id,
      accessMode: mode,
      username: result.user?.username || '',
      displayName: result.user?.displayName || '',
      role: result.user?.role || 0,
    })
    return {
      success: true,
      data: {
        baseUrl: saved.baseUrl,
        userId: saved.userId,
        accessMode: saved.accessMode,
        username: saved.username,
        remember,
      },
    }
  })

  // 登出：清除已保存的连接配置。
  fastify.post('/app-api/logout', async () => {
    clearNewApiConfig()
    return { success: true }
  })

  // 兼容旧的「设置」页保存（token 留空则沿用）
  fastify.put('/app-api/settings', async (request, reply) => {
    const { baseUrl, token, userId, accessMode } = request.body || {}
    if (!baseUrl) {
      return reply.code(400).send({ success: false, message: 'baseUrl 不能为空' })
    }
    const current = getNewApiConfig()
    const mode = normalizeAccessMode(accessMode || current.accessMode)
    const saved = saveNewApiConfig({
      baseUrl,
      token: token || current.token,
      userId: userId ?? current.userId,
      accessMode: mode,
      username: current.username,
      displayName: current.displayName,
      role: current.role,
    })
    return {
      success: true,
      data: {
        baseUrl: saved.baseUrl,
        userId: saved.userId,
        accessMode: saved.accessMode,
        username: saved.username,
        tokenConfigured: Boolean(saved.token),
      },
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
