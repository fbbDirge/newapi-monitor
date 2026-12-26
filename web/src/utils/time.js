// 时间工具：范围预设 → Unix 秒时间戳（new-api 用秒）。

const DAY = 86400

/** 返回某预设的时间范围 {start, end}（Unix 秒，按本地时区自然日）。 */
export function rangePreset(preset) {
  const now = Math.floor(Date.now() / 1000)
  // 本地当天 0 点（不是 UTC 0 点，避免 +8 时区漏掉 0:00-8:00）
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  const startOfToday = Math.floor(d.getTime() / 1000)
  switch (preset) {
    case 'today':
      return { start: startOfToday, end: now }
    case '7d':
      // 含今天在内的近 7 个自然日：今天往前数 6 天的 0 点起
      return { start: startOfToday - 6 * DAY, end: now }
    case '14d':
      return { start: startOfToday - 13 * DAY, end: now }
    case '30d':
      return { start: startOfToday - 29 * DAY, end: now }
    default:
      return { start: startOfToday - 6 * DAY, end: now }
  }
}

/** Unix 秒 → 'YYYY-MM-DD HH:mm:ss'。 */
export function formatDateTime(ts) {
  if (!ts) return '-'
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes(),
  )}:${p(d.getSeconds())}`
}

/** Unix 秒 → 'MM-DD'（图表轴用）。 */
export function formatDay(ts) {
  if (!ts) return '-'
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Unix 秒 → 'HH:00'（按小时轴用）。 */
export function formatHour(ts) {
  if (!ts) return '-'
  const d = new Date(ts * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:00`
}

/** Unix 秒 → 'MM-DD HH:00'（跨天的小时轴用）。 */
export function formatDayHour(ts) {
  if (!ts) return '-'
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:00`
}

/**
 * 按时间跨度决定聚合粒度：≤3 天用小时(hour)，否则按天(day)。
 * 返回 'hour' | 'day'。
 */
export function bucketUnit(startTs, endTs) {
  const span = (endTs || 0) - (startTs || 0)
  return span <= 3 * DAY + 60 ? 'hour' : 'day'
}

/** 把一个 Unix 秒对齐到当天 0 点（按天聚合用）。 */
export function startOfDay(ts) {
  const d = new Date(ts * 1000)
  d.setHours(0, 0, 0, 0)
  return Math.floor(d.getTime() / 1000)
}

/** 'YYYY-MM-DDTHH:mm'（datetime-local）→ Unix 秒。 */
export function localInputToTs(value) {
  if (!value) return 0
  return Math.floor(new Date(value).getTime() / 1000)
}

/** Unix 秒 → 'YYYY-MM-DDTHH:mm'（填充 datetime-local）。 */
export function tsToLocalInput(ts) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(
    d.getMinutes(),
  )}`
}

/** 偏移指定天数（负数为过去）的上海时区日期字符串 'YYYY-MM-DD'。 */
export function shanghaiDateOffset(days = 0) {
  const date = new Date(Date.now() + days * 86400 * 1000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}
