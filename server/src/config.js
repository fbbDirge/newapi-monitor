import { config as loadEnv } from 'dotenv'
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

loadEnv()

const __dirname = dirname(fileURLToPath(import.meta.url))

// 运行时配置文件：允许在「设置」页修改连接信息而不重启容器。
// 优先级：运行时配置(data/config.json) > 环境变量。
const DATA_DIR = process.env.DATA_DIR
  ? resolve(process.env.DATA_DIR)
  : resolve(__dirname, '../data')
const RUNTIME_CONFIG_FILE = resolve(DATA_DIR, 'config.json')

function readRuntimeConfig() {
  try {
    if (existsSync(RUNTIME_CONFIG_FILE)) {
      return JSON.parse(readFileSync(RUNTIME_CONFIG_FILE, 'utf-8'))
    }
  } catch (err) {
    console.warn('[config] 读取运行时配置失败，回退到环境变量:', err.message)
  }
  return {}
}

let runtime = readRuntimeConfig()

function trimTrailingSlash(url) {
  return typeof url === 'string' ? url.replace(/\/+$/, '') : url
}

function normalizeAccessMode(mode) {
  return mode === 'personal' ? 'personal' : 'admin'
}

function trimString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function parseHermesPlatforms(value) {
  if (!trimString(value)) return []
  try {
    const rows = JSON.parse(value)
    if (!Array.isArray(rows)) return []
    return rows
      .map((row, index) => ({
        id: trimString(row?.id) || `hermes-${index + 1}`,
        name: trimString(row?.name) || trimString(row?.baseUrl) || `Hermes ${index + 1}`,
        baseUrl: trimTrailingSlash(trimString(row?.baseUrl)),
        dockerHost: trimString(row?.dockerHost),
        token: trimString(row?.token),
      }))
      .filter((row) => row.baseUrl && row.token)
  } catch (err) {
    console.warn('[config] HERMES_PLATFORMS 不是有效 JSON，已忽略:', err.message)
    return []
  }
}

function parseHermesSshSources(value) {
  if (!trimString(value)) return []
  try {
    const rows = JSON.parse(value)
    if (!Array.isArray(rows)) return []
    return rows
      .map((row, index) => ({
        id: trimString(row?.id) || `hermes-ssh-${index + 1}`,
        name: trimString(row?.name) || trimString(row?.sshHost) || `Hermes SSH ${index + 1}`,
        dockerHost: trimString(row?.dockerHost) || trimString(row?.sshHost),
        sshHost: trimString(row?.sshHost),
        sshUser: trimString(row?.sshUser),
        sshKeyPath: trimString(row?.sshKeyPath),
      }))
      .filter((row) => row.sshHost && row.sshUser && row.sshKeyPath)
  } catch (err) {
    console.warn('[config] HERMES_SSH_SOURCES 不是有效 JSON，已忽略:', err.message)
    return []
  }
}

/** 当前生效的 new-api 连接配置（运行时覆盖环境变量）。 */
export function getNewApiConfig() {
  const accessMode = normalizeAccessMode(runtime.accessMode || process.env.NEWAPI_ACCESS_MODE)
  return {
    baseUrl: trimTrailingSlash(runtime.baseUrl || process.env.NEWAPI_BASE_URL || ''),
    token: runtime.token || process.env.NEWAPI_TOKEN || '',
    userId: String(runtime.userId || process.env.NEWAPI_USER_ID || ''),
    accessMode,
    username: runtime.username || process.env.NEWAPI_USERNAME || '',
    displayName: runtime.displayName || '',
    role: Number(runtime.role ?? process.env.NEWAPI_ROLE ?? 0),
  }
}

/** 持久化运行时连接配置到磁盘。 */
export function saveNewApiConfig({ baseUrl, token, userId, accessMode = 'admin', username = '', displayName = '', role = 0 }) {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
  runtime = {
    baseUrl: trimTrailingSlash(baseUrl) || '',
    token: token || '',
    userId: String(userId || ''),
    accessMode: normalizeAccessMode(accessMode),
    username: username || '',
    displayName: displayName || '',
    role: Number(role) || 0,
  }
  writeFileSync(RUNTIME_CONFIG_FILE, JSON.stringify(runtime, null, 2), 'utf-8')
  return getNewApiConfig()
}

/** 清除运行时连接配置（退出登录）。删除磁盘文件并重置内存。 */
export function clearNewApiConfig() {
  runtime = {}
  try {
    if (existsSync(RUNTIME_CONFIG_FILE)) unlinkSync(RUNTIME_CONFIG_FILE)
  } catch (err) {
    console.warn('[config] 清除运行时配置失败:', err.message)
  }
  return getNewApiConfig()
}

/** 是否已具备可用连接（用于登录态判断）。 */
export function isConfigured() {
  const { baseUrl, token } = getNewApiConfig()
  return Boolean(baseUrl && token)
}

export function isPersonalMode() {
  return getNewApiConfig().accessMode === 'personal'
}

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  // 开发期允许的前端来源；生产同源部署不需要
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  // 无真实 new-api 时用样例数据驱动前端开发
  mock: process.env.MOCK === '1' || process.env.MOCK === 'true',
  // 前端打包产物目录（生产托管）
  webDist: resolve(__dirname, '../../web/dist'),
  dataDir: DATA_DIR,
  keyDb: {
    type: trimString(process.env.NEWAPI_DB_TYPE).toLowerCase(),
    dsn: trimString(process.env.NEWAPI_DB_DSN),
  },
  hermesPlatforms: parseHermesPlatforms(process.env.HERMES_PLATFORMS),
  hermesSshSources: parseHermesSshSources(process.env.HERMES_SSH_SOURCES),
  hermesCacheTtlMs: Math.max(10, Number(process.env.HERMES_CACHE_TTL_SECONDS) || 60) * 1000,
}
