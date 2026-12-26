// 样例数据：MOCK=1 时驱动前端开发，结构对齐 new-api 真实响应。
// quota 单位与 new-api 一致（默认 500000 quota = $1）。

const USERNAMES = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank']
const MODELS = ['gpt-4o', 'gpt-4o-mini', 'claude-3-5-sonnet', 'deepseek-chat', 'gemini-1.5-pro']
const GROUPS = ['default', 'vip', 'svip']
const DAY = 86400

function rand(seed) {
  // 简单确定性伪随机，保证多次请求数据稳定
  const x = Math.sin(seed) * 10000
  return x - Math.floor(x)
}

function ok(data) {
  return { success: true, message: '', data }
}

/** 按天 + 用户 + 模型聚合的配额数据（/api/data/）。 */
function buildQuotaDates(startTs, endTs, username) {
  const start = startTs || Math.floor(Date.now() / 1000) - 7 * DAY
  const end = endTs || Math.floor(Date.now() / 1000)
  const users = username ? [username] : USERNAMES
  const rows = []
  let seed = 1
  for (let t = start; t <= end; t += DAY) {
    const day = Math.floor(t / DAY) * DAY
    for (const u of users) {
      for (const m of MODELS) {
        seed += 1
        if (rand(seed) < 0.45) continue // 稀疏化
        const count = Math.floor(rand(seed + 0.1) * 120) + 1
        rows.push({
          user_id: USERNAMES.indexOf(u) + 1,
          username: u,
          type: 1,
          model_name: m,
          created_at: day,
          token_used: Math.floor(rand(seed + 0.2) * 50000),
          count,
          quota: Math.floor(rand(seed + 0.3) * 80000) + 500,
        })
      }
    }
  }
  return rows
}

function buildLogStat(username) {
  const factor = username ? 0.18 : 1
  return {
    quota: Math.floor(4_250_000 * factor),
    rpm: Math.floor((username ? 12 : 86) ),
    tpm: Math.floor((username ? 5400 : 41000)),
  }
}

function buildUsers(p, pageSize, keyword) {
  let all = USERNAMES.map((u, i) => ({
    id: i + 1,
    username: u,
    display_name: u.toUpperCase(),
    role: i === 0 ? 10 : 1,
    status: i === USERNAMES.length - 1 ? 2 : 1,
    group: GROUPS[i % GROUPS.length],
    quota: Math.floor(rand(i + 1) * 5_000_000) + 500_000,
    used_quota: Math.floor(rand(i + 2) * 4_000_000),
    request_count: Math.floor(rand(i + 3) * 8000),
    email: `${u}@example.com`,
  }))
  if (keyword) all = all.filter((x) => x.username.includes(keyword) || x.display_name.toLowerCase().includes(keyword.toLowerCase()))
  const total = all.length
  const page = p || 1
  const size = pageSize || 20
  const items = all.slice((page - 1) * size, page * size)
  return { items, total, page, page_size: size }
}

function buildTokens(p, pageSize) {
  const total = 18
  const page = p || 1
  const size = pageSize || 20
  const all = Array.from({ length: total }, (_, i) => {
    const idx = i + 1
    const used = Math.floor(rand(idx + 7) * 6_000_000)
    const remain = Math.floor(rand(idx + 13) * 4_500_000)
    return {
      id: 700 - idx,
      user_id: 1,
      key: `mock**********${String(idx).padStart(4, '0')}`,
      status: idx % 9 === 0 ? 2 : 1,
      name: `key-${idx}`,
      created_time: Math.floor(Date.now() / 1000) - idx * 86400,
      accessed_time: idx % 5 === 0 ? 0 : Math.floor(Date.now() / 1000) - idx * 3600,
      expired_time: idx % 7 === 0 ? Math.floor(Date.now() / 1000) + idx * 86400 : -1,
      remain_quota: remain,
      unlimited_quota: idx % 6 === 0,
      model_limits_enabled: false,
      model_limits: '',
      allow_ips: '',
      used_quota: used,
      today_quota: Math.floor(rand(idx + 21) * 300_000),
      yesterday_quota: Math.floor(rand(idx + 22) * 500_000),
      seven_day_quota: Math.floor(rand(idx + 23) * 2_500_000),
      range_quota: Math.floor(rand(idx + 24) * 1_800_000),
      group: GROUPS[idx % GROUPS.length],
      cross_group_retry: false,
      DeletedAt: null,
    }
  })
  return { items: all.slice((page - 1) * size, page * size), total, page, page_size: size }
}

