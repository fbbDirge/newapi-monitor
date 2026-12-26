import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import mysql from 'mysql2/promise'
import pg from 'pg'
import { config } from '../config.js'

const execFileAsync = promisify(execFile)
const { Pool } = pg

const SORT_COLUMNS = {
  used: 'used_quota',
  remain: 'remain_quota',
  recent: 'accessed_time',
  created: 'created_time',
}

function detectDbType(dsn) {
  if (!dsn) return ''
  const value = dsn.toLowerCase()
  if (value.startsWith('mysql://') || value.includes('@tcp(')) return 'mysql'
  if (value.startsWith('postgres://') || value.startsWith('postgresql://')) return 'postgres'
  if (value.startsWith('sqlite://') || value.endsWith('.db') || value.endsWith('.sqlite')) return 'sqlite'
  return ''
}

export function getKeyDbConfig() {
  const dsn = config.keyDb.dsn
  const type = config.keyDb.type || detectDbType(dsn)
  return { configured: Boolean(type && dsn), type, dsn }
}

function quoteIdent(type, name) {
  if (type === 'mysql') return `\`${name}\``
  return `"${name}"`
}

function maskKey(key) {
  if (!key) return ''
  if (key.length <= 4) return '*'.repeat(key.length)
  if (key.length <= 8) return `${key.slice(0, 2)}****${key.slice(-2)}`
  return `${key.slice(0, 4)}**********${key.slice(-4)}`
}

function normalizeBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

function normalizeRow(row) {
  return {
    id: Number(row.id) || 0,
    user_id: Number(row.user_id) || 0,
    owner_user_id: Number(row.owner_user_id ?? row.user_id) || 0,
    owner_username: row.owner_username || '',
    owner_display_name: row.owner_display_name || '',
    owner_role: Number(row.owner_role) || 0,
    owner_status: Number(row.owner_status) || 0,
    key: maskKey(String(row.key || '')),
    status: Number(row.status) || 0,
    name: row.name || '',
    created_time: Number(row.created_time) || 0,
    accessed_time: Number(row.accessed_time) || 0,
    expired_time: Number(row.expired_time) || 0,
    remain_quota: Number(row.remain_quota) || 0,
    unlimited_quota: normalizeBool(row.unlimited_quota),
    model_limits_enabled: normalizeBool(row.model_limits_enabled),
    model_limits: row.model_limits || '',
    allow_ips: row.allow_ips || '',
    used_quota: Number(row.used_quota) || 0,
    today_quota: Number(row.today_quota) || 0,
    yesterday_quota: Number(row.yesterday_quota) || 0,
    seven_day_quota: Number(row.seven_day_quota) || 0,
    range_quota: Number(row.range_quota) || 0,
    group: row.group || '',
    cross_group_retry: normalizeBool(row.cross_group_retry),
  }
}

function shanghaiTodayStart() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return Math.floor(Date.parse(`${values.year}-${values.month}-${values.day}T00:00:00+08:00`) / 1000)
}

function parseShanghaiDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return 0
  const timestamp = Date.parse(`${value}T00:00:00+08:00`)
  return Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : 0
}

function usageRange(query = {}) {
  const todayStart = shanghaiTodayStart()
  const tomorrowStart = todayStart + 86400
  const yesterdayStart = todayStart - 86400
  const sevenDayStart = todayStart - 6 * 86400
  const requestedStart = parseShanghaiDate(query.start_date || query.startDate)
  const requestedEnd = parseShanghaiDate(query.end_date || query.endDate)
  const rangeStart = requestedStart || sevenDayStart
  const rangeEnd = requestedEnd && requestedEnd >= rangeStart ? requestedEnd + 86400 : tomorrowStart
  return {
    todayStart,
    tomorrowStart,
    yesterdayStart,
    sevenDayStart,
    rangeStart,
    rangeEnd,
    startDate: requestedStart ? String(query.start_date || query.startDate) : '',
    endDate: requestedEnd ? String(query.end_date || query.endDate) : '',
  }
}

