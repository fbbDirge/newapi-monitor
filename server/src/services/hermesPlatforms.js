import { config } from '../config.js'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const PAGE_SIZE = 100
const execFileAsync = promisify(execFile)
let cache = { expiresAt: 0, value: null }

async function getJson(platform, path, params = {}) {
  const url = new URL(`/api/${path}`, `${platform.baseUrl}/`)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value))
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${platform.token}` },
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) {
    let detail = ''
    try {
      detail = (await response.json())?.detail || ''
    } catch {}
    throw new Error(`${response.status}${detail ? ` ${detail}` : ''}`)
  }
  return response.json()
}

async function fetchAll(platform, path) {
  const first = await getJson(platform, path, { page: 1, page_size: PAGE_SIZE })
  const items = Array.isArray(first?.items) ? [...first.items] : []
  const total = Number(first?.total) || items.length
  for (let page = 2; items.length < total; page += 1) {
    const next = await getJson(platform, path, { page, page_size: PAGE_SIZE })
    const rows = Array.isArray(next?.items) ? next.items : []
    if (!rows.length) break
    items.push(...rows)
  }
  return items
}

function assignmentFrom(platform, key, instance, user) {
  const username = user?.username || instance?.config?.owner_username || ''
  const usageName = username && !['admin', 'administrator'].includes(username.toLowerCase())
    ? username
    : (instance?.name || username)
  return {
    platform_id: platform.id,
    platform_name: platform.name,
    docker_host: platform.dockerHost || new URL(platform.baseUrl).hostname,
    instance_id: key.assigned_instance_id || instance?.id || '',
    instance_name: key.assigned_instance_name || instance?.name || '',
    instance_status: instance?.status || '',
    container_name: key.assigned_container_name || '',
    user_id: user?.id || instance?.creator_id || '',
    username,
    usage_name: usageName,
  }
}

async function loadPlatform(platform) {
  const [keys, instances, users] = await Promise.all([
    fetchAll(platform, 'keys'),
    fetchAll(platform, 'instances'),
    fetchAll(platform, 'users'),
  ])
  const instanceById = new Map(instances.map((row) => [String(row.id), row]))
  const userById = new Map(users.map((row) => [String(row.id), row]))
  const byTokenId = new Map()

  for (const key of keys) {
    const tokenId = Number(key.newapi_token_id)
    if (!tokenId || !key.assigned_instance_id) continue
    const instance = instanceById.get(String(key.assigned_instance_id))
    const user = instance ? userById.get(String(instance.creator_id)) : null
    const assignment = assignmentFrom(platform, key, instance, user)
    const rows = byTokenId.get(tokenId) || []
    rows.push(assignment)
    byTokenId.set(tokenId, rows)
  }

  return {
    platform: { id: platform.id, name: platform.name, dockerHost: platform.dockerHost },
    byTokenId,
    counts: { keys: keys.length, instances: instances.length, users: users.length },
  }
}

async function loadSshSource(source) {
  const { stdout } = await execFileAsync(
    'ssh',
    [
      '-i', source.sshKeyPath,
      '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=8',
      '-o', 'StrictHostKeyChecking=yes',
      `${source.sshUser}@${source.sshHost}`,
      'key-map',
    ],
    { timeout: 15_000, maxBuffer: 10 * 1024 * 1024 },
  )
  const rows = JSON.parse(stdout || '[]')
  if (!Array.isArray(rows)) throw new Error('映射查询未返回数组')
  const byTokenId = new Map()

  for (const row of rows) {
    const tokenId = Number(row.newapi_token_id)
    if (!tokenId || !row.container_name) continue
    const assignment = {
      platform_id: source.id,
      platform_name: source.name,
      docker_host: source.dockerHost,
      instance_id: row.instance_id || '',
      instance_name: row.instance_name || '',
      instance_status: row.instance_status || row.pool_status || '',
      container_name: row.container_name,
      user_id: row.user_id || '',
      username: row.username || '',
      usage_name: row.usage_name || row.username || row.instance_name || '',
    }
    const assignments = byTokenId.get(tokenId) || []
    assignments.push(assignment)
    byTokenId.set(tokenId, assignments)
  }

  return {
    platform: { id: source.id, name: source.name, dockerHost: source.dockerHost },
    byTokenId,
    counts: {
      keys: new Set(rows.map((row) => Number(row.newapi_token_id)).filter(Boolean)).size,
      instances: new Set(rows.map((row) => row.instance_id).filter(Boolean)).size,
      users: new Set(rows.map((row) => row.user_id).filter(Boolean)).size,
    },
  }
}

function mergeAssignments(target, rows) {
  for (const row of rows) {
    const identity = `${row.docker_host}/${row.container_name}`
    const existingIndex = target.findIndex((item) => `${item.docker_host}/${item.container_name}` === identity)
    if (existingIndex === -1) {
      target.push(row)
      continue
    }
    const existing = target[existingIndex]
    const score = (item) => {
      const username = String(item.username || '').toLowerCase()
      return (username && !['admin', 'administrator'].includes(username) ? 4 : 0)
        + (item.usage_name ? 2 : 0)
        + (item.user_id ? 1 : 0)
    }
    if (score(row) > score(existing)) target[existingIndex] = row
  }
}

export async function getHermesKeyAssignments({ refresh = false } = {}) {
  if (!config.hermesPlatforms.length && !config.hermesSshSources.length) {
    return { configured: false, byTokenId: new Map(), platforms: [], warnings: [] }
  }
  if (!refresh && cache.value && cache.expiresAt > Date.now()) return cache.value

  const sources = [
    ...config.hermesPlatforms.map((platform) => ({ config: platform, load: () => loadPlatform(platform) })),
    ...config.hermesSshSources.map((source) => ({ config: source, load: () => loadSshSource(source) })),
  ]
  const settled = await Promise.allSettled(sources.map((source) => source.load()))
  const byTokenId = new Map()
  const platforms = []
  const warnings = []

  settled.forEach((result, index) => {
    const platform = sources[index].config
    if (result.status === 'rejected') {
      warnings.push(`${platform.name} 读取失败：${result.reason?.message || '未知错误'}`)
      return
    }
    platforms.push({ ...result.value.platform, ...result.value.counts })
    for (const [tokenId, assignments] of result.value.byTokenId) {
      const rows = byTokenId.get(tokenId) || []
      mergeAssignments(rows, assignments)
      byTokenId.set(tokenId, rows)
    }
  })

  const value = { configured: true, byTokenId, platforms, warnings }
  cache = { expiresAt: Date.now() + config.hermesCacheTtlMs, value }
  return value
}

export async function enrichRowsWithHermes(rows, options = {}) {
  const data = await getHermesKeyAssignments(options)
  return {
    items: rows.map((row) => ({
      ...row,
      hermes_assignments: data.byTokenId.get(Number(row.id)) || [],
    })),
    hermes: {
      configured: data.configured,
      platforms: data.platforms,
      warnings: data.warnings,
    },
  }
}
