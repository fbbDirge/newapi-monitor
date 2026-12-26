import { config, getNewApiConfig, isConfigured } from '../config.js'
import { mockResponse } from '../mock.js'
import { getKeyDbConfig, queryAllKeyRows } from '../services/keyDatabase.js'
import { enrichRowsWithHermes } from '../services/hermesPlatforms.js'

function normalizePage(query = {}) {
  const page = Math.max(1, Number(query.p || query.page || 1) || 1)
  const pageSize = Math.min(500, Math.max(1, Number(query.page_size || query.pageSize || 100) || 100))
  return { page, pageSize }
}

function withOwner(row, cfg) {
  return {
    ...row,
    owner_user_id: Number(row.owner_user_id ?? row.user_id ?? cfg.userId) || 0,
    owner_username: row.owner_username || cfg.username || '',
    owner_display_name: row.owner_display_name || cfg.displayName || '',
    owner_role: Number(row.owner_role ?? cfg.role) || 0,
  }
}

async function callCurrentUserTokens(query = {}) {
  const cfg = getNewApiConfig()
  const { page, pageSize } = normalizePage(query)
  const params = new URLSearchParams({ p: page, page_size: pageSize })
  const res = await fetch(`${cfg.baseUrl}/api/token/?${params}`, {
    headers: { authorization: `Bearer ${cfg.token}`, 'new-api-user': String(cfg.userId) },
  })
  const body = await res.json()
  if (!res.ok || body?.success === false) {
    throw new Error(body?.message || `HTTP ${res.status}`)
  }
  const data = body?.data || {}
  const items = Array.isArray(data.items) ? data.items.map((row) => withOwner(row, cfg)) : []
  return {
    items,
    total: Number(data.total) || items.length,
    page,
    page_size: pageSize,
  }
}

export default async function keyRoutes(fastify) {
  fastify.get('/app-api/keys', async (request, reply) => {
    const cfg = getNewApiConfig()
    const db = getKeyDbConfig()
    const adminCanReadAll = cfg.accessMode === 'admin' && Number(cfg.role) >= 10

    if (config.mock) {
      const { page, pageSize } = normalizePage(request.query)
      const mock = mockResponse('GET', `/api/token/?p=${page}&page_size=${pageSize}`)?.data || {}
      const items = (mock.items || []).map((row, index) => ({
        ...withOwner(row, cfg),
        owner_user_id: (index % 6) + 1,
        owner_username: ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'][index % 6],
      }))
      return {
        success: true,
        data: {
          items,
          total: mock.total || items.length,
          page,
          page_size: pageSize,
          source: 'mock',
          scope: 'all',
          dbConfigured: true,
        },
      }
    }

    if (!isConfigured()) {
      return reply.code(401).send({ success: false, message: 'new-api 尚未登录配置' })
    }

    if (adminCanReadAll && db.configured) {
      try {
        const data = await queryAllKeyRows(request.query)
        const enriched = await enrichRowsWithHermes(data.items, {
          refresh: request.query?.refresh === '1',
        })
        return {
          success: true,
          data: {
            ...data,
            ...enriched,
            source: 'database',
            scope: 'all',
            dbConfigured: true,
          },
        }
      } catch (err) {
        request.log.warn({ err }, '查询全部用户 Key 失败，回退到当前账号 Key')
        try {
          const data = await callCurrentUserTokens(request.query)
          const enriched = await enrichRowsWithHermes(data.items)
          return {
            success: true,
            data: {
              ...data,
              ...enriched,
              source: 'newapi-token-api',
              scope: 'current',
              dbConfigured: true,
              warning: `数据库查询失败：${err.message}；当前仅显示登录账号 Key`,
            },
          }
        } catch (fallbackErr) {
          return reply.code(502).send({ success: false, message: fallbackErr.message || err.message })
        }
      }
    }

    try {
      const data = await callCurrentUserTokens(request.query)
      const enriched = await enrichRowsWithHermes(data.items)
      return {
        success: true,
        data: {
          ...data,
          ...enriched,
          source: 'newapi-token-api',
          scope: 'current',
          dbConfigured: db.configured,
          warning: adminCanReadAll
            ? '未配置 NEWAPI_DB_DSN，当前仅显示登录账号 Key；配置数据库后可查看全部用户 Key'
            : '当前不是管理员全站数据库模式，仅显示当前账号 Key',
        },
      }
    } catch (err) {
      return reply.code(502).send({ success: false, message: err.message })
    }
  })
}
