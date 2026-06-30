import { getNewApiConfig, config } from '../config.js'
import { mockResponse } from '../mock.js'

/**
 * 自定义聚合接口（前缀 /app-api）。把需要后端并发/合并的逻辑放这里，
 * 避免前端发起大量串行请求。第一期提供：多用户用量汇总。
 */
export default async function dashboardRoutes(fastify) {
  // 服务端调用 new-api（透传同款鉴权），返回解析后的 JSON。
  async function callNewApi(pathWithQuery) {
    if (config.mock) {
      const m = mockResponse('GET', pathWithQuery)
      return m ?? { success: false, message: 'mock 未覆盖' }
    }
    const { baseUrl, token, userId } = getNewApiConfig()
    if (!baseUrl) throw new Error('未配置 new-api 地址')
    const res = await fetch(`${baseUrl}${pathWithQuery}`, {
      headers: { authorization: `Bearer ${token}`, 'new-api-user': String(userId) },
    })
    return res.json()
  }

  function unwrapNewApi(body, label, fallback) {
    if (!body || typeof body !== 'object') {
      throw new Error(`${label}接口未返回有效数据`)
    }
    if (body.success === false) {
      throw new Error(body.message || `${label}接口返回失败`)
    }
    return body.data ?? fallback
  }

  // 看板汇总：一次性返回 KPI(stat) + 按天数据 + 按用户聚合，减少前端往返。
  // 注意：new-api 的 /api/data 不带时间范围会返回空，这里兜底默认近 7 天。
  fastify.get('/app-api/dashboard/summary', async (request, reply) => {
    const q = request.query || {}
    const cfg = getNewApiConfig()
    const personal = cfg.accessMode === 'personal'
    const username = personal ? cfg.username : q.username
    if (personal && !username) {
      return reply.code(401).send({ success: false, message: '个人模式缺少当前用户信息，请重新登录' })
    }
    const now = Math.floor(Date.now() / 1000)
    const end = Number(q.end_timestamp) || now
    const start = Number(q.start_timestamp) || now - 7 * 86400

    // stat 支持 username/model 维度筛选；个人模式必须走 new-api 的 self 接口。
    const statParams = new URLSearchParams({ start_timestamp: start, end_timestamp: end })
    if (!personal && username) statParams.set('username', username)
    if (q.model_name) statParams.set('model_name', q.model_name)

    // /api/data 按天×模型聚合（管理员可带 username，个人走 /self）
    const dataParams = new URLSearchParams({ start_timestamp: start, end_timestamp: end })
    if (!personal && username) dataParams.set('username', username)

    // /api/data/users 按用户聚合（仅时间范围）
    const userParams = new URLSearchParams({ start_timestamp: start, end_timestamp: end })

    try {
      const [stat, daily, byUser] = personal
        ? await Promise.all([
            callNewApi(`/api/log/self/stat?${statParams}`),
            callNewApi(`/api/data/self?${dataParams}`),
            Promise.resolve(null),
          ])
        : await Promise.all([
            callNewApi(`/api/log/stat?${statParams}`),
            callNewApi(`/api/data/?${dataParams}`),
            callNewApi(`/api/data/users?${userParams}`),
          ])
      const statData = unwrapNewApi(stat, '统计', null)
      const dailyRows = unwrapNewApi(daily, '趋势', [])
      const byUserRows = personal ? [] : unwrapNewApi(byUser, '用户聚合', [])
      const personalQuota = dailyRows.reduce((s, r) => s + (Number(r.quota) || 0), 0)
      const personalUserRows = personal
        ? [{
            username,
            quota: personalQuota,
            token_used: dailyRows.reduce((s, r) => s + (Number(r.token_used) || 0), 0),
            count: dailyRows.reduce((s, r) => s + (Number(r.count) || 0), 0),
          }]
        : byUserRows
      return {
        success: true,
        data: {
          stat: personal && statData ? { ...statData, quota: personalQuota } : statData,
          daily: dailyRows,
          byUser: personalUserRows,
        },
      }
    } catch (err) {
      return reply.code(502).send({ success: false, message: err.message })
    }
  })
}