function buildLogs(p, pageSize, username, modelName) {
  const page = p || 1
  const size = pageSize || 20
  const items = []
  const now = Math.floor(Date.now() / 1000)
  for (let i = 0; i < size; i++) {
    const idx = (page - 1) * size + i
    const u = username || USERNAMES[idx % USERNAMES.length]
    const m = modelName || MODELS[idx % MODELS.length]
    const prompt = Math.floor(rand(idx + 1) * 4000) + 50
    const completion = Math.floor(rand(idx + 2) * 2000) + 20
    items.push({
      id: 100000 - idx,
      user_id: USERNAMES.indexOf(u) + 1,
      username: u,
      created_at: now - idx * 137,
      type: 2,
      model_name: m,
      quota: Math.floor((prompt + completion) * 12),
      prompt_tokens: prompt,
      completion_tokens: completion,
      token_name: 'sk-***' + (idx % 5),
      channel: (idx % 4) + 1,
      channel_name: `channel-${(idx % 4) + 1}`,
      group: GROUPS[idx % GROUPS.length],
      use_time: Math.floor(rand(idx + 3) * 18) + 1,
      is_stream: idx % 2 === 0,
      other: JSON.stringify({
        frt: Math.floor(rand(idx + 4) * 5200) + 300,
        stream_status: { status: 'ok', end_reason: 'eof' },
      }),
    })
  }
  return { items, total: 538, page, page_size: size }
}

/** 根据方法 + 路径（含 query）返回 mock 响应，未覆盖返回 null。 */
export function mockResponse(method, pathWithQuery) {
  const [path, qs = ''] = pathWithQuery.split('?')
  const q = new URLSearchParams(qs)
  const num = (k) => (q.get(k) ? Number(q.get(k)) : undefined)

  if (method === 'GET' && path === '/api/log/stat') {
    return ok(buildLogStat(q.get('username')))
  }
  if (method === 'GET' && path === '/api/data/') {
    return ok(buildQuotaDates(num('start_timestamp'), num('end_timestamp'), q.get('username')))
  }
  if (method === 'GET' && path === '/api/data/users') {
    const rows = buildQuotaDates(num('start_timestamp'), num('end_timestamp'))
    const byUser = {}
    for (const r of rows) {
      byUser[r.username] = byUser[r.username] || { username: r.username, user_id: r.user_id, quota: 0, count: 0, token_used: 0 }
      byUser[r.username].quota += r.quota
      byUser[r.username].count += r.count
      byUser[r.username].token_used += r.token_used
    }
    return ok(Object.values(byUser))
  }
  if (method === 'GET' && (path === '/api/user/' || path === '/api/user/search')) {
    return ok(buildUsers(num('p'), num('page_size'), q.get('keyword')))
  }
  if (method === 'GET' && /^\/api\/user\/\d+$/.test(path)) {
    const id = Number(path.split('/').pop())
    return ok(buildUsers(1, 50).items.find((u) => u.id === id) || null)
  }
  if (method === 'GET' && path === '/api/log/') {
    return ok(buildLogs(num('p'), num('page_size'), q.get('username'), q.get('model_name')))
  }
  if (method === 'GET' && path === '/api/token/') {
    return ok(buildTokens(num('p'), num('page_size')))
  }
  if (method === 'GET' && path === '/api/group/') {
    return ok(GROUPS)
  }
  return null
}