function safePage(query = {}) {
  const page = Math.max(1, Number(query.p || query.page || 1) || 1)
  const pageSize = Math.min(500, Math.max(1, Number(query.page_size || query.pageSize || 100) || 100))
  const sort = SORT_COLUMNS[query.sort] ? query.sort : 'used'
  const order = String(query.order || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC'
  return { page, pageSize, offset: (page - 1) * pageSize, sort, order }
}

function buildSql(type, query) {
  const { page, pageSize, offset, sort, order } = safePage(query)
  const groupCol = quoteIdent(type, 'group')
  const range = usageRange(query)
  const earliestStart = Math.min(range.sevenDayStart, range.rangeStart)
  const latestEnd = Math.max(range.tomorrowStart, range.rangeEnd)
  const deletedWhere = 't.deleted_at IS NULL'
  const sortExpr =
    sort === 'remain'
      ? `CASE WHEN t.unlimited_quota THEN 1 ELSE 0 END DESC, t.remain_quota ${order}`
      : `t.${SORT_COLUMNS[sort]} ${order}`
  const baseFrom = `
    FROM tokens t
    LEFT JOIN users u ON u.id = t.user_id
    LEFT JOIN (
      SELECT
        token_id,
        SUM(CASE WHEN created_at >= ${range.todayStart} AND created_at < ${range.tomorrowStart} THEN quota ELSE 0 END) AS today_quota,
        SUM(CASE WHEN created_at >= ${range.yesterdayStart} AND created_at < ${range.todayStart} THEN quota ELSE 0 END) AS yesterday_quota,
        SUM(CASE WHEN created_at >= ${range.sevenDayStart} AND created_at < ${range.tomorrowStart} THEN quota ELSE 0 END) AS seven_day_quota,
        SUM(CASE WHEN created_at >= ${range.rangeStart} AND created_at < ${range.rangeEnd} THEN quota ELSE 0 END) AS range_quota
      FROM logs
      WHERE type = 2
        AND token_id > 0
        AND created_at >= ${earliestStart}
        AND created_at < ${latestEnd}
      GROUP BY token_id
    ) usage_by_token ON usage_by_token.token_id = t.id
    WHERE ${deletedWhere}
  `
  const selectSql = `
    SELECT
      t.id,
      t.user_id,
      t.user_id AS owner_user_id,
      u.username AS owner_username,
      u.display_name AS owner_display_name,
      u.role AS owner_role,
      u.status AS owner_status,
      t.key,
      t.status,
      t.name,
      t.created_time,
      t.accessed_time,
      t.expired_time,
      t.remain_quota,
      t.unlimited_quota,
      t.model_limits_enabled,
      t.model_limits,
      t.allow_ips,
      t.used_quota,
      COALESCE(usage_by_token.today_quota, 0) AS today_quota,
      COALESCE(usage_by_token.yesterday_quota, 0) AS yesterday_quota,
      COALESCE(usage_by_token.seven_day_quota, 0) AS seven_day_quota,
      COALESCE(usage_by_token.range_quota, 0) AS range_quota,
      t.${groupCol} AS ${groupCol},
      t.cross_group_retry
    ${baseFrom}
    ORDER BY ${sortExpr}, t.id DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `
  const countSql = `SELECT COUNT(*) AS total FROM tokens t WHERE ${deletedWhere}`
  return { selectSql, countSql, page, pageSize, range }
}

function parseMysqlDsn(dsn) {
  const tcpMatch = dsn.match(/^([^:]+):([^@]*)@tcp\(([^:)]+)(?::(\d+))?\)\/([^?]+)(?:\?.*)?$/)
  if (!tcpMatch) return dsn
  const [, user, password, host, port = '3306', database] = tcpMatch
  return {
    host,
    port: Number(port),
    user,
    password,
    database,
    timezone: 'Z',
  }
}

async function queryMysql(dsn, query) {
  const conn = await mysql.createConnection(parseMysqlDsn(dsn))
  try {
    const { selectSql, countSql, page, pageSize, range } = buildSql('mysql', query)
    const [rows] = await conn.query(selectSql)
    const [countRows] = await conn.query(countSql)
    return { items: rows.map(normalizeRow), total: Number(countRows[0]?.total) || 0, page, page_size: pageSize, usage_range: range }
  } finally {
    await conn.end()
  }
}

async function queryPostgres(dsn, query) {
  const pool = new Pool({ connectionString: dsn })
  try {
    const { selectSql, countSql, page, pageSize, range } = buildSql('postgres', query)
    const rows = await pool.query(selectSql)
    const countRows = await pool.query(countSql)
    return { items: rows.rows.map(normalizeRow), total: Number(countRows.rows[0]?.total) || 0, page, page_size: pageSize, usage_range: range }
  } finally {
    await pool.end()
  }
}

function sqlitePathFromDsn(dsn) {
  if (dsn.startsWith('sqlite://')) return dsn.slice('sqlite://'.length)
  return dsn
}

async function querySqlite(dsn, query) {
  const dbPath = sqlitePathFromDsn(dsn)
  const { selectSql, countSql, page, pageSize, range } = buildSql('sqlite', query)
  const [rowsResult, countResult] = await Promise.all([
    execFileAsync('sqlite3', ['-json', dbPath, selectSql], { maxBuffer: 10 * 1024 * 1024 }),
    execFileAsync('sqlite3', ['-json', dbPath, countSql], { maxBuffer: 1024 * 1024 }),
  ])
  const rows = JSON.parse(rowsResult.stdout || '[]')
  const countRows = JSON.parse(countResult.stdout || '[]')
  return { items: rows.map(normalizeRow), total: Number(countRows[0]?.total) || 0, page, page_size: pageSize, usage_range: range }
}

export async function queryAllKeyRows(query = {}) {
  const db = getKeyDbConfig()
  if (!db.configured) {
    const err = new Error('未配置 NEWAPI_DB_DSN，无法查询全部用户 Key')
    err.code = 'KEY_DB_NOT_CONFIGURED'
    throw err
  }
  if (db.type === 'mysql') return queryMysql(db.dsn, query)
  if (db.type === 'postgres') return queryPostgres(db.dsn, query)
  if (db.type === 'sqlite') return querySqlite(db.dsn, query)
  const err = new Error(`不支持的数据库类型：${db.type}`)
  err.code = 'KEY_DB_UNSUPPORTED'
  throw err
}
