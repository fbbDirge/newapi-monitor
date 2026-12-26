import http from './http'

const NEWAPI = '/newapi'
const APP = '/app-api'

// 统一处理 new-api 的 {success, message, data} 响应。
function unwrap(resp) {
  const body = resp.data
  if (body && typeof body === 'object' && 'success' in body) {
    if (!body.success) {
      const err = new Error(body.message || '接口返回失败')
      err.friendlyMessage = body.message
      throw err
    }
    return body.data
  }
  return body
}

// 过滤掉空值的 query
function clean(params) {
  const out = {}
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== '' && v !== null && v !== undefined) out[k] = v
  }
  return out
}

// ===== 看板 =====

export async function getLogStat({ username, modelName, startTs, endTs, type, channel, group } = {}) {
  const resp = await http.get(`${NEWAPI}/api/log/stat`, {
    params: clean({
      username,
      model_name: modelName,
      start_timestamp: startTs,
      end_timestamp: endTs,
      type,
      channel,
      group,
    }),
  })
  return unwrap(resp)
}

export async function getQuotaDates({ startTs, endTs, username } = {}) {
  const resp = await http.get(`${NEWAPI}/api/data/`, {
    params: clean({ start_timestamp: startTs, end_timestamp: endTs, username }),
  })
  return unwrap(resp) || []
}

export async function getQuotaByUser({ startTs, endTs } = {}) {
  const resp = await http.get(`${NEWAPI}/api/data/users`, {
    params: clean({ start_timestamp: startTs, end_timestamp: endTs }),
  })
  return unwrap(resp) || []
}

// 后端聚合：一次拿 stat + daily + byUser
export async function getDashboardSummary({ startTs, endTs, username, modelName } = {}) {
  const resp = await http.get(`${APP}/dashboard/summary`, {
    params: clean({
      start_timestamp: startTs,
      end_timestamp: endTs,
      username,
      model_name: modelName,
    }),
  })
  return unwrap(resp)
}

export async function getKeyRanking({
  page = 1,
  pageSize = 100,
  sort = 'used',
  order = 'desc',
  refresh = false,
  startDate,
  endDate,
} = {}) {
  const resp = await http.get(`${APP}/keys`, {
    params: clean({
      p: page,
      page_size: pageSize,
      sort,
      order,
      refresh: refresh ? 1 : undefined,
      start_date: startDate,
      end_date: endDate,
    }),
  })
  return unwrap(resp)
}

// ===== 用户 =====

export async function getUsers({ page = 1, pageSize = 20 } = {}) {
  const resp = await http.get(`${NEWAPI}/api/user/`, {
    params: clean({ p: page, page_size: pageSize }),
  })
  return unwrap(resp)
}

export async function getCurrentUser() {
  const resp = await http.get(`${NEWAPI}/api/user/self`)
  return unwrap(resp)
}

export async function searchUsers({ keyword, group, role, status, page = 1, pageSize = 20 } = {}) {
  const resp = await http.get(`${NEWAPI}/api/user/search`, {
    params: clean({ keyword, group, role, status, p: page, page_size: pageSize }),
  })
  return unwrap(resp)
}

export async function getUser(id) {
  const resp = await http.get(`${NEWAPI}/api/user/${id}`)
  return unwrap(resp)
}

// ===== Key =====

export async function getTokens({ page = 1, pageSize = 100 } = {}) {
  const resp = await http.get(`${NEWAPI}/api/token/`, {
    params: clean({ p: page, page_size: pageSize }),
  })
  return unwrap(resp)
}

// ===== 日志 =====

export async function getLogs({
  page = 1,
  pageSize = 20,
  type,
  startTs,
  endTs,
  username,
  tokenName,
  modelName,
  channel,
  group,
} = {}) {
  const resp = await http.get(`${NEWAPI}/api/log/`, {
    params: clean({
      p: page,
      page_size: pageSize,
      type,
      start_timestamp: startTs,
      end_timestamp: endTs,
      username,
      token_name: tokenName,
      model_name: modelName,
      channel,
      group,
    }),
  })
  return unwrap(resp)
}

// 分组列表（筛选用）
export async function getGroups() {
  const resp = await http.get(`${NEWAPI}/api/group/`)
  return unwrap(resp) || []
}

// 统一分页响应取值（兼容 {items,total} 与直接数组）
export function pickPage(data) {
  if (Array.isArray(data)) return { items: data, total: data.length }
  return { items: data?.items || [], total: data?.total || 0 }
}
