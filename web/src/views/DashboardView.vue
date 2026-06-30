<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useFiltersStore } from '@/stores/filters'
import { useThemeStore } from '@/stores/theme'
import { useUsersStore } from '@/stores/users'
import { useConnectionStore } from '@/stores/connection'
import { getDashboardSummary, getLogs, pickPage } from '@/api/newapi'
import { formatUsd, formatNumber, formatTokens, quotaToUsd } from '@/utils/quota'
import { formatDay, formatHour, formatDayHour, formatDateTime, bucketUnit, startOfDay } from '@/utils/time'
import StatCard from '@/components/StatCard.vue'
import UserFilter from '@/components/UserFilter.vue'
import DateRangePicker from '@/components/DateRangePicker.vue'
import ChartBase from '@/components/ChartBase.vue'
import AppIcon from '@/components/AppIcon.vue'
import SettingsDrawer from '@/components/SettingsDrawer.vue'

const filters = useFiltersStore()
const theme = useThemeStore()
const usersStore = useUsersStore()
const conn = useConnectionStore()

const loading = ref(false)
const errMsg = ref('')
const stat = ref(null)
const daily = ref([])
const byUser = ref([])
const logs = ref([])
const riskLogs = ref([])
const lastUpdated = ref('')
const drawerOpen = ref(false)
const historyOpen = ref(false)
const historyLoading = ref(false)
const historyErr = ref('')
const historyRows = ref([])
const historyTotal = ref(0)
const historyPage = ref(1)
const historyPageSize = ref(30)
const historyFilters = reactive({
  username: '',
  modelName: '',
  channel: '',
  tokenName: '',
})

const DEFAULT_PRESET = '7d'
const PRESET_LABELS = {
  today: '今天',
  '7d': '近7天',
  '14d': '近14天',
  '30d': '近30天',
  custom: '自定义',
}
const RISK_LIMIT = {
  costHot: 0.03,
  costWarm: 0.01,
  latencySlow: 15,
  latencyWarn: 8,
  firstResponseSlow: 5,
  firstResponseWarn: 2.5,
  tokensHeavy: 32000,
  tokensWarm: 8000,
}

const isPersonalMode = computed(() => conn.accessMode === 'personal')
const personalUsername = computed(() => conn.username || conn.displayName || '')
const effectiveUsername = computed(() => (isPersonalMode.value ? personalUsername.value : filters.username))

const selectedUser = computed({
  get: () => effectiveUsername.value,
  set: (v) => {
    if (!isPersonalMode.value) filters.setUsername(v)
  },
})
const modelDraft = ref(filters.modelName)
let modelCommitTimer = null

function commitModelFilter() {
  if (modelCommitTimer) {
    clearTimeout(modelCommitTimer)
    modelCommitTimer = null
  }
  const value = modelDraft.value.trim()
  if (value !== filters.modelName) filters.setModel(value)
}

function scheduleModelFilter(value) {
  modelDraft.value = value
  if (modelCommitTimer) clearTimeout(modelCommitTimer)
  modelCommitTimer = setTimeout(commitModelFilter, 350)
}

function compactDateTime(ts) {
  const text = formatDateTime(ts)
  return text === '-' ? '-' : text.slice(5, 16)
}

const rangeText = computed(() => {
  const label = PRESET_LABELS[filters.preset] || '自定义'
  const range = `${compactDateTime(filters.startTs)} - ${compactDateTime(filters.endTs)}`
  return filters.preset === 'custom' ? range : `${label} · ${range}`
})

const filterChips = computed(() => {
  const chips = [
    {
      key: 'time',
      label: '时间',
      value: rangeText.value,
      removable: filters.preset !== DEFAULT_PRESET,
    },
  ]
  if (effectiveUsername.value) {
    chips.push({
      key: 'user',
      label: isPersonalMode.value ? '个人' : '用户',
      value: effectiveUsername.value,
      removable: !isPersonalMode.value,
    })
  }
  if (filters.modelName) {
    chips.push({ key: 'model', label: '模型', value: filters.modelName, removable: true })
  }
  return chips
})

const hasActiveFilters = computed(() =>
  filters.preset !== DEFAULT_PRESET || (!isPersonalMode.value && Boolean(filters.username)) || Boolean(filters.modelName),
)

function removeFilterChip(key) {
  if (key === 'time') filters.setPreset(DEFAULT_PRESET)
  if (key === 'user' && !isPersonalMode.value) filters.setUsername('')
  if (key === 'model') filters.setModel('')
}

function resetAllFilters() {
  filters.setPreset(DEFAULT_PRESET)
  if (!isPersonalMode.value) filters.setUsername('')
  filters.setModel('')
}

async function load() {
  loading.value = true
  errMsg.value = ''
  try {
    const [summary, logData] = await Promise.all([
      getDashboardSummary({
        startTs: filters.startTs,
        endTs: filters.endTs,
        username: effectiveUsername.value,
        modelName: filters.modelName,
      }),
      getLogs({
        page: 1,
        pageSize: 80,
        type: 2,
        startTs: filters.startTs,
        endTs: filters.endTs,
        username: effectiveUsername.value,
        modelName: filters.modelName,
      }),
    ])
    stat.value = summary.stat
    daily.value = summary.daily || []
    byUser.value = summary.byUser || []
    riskLogs.value = pickPage(logData).items
    logs.value = riskLogs.value.slice(0, 15)
    lastUpdated.value = new Date().toLocaleTimeString('zh-CN')
  } catch (e) {
    errMsg.value = e.friendlyMessage || e.message
    stat.value = null
    daily.value = []
    byUser.value = []
    logs.value = []
    riskLogs.value = []
  } finally {
    loading.value = false
  }
}

// 用户聚合：/api/data/users 按「用户×时间桶」分行，且名字是历史快照
// （新旧名混杂）。先用 usersStore.resolve 把名字归一，再按归一后的名字合并，
// 既去重又能把"改名前后"的用量并到同一人。
const mergedUsers = computed(() => {
  const map = {}
  for (const r of byUser.value) {
    if (!r.username) continue
    const name = usersStore.resolve(r.username)
    const m = (map[name] = map[name] || { username: name, quota: 0, token_used: 0, count: 0 })
    m.quota += r.quota || 0
    m.token_used += r.token_used || 0
    m.count += r.count || 0
  }
  return Object.values(map)
})

// KPI
// 累计总消耗：所有用户注册以来 used_quota 之和，不受时间筛选影响
const kpiTotalUsed = computed(() => formatUsd(usersStore.totalUsedQuota))
const rangeQuotaRaw = computed(() => stat.value?.quota || 0)
const totalRequestsRaw = computed(() => daily.value.reduce((s, r) => s + (r.count || 0), 0))
const totalTokensRaw = computed(() => daily.value.reduce((s, r) => s + (r.token_used || 0), 0))
const kpiQuota = computed(() => formatUsd(rangeQuotaRaw.value))
const kpiRequests = computed(() => formatNumber(totalRequestsRaw.value))
const kpiTokens = computed(() => formatTokens(totalTokensRaw.value))
const kpiRpm = computed(() => formatNumber(stat.value?.rpm || 0))
const kpiTpm = computed(() => formatNumber(stat.value?.tpm || 0))
// new-api 的 /api/data 按天聚合时 username 为空，活跃用户数用合并去重后的用户数。
const activeUsers = computed(() => mergedUsers.value.length)

function chartTheme() {
  const css = getComputedStyle(document.documentElement)
  return {
    text: css.getPropertyValue('--text-secondary').trim(),
    tertiary: css.getPropertyValue('--text-tertiary').trim(),
    grid: css.getPropertyValue('--chart-grid').trim(),
    surface: css.getPropertyValue('--floating-surface').trim(),
    border: css.getPropertyValue('--floating-border').trim(),
  }
}

function chartTooltip(extra = {}) {
  const t = chartTheme()
  return {
    confine: true,
    backgroundColor: t.surface,
    borderColor: t.border,
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: t.text, fontSize: 12 },
    extraCssText: 'box-shadow: 0 10px 24px rgba(16, 70, 50, 0.12); border-radius: 8px;',
    ...extra,
  }
}

// 趋势图：按时间跨度决定粒度（≤3天按小时，否则按天）
const trendUnit = computed(() => bucketUnit(filters.startTs, filters.endTs))
const trendOption = computed(() => {
  const unit = trendUnit.value
  // 聚合：按小时直接用原始桶 key；按天则对齐到当天 0 点
  const map = {}
  for (const r of daily.value) {
    const key = unit === 'day' ? startOfDay(r.created_at) : r.created_at
    map[key] = map[key] || { quota: 0, count: 0 }
    map[key].quota += r.quota || 0
    map[key].count += r.count || 0
  }
  const keys = Object.keys(map).map(Number).sort((a, b) => a - b)
  // 跨多天的小时视图用「日 时」，单天用「时」
  const spanDays = (filters.endTs - filters.startTs) / 86400
  const fmt = unit === 'day' ? formatDay : spanDays > 1 ? formatDayHour : formatHour
  const t = chartTheme()
  return {
    tooltip: chartTooltip({
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(59, 130, 246, 0.08)' } },
    }),
    legend: {
      data: ['消耗(¥)', '请求数'],
      top: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 8,
      textStyle: { color: t.text },
    },
    grid: { left: 52, right: 52, top: 38, bottom: 30 },
    xAxis: { type: 'category', data: keys.map(fmt), boundaryGap: true },
    yAxis: [
      { type: 'value', name: '¥' },
      { type: 'value', name: '请求' },
    ],
    series: [
      {
        name: '消耗(¥)',
        type: 'bar',
        barWidth: '46%',
        data: keys.map((d) => Number(quotaToUsd(map[d].quota).toFixed(2))),
        itemStyle: { color: '#f59e0b', borderRadius: [4, 4, 0, 0] },
      },
      {
        name: '请求数',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 7,
        yAxisIndex: 1,
        data: keys.map((d) => map[d].count),
        itemStyle: { color: '#3b82f6' },
        lineStyle: { width: 3 },
      },
    ],
  }
})

// 多彩调色板（参考图风格，不再以绿色为主）
const PALETTE = ['#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#ef4444', '#06b6d4', '#84cc16', '#f97316', '#a855f7', '#10b981']

// 模型消耗分布（饼图，按 ¥）
const modelOption = computed(() => {
  const map = {}
  for (const r of daily.value) map[r.model_name] = (map[r.model_name] || 0) + (r.quota || 0)
  const data = Object.entries(map).map(([name, q]) => ({ name, value: Number(quotaToUsd(q).toFixed(2)) })).sort((a, b) => b.value - a.value)
  const t = chartTheme()
  return {
    color: PALETTE,
    tooltip: chartTooltip({ trigger: 'item', formatter: '{b}<br/>消耗 ¥{c} · {d}%' }),
    legend: {
      type: 'scroll',
      orient: 'vertical',
      right: 0,
      top: 'middle',
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: t.text },
    },
    series: [
      {
        type: 'pie',
        radius: ['48%', '70%'],
        center: ['38%', '50%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: t.surface, borderWidth: 2 },
        label: { show: false },
        data,
      },
    ],
  }
})

// 模型调用排行（按请求次数 + 占比，参考图右侧列表）
const modelRank = computed(() => {
  const map = {}
  let total = 0
  for (const r of daily.value) {
    map[r.model_name] = (map[r.model_name] || 0) + (r.count || 0)
    total += r.count || 0
  }
  return Object.entries(map)
    .map(([name, count]) => ({ name, count, pct: total ? (count / total) * 100 : 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .map((m, idx) => ({ ...m, color: PALETTE[idx % PALETTE.length] }))
})
const modelBarHeight = computed(() => `${Math.max(220, modelRank.value.length * 42 + 24)}px`)

// 模型调用次数横向条形图（从 modelRank 派生，倒序让最大的在顶部）
const modelBarOption = computed(() => {
  const rows = [...modelRank.value].reverse()
  const t = chartTheme()
  return {
    grid: { left: 12, right: 60, top: 12, bottom: 12, containLabel: true },
    tooltip: chartTooltip({
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (p) => {
        const d = rows[p[0].dataIndex]
        return `${d.name}<br/>调用 ${formatNumber(d.count)} 次 · ${d.pct.toFixed(1)}%`
      },
    }),
    xAxis: {
      type: 'value',
      max: (v) => v.max * 1.12,
      show: false, // 隐藏数值刻度轴，占比已标在条上、次数在 tooltip
    },
    yAxis: {
      type: 'category',
      data: rows.map((m) => m.name),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        color: t.text,
        fontSize: 12,
        width: 150,
        overflow: 'truncate', // 超长模型名省略，不撑破
      },
    },
    series: [
      {
        type: 'bar',
        data: rows.map((m) => ({ value: m.count, itemStyle: { color: m.color, borderRadius: [0, 4, 4, 0] } })),
        barWidth: 22,
        label: {
          show: true,
          position: 'right',
          color: t.text,
          fontSize: 12,
          formatter: (p) => `${rows[p.dataIndex].pct.toFixed(1)}%`,
        },
      },
    ],
  }
})

// 用户排行：支持按消耗($)或按 token 用量切换
const rankMetric = ref('quota') // quota | tokens
const rankAllOpen = ref(false) // 「查看全部」弹窗
const rankSorted = computed(() => {
  const key = rankMetric.value === 'tokens' ? 'token_used' : 'quota'
  return [...mergedUsers.value].sort((a, b) => (b[key] || 0) - (a[key] || 0))
})
const rankRows = computed(() => rankSorted.value.slice(0, 8))
const maxRankVal = computed(() => {
  const key = rankMetric.value === 'tokens' ? 'token_used' : 'quota'
  return rankSorted.value[0]?.[key] || 1
})
function rankBarWidth(u) {
  const key = rankMetric.value === 'tokens' ? 'token_used' : 'quota'
  return ((u[key] || 0) / maxRankVal.value) * 100 + '%'
}
function rankValText(u) {
  return rankMetric.value === 'tokens' ? formatTokens(u.token_used) : formatUsd(u.quota)
}
// 排行条颜色：前三名金/银/铜，其余按名次取多彩调色板
function rankBarColor(i) {
  const medal = ['#f5b50a', '#9ca3af', '#c77b3b']
  return medal[i] || PALETTE[i % PALETTE.length]
}

function pickUser(username) {
  if (isPersonalMode.value) return
  filters.setUsername(filters.username === username ? '' : username)
}
// 弹窗里点用户：筛选并关闭弹窗
function pickUserFromModal(username) {
  if (isPersonalMode.value) return
  filters.setUsername(filters.username === username ? '' : username)
  rankAllOpen.value = false
}

function logUser(row) {
  return usersStore.resolve(row.username) || '-'
}

function pickLogUser(row) {
  if (isPersonalMode.value) return
  const name = logUser(row)
  if (name && name !== '-') filters.setUsername(filters.username === name ? '' : name)
}

function pickLogModel(model) {
  if (model) filters.setModel(filters.modelName === model ? '' : model)
}

function logAmount(row) {
  return quotaToUsd(row.quota || 0)
}

function logOther(row) {
  if (!row?.other) return {}
  if (typeof row.other === 'object') return row.other
  try {
    return JSON.parse(row.other) || {}
  } catch {
    return {}
  }
}

function normalizeDurationSeconds(value, { largeValueIsMs = true } = {}) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return largeValueIsMs && n > 300 ? n / 1000 : n
}

function normalizeFirstResponseSeconds(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return n > 60 ? n / 1000 : n
}

function logDurationSeconds(row) {
  return normalizeDurationSeconds(row?.use_time)
}

function logFirstResponseSeconds(row) {
  const other = logOther(row)
  return normalizeFirstResponseSeconds(
    other.frt ??
      other.first_response_time ??
      other.first_response_time_ms ??
      other.first_token_time ??
      other.first_token_time_ms ??
      other.ttfb,
  )
}

function formatDurationSeconds(seconds) {
  const n = Number(seconds)
  if (!Number.isFinite(n) || n <= 0) return '-'
  if (n < 1) return `${Math.round(n * 1000)}ms`
  if (n < 10) return `${n.toFixed(1)}s`
  return `${Math.round(n)}s`
}

function logCostClass(row) {
  const amount = logAmount(row)
  if (amount >= 0.03) return 'cost-hot'
  if (amount >= 0.01) return 'cost-warm'
  return ''
}

function logLatencyClass(row) {
  const duration = logDurationSeconds(row)
  const firstResponse = logFirstResponseSeconds(row)
  if (duration >= RISK_LIMIT.latencySlow || firstResponse >= RISK_LIMIT.firstResponseSlow) return 'latency-slow'
  if (duration >= RISK_LIMIT.latencyWarn || firstResponse >= RISK_LIMIT.firstResponseWarn) return 'latency-warn'
  return ''
}

function channelText(row) {
  return row.channel_name || row.channel || '-'
}

function logTotalTokens(row) {
  return (
    (Number(row.prompt_tokens) || 0) +
    (Number(row.completion_tokens) || 0) ||
    Number(row.token_used) ||
    Number(row.tokens) ||
    0
  )
}

function riskLatencyText(row) {
  return formatDurationSeconds(logDurationSeconds(row))
}

function riskFirstResponseText(row) {
  return formatDurationSeconds(logFirstResponseSeconds(row))
}

function riskScore(row) {
  let score = 0
  const amount = logAmount(row)
  const latency = logDurationSeconds(row)
  const firstResponse = logFirstResponseSeconds(row)
  const tokens = logTotalTokens(row)
  if (amount >= RISK_LIMIT.costHot) score += 4
  else if (amount >= RISK_LIMIT.costWarm) score += 2
  if (latency >= RISK_LIMIT.latencySlow) score += 3
  else if (latency >= RISK_LIMIT.latencyWarn) score += 1
  if (firstResponse >= RISK_LIMIT.firstResponseSlow) score += 2
  else if (firstResponse >= RISK_LIMIT.firstResponseWarn) score += 1
  if (tokens >= RISK_LIMIT.tokensHeavy) score += 3
  else if (tokens >= RISK_LIMIT.tokensWarm) score += 1
  return score
}

function riskTone(row) {
  const score = riskScore(row)
  if (score >= 5) return 'danger'
  if (score >= 3) return 'warn'
  return 'notice'
}

function riskBadges(row) {
  const amount = logAmount(row)
  const latency = logDurationSeconds(row)
  const firstResponse = logFirstResponseSeconds(row)
  const tokens = logTotalTokens(row)
  const badges = []
  if (amount >= RISK_LIMIT.costHot) {
    badges.push({ key: 'cost-hot', label: '高消耗', value: formatUsd(row.quota, 4), tone: 'danger' })
  } else if (amount >= RISK_LIMIT.costWarm) {
    badges.push({ key: 'cost-warm', label: '消耗偏高', value: formatUsd(row.quota, 4), tone: 'warn' })
  }
  if (latency >= RISK_LIMIT.latencySlow) {
    badges.push({ key: 'latency-slow', label: '慢响应', value: riskLatencyText(row), tone: 'danger' })
  } else if (latency >= RISK_LIMIT.latencyWarn) {
    badges.push({ key: 'latency-warn', label: '响应偏慢', value: riskLatencyText(row), tone: 'warn' })
  }
  if (firstResponse >= RISK_LIMIT.firstResponseSlow) {
    badges.push({ key: 'first-response-slow', label: '首字慢', value: riskFirstResponseText(row), tone: 'danger' })
  } else if (firstResponse >= RISK_LIMIT.firstResponseWarn) {
    badges.push({ key: 'first-response-warn', label: '首字偏慢', value: riskFirstResponseText(row), tone: 'warn' })
  }
  if (tokens >= RISK_LIMIT.tokensHeavy) {
    badges.push({ key: 'tokens-heavy', label: '大 Token', value: formatTokens(tokens), tone: 'info' })
  } else if (tokens >= RISK_LIMIT.tokensWarm) {
    badges.push({ key: 'tokens-warm', label: 'Token 偏高', value: formatTokens(tokens), tone: 'notice' })
  }
  return badges
}

const highRiskRows = computed(() =>
  riskLogs.value
    .map((row, idx) => ({ row, idx, score: riskScore(row) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.row.created_at || 0) - (a.row.created_at || 0) || a.idx - b.idx)
    .slice(0, 6)
    .map((item) => item.row),
)

const riskStats = computed(() => {
  const stats = {
    scanned: riskLogs.value.length,
    flagged: 0,
    costHot: 0,
    latencySlow: 0,
    tokensHeavy: 0,
  }
  for (const row of riskLogs.value) {
    if (riskScore(row) > 0) stats.flagged += 1
    if (logAmount(row) >= RISK_LIMIT.costHot) stats.costHot += 1
    if (
      logDurationSeconds(row) >= RISK_LIMIT.latencySlow ||
      logFirstResponseSeconds(row) >= RISK_LIMIT.firstResponseSlow
    ) stats.latencySlow += 1
    if (logTotalTokens(row) >= RISK_LIMIT.tokensHeavy) stats.tokensHeavy += 1
  }
  return stats
})

const riskScanText = computed(() => {
  if (!riskStats.value.scanned) return '当前筛选暂无可扫描记录'
  if (!riskStats.value.flagged) return `最近 ${riskStats.value.scanned} 条未触发风险阈值`
  return `最近 ${riskStats.value.scanned} 条中 ${riskStats.value.flagged} 条需要关注`
})

const historyTotalPages = computed(() =>
  Math.max(1, Math.ceil((Number(historyTotal.value) || 0) / historyPageSize.value)),
)
const historyRangeText = computed(() => {
  if (!historyTotal.value) return '暂无记录'
  const start = (historyPage.value - 1) * historyPageSize.value + 1
  const end = Math.min(historyTotal.value, historyPage.value * historyPageSize.value)
  return `${start}-${end} / ${formatNumber(historyTotal.value)}`
})

function syncHistoryFiltersFromDashboard() {
  historyFilters.username = effectiveUsername.value || ''
  historyFilters.modelName = filters.modelName || ''
  historyFilters.channel = ''
  historyFilters.tokenName = ''
}

async function loadHistory(page = historyPage.value) {
  historyPage.value = Math.min(Math.max(1, page), historyTotalPages.value)
  historyLoading.value = true
  historyErr.value = ''
  try {
    const data = await getLogs({
      page: historyPage.value,
      pageSize: historyPageSize.value,
      type: 2,
      startTs: filters.startTs,
      endTs: filters.endTs,
      username: isPersonalMode.value ? effectiveUsername.value : historyFilters.username,
      modelName: historyFilters.modelName,
      channel: historyFilters.channel,
      tokenName: historyFilters.tokenName,
    })
    const pageData = pickPage(data)
    historyRows.value = pageData.items
    historyTotal.value = pageData.total
  } catch (e) {
    historyErr.value = e.friendlyMessage || e.message
    historyRows.value = []
    historyTotal.value = 0
  } finally {
    historyLoading.value = false
  }
}

function openHistory() {
  syncHistoryFiltersFromDashboard()
  historyPage.value = 1
  historyOpen.value = true
  loadHistory(1)
}

function applyHistoryFilters() {
  historyPage.value = 1
  loadHistory(1)
}

function clearHistoryFilters() {
  historyFilters.username = isPersonalMode.value ? effectiveUsername.value : ''
  historyFilters.modelName = ''
  historyFilters.channel = ''
  historyFilters.tokenName = ''
  historyPage.value = 1
  loadHistory(1)
}

function changeHistoryPage(delta) {
  loadHistory(historyPage.value + delta)
}

function changeHistoryPageSize(event) {
  historyPageSize.value = Number(event.target.value) || 30
  historyPage.value = 1
  loadHistory(1)
}

function pickHistoryUser(row) {
  if (isPersonalMode.value) return
  const name = logUser(row)
  if (!name || name === '-') return
  historyFilters.username = name
  applyHistoryFilters()
}

function pickHistoryModel(model) {
  if (!model) return
  historyFilters.modelName = model
  applyHistoryFilters()
}

watch(() => [filters.startTs, filters.endTs, effectiveUsername.value, filters.modelName], load)
watch(() => filters.modelName, (value) => {
  if (value !== modelDraft.value) modelDraft.value = value
})
watch(() => theme.theme, () => {}) // 图表自身响应主题
onMounted(async () => {
  if (!conn.loaded) await conn.load()
  if (isPersonalMode.value) filters.setUsername('')
  await usersStore.load(true) // 先加载用户名映射，再拉数据
  load()
})
</script>

<template>
  <div class="screen">
    <!-- 顶部标题 + 筛选栏 -->
    <header class="topbar">
      <div class="brand">
        <div class="logo">N</div>
        <div class="titles">
          <h1>new-api 用量监控大屏</h1>
          <span class="sub">
            {{ isPersonalMode ? `个人：${selectedUser || '-'}` : selectedUser ? `用户：${selectedUser}` : '全部用户' }} ·
            <template v-if="lastUpdated">更新于 {{ lastUpdated }}</template>
            <template v-else>加载中…</template>
          </span>
        </div>
      </div>
      <div class="controls">
        <div v-if="isPersonalMode" class="locked-user">
          <AppIcon name="users" :size="15" />
          <span>{{ selectedUser || '个人用户' }}</span>
        </div>
        <UserFilter v-else v-model="selectedUser" />
        <input
          :value="modelDraft"
          class="input model-input"
          placeholder="按模型筛选"
          @input="scheduleModelFilter($event.target.value)"
          @change="commitModelFilter"
          @keyup.enter="commitModelFilter"
        />
        <DateRangePicker />
        <button class="icon-btn" title="刷新" :disabled="loading" @click="load">
          <AppIcon name="refresh" :size="17" :class="{ spin: loading }" />
        </button>
        <button class="icon-btn" :title="theme.theme === 'dark' ? '切到亮色' : '切到暗色'" @click="theme.toggle">
          <AppIcon :name="theme.theme === 'dark' ? 'sun' : 'moon'" :size="17" />
        </button>
        <button class="icon-btn" title="设置" @click="drawerOpen = true">
          <AppIcon name="settings" :size="17" />
        </button>
      </div>
    </header>

    <div class="filter-summary">
      <div class="summary-label">
        <AppIcon name="filter" :size="15" />
        <span>当前筛选</span>
      </div>
      <div class="summary-chips">
        <span v-for="chip in filterChips" :key="chip.key" class="filter-chip" :class="{ removable: chip.removable }">
          <b>{{ chip.label }}</b>
          <span class="chip-value">{{ chip.value }}</span>
          <button
            v-if="chip.removable"
            class="chip-remove"
            type="button"
            :title="`移除${chip.label}筛选`"
            @click="removeFilterChip(chip.key)"
          >
            <AppIcon name="x" :size="12" />
          </button>
        </span>
      </div>
      <button v-if="hasActiveFilters" class="btn btn-sm clear-filters" type="button" @click="resetAllFilters">清空筛选</button>
    </div>

    <div v-if="errMsg" class="err card">{{ errMsg }}</div>

    <!-- KPI 行 -->
    <section class="kpis">
      <StatCard class="kpi-main" label="累计总消耗" :value="kpiTotalUsed" tone="rose" icon="money" sub="全部用户注册以来" badge="全量" />
      <StatCard class="kpi-main" label="区间消耗" :value="kpiQuota" tone="orange" icon="money" sub="当前筛选范围内" badge="核心" />
      <StatCard label="总请求数" :value="kpiRequests" tone="blue" icon="pulse" sub="区间内调用次数" />
      <StatCard label="总 Token" :value="kpiTokens" unit="Tokens" tone="green" icon="cube" sub="prompt + completion" />
      <StatCard label="活跃用户" :value="activeUsers" tone="teal" icon="users" sub="区间内有调用" />
      <div class="rate-panel card">
        <div class="rate-head">
          <AppIcon name="zap" :size="17" />
          <span>实时速率</span>
        </div>
        <div class="rate-grid">
          <div class="rate-item">
            <span>RPM</span>
            <strong class="mono">{{ kpiRpm }}</strong>
            <em>请求/分钟</em>
          </div>
          <div class="rate-item">
            <span>TPM</span>
            <strong class="mono">{{ kpiTpm }}</strong>
            <em>Token/分钟</em>
          </div>
        </div>
      </div>
    </section>

    <!-- 趋势大图 -->
    <section class="card panel">
      <div class="panel-head"><h3>用量趋势</h3><span class="panel-meta">{{ trendUnit === 'hour' ? '按小时' : '按天' }}聚合 · 消耗 / 请求数</span></div>
      <ChartBase :option="trendOption" height="300px" />
    </section>

    <!-- 分布 + 排行 -->
    <section class="grid-2">
      <div class="card panel">
        <div class="panel-head"><h3>模型消耗分布</h3><span class="panel-meta">按 ¥ 占比</span></div>
        <ChartBase :option="modelOption" height="300px" />
      </div>
      <div class="card panel">
        <div class="panel-head">
          <h3>用户用量排行</h3>
          <div class="rank-toggle">
            <button :class="{ active: rankMetric === 'quota' }" @click="rankMetric = 'quota'">消耗¥</button>
            <button :class="{ active: rankMetric === 'tokens' }" @click="rankMetric = 'tokens'">Token</button>
          </div>
        </div>
        <div class="rank">
          <div v-if="!rankRows.length" class="empty">暂无数据</div>
          <button
            v-for="(u, i) in rankRows"
            :key="u.username"
            class="rank-item"
            :class="{ active: u.username === selectedUser }"
            :disabled="isPersonalMode"
            @click="pickUser(u.username)"
          >
            <span class="rank-no" :class="`medal-${i + 1}`">
              <AppIcon v-if="i < 3" name="medal" :size="16" />
              <template v-else>{{ i + 1 }}</template>
            </span>
            <span class="rank-name">{{ u.username }}</span>
            <span class="rank-bar"><span class="rank-fill" :style="{ width: rankBarWidth(u), background: rankBarColor(i) }"></span></span>
            <span class="rank-val mono">{{ rankValText(u) }}</span>
          </button>
        </div>
        <button v-if="rankSorted.length > 8" class="rank-all-btn" @click="rankAllOpen = true">
          查看全部 {{ rankSorted.length }} 位用户 →
        </button>
      </div>
    </section>

    <!-- 模型调用占比（独立 card，横向条形图） -->
    <section class="card panel">
        <div class="panel-head">
          <h3>模型调用占比</h3>
        <span class="panel-meta">Top {{ modelRank.length }} · 按调用次数</span>
      </div>
      <div v-if="!modelRank.length" class="empty">暂无数据</div>
      <ChartBase v-else :option="modelBarOption" :height="modelBarHeight" />
    </section>

    <!-- 异常/高风险调用 -->
    <section class="card panel risk-panel">
      <div class="panel-head risk-head">
        <div class="panel-title">
          <h3>异常/高风险调用</h3>
          <span class="panel-meta">{{ riskScanText }}</span>
        </div>
        <div class="risk-counters">
          <span><b>{{ riskStats.costHot }}</b> 高消耗</span>
          <span><b>{{ riskStats.latencySlow }}</b> 慢响应</span>
          <span><b>{{ riskStats.tokensHeavy }}</b> 大 Token</span>
        </div>
      </div>
      <div v-if="loading && !riskLogs.length" class="risk-empty">
        <AppIcon name="alert" :size="20" />
        <strong>风险扫描中</strong>
        <span>正在读取当前筛选下的最近调用。</span>
      </div>
      <div v-else-if="!highRiskRows.length" class="risk-empty">
        <AppIcon name="alert" :size="20" />
        <strong>最近调用未触发风险阈值</strong>
        <span>高消耗、慢响应和大 Token 暂无明显异常。</span>
      </div>
      <div v-else class="risk-list">
        <div v-for="row in highRiskRows" :key="row.id" class="risk-row" :class="`risk-${riskTone(row)}`">
          <div class="risk-time mono">{{ formatDateTime(row.created_at) }}</div>
          <div class="risk-tags">
            <span v-for="badge in riskBadges(row)" :key="badge.key" class="risk-badge" :class="`tone-${badge.tone}`">
              {{ badge.label }} <em>{{ badge.value }}</em>
            </span>
          </div>
          <div class="risk-subject">
            <button class="table-link" :class="{ active: logUser(row) === selectedUser }" :disabled="isPersonalMode" @click="pickLogUser(row)">
              {{ logUser(row) }}
            </button>
            <button class="model-chip" :class="{ active: row.model_name === filters.modelName }" @click="pickLogModel(row.model_name)">
              {{ row.model_name || '-' }}
            </button>
          </div>
          <div class="risk-metrics">
            <span><b class="mono">{{ formatUsd(row.quota, 4) }}</b><em>消耗</em></span>
            <span><b class="mono">{{ riskLatencyText(row) }}</b><em>用时</em></span>
            <span><b class="mono">{{ riskFirstResponseText(row) }}</b><em>首字</em></span>
            <span><b class="mono">{{ formatTokens(logTotalTokens(row)) }}</b><em>Tokens</em></span>
          </div>
          <span class="badge badge-count channel-badge risk-channel">{{ channelText(row) }}</span>
        </div>
      </div>
    </section>

    <!-- 最近日志 -->
    <section class="card panel log-panel">
      <div class="panel-head">
        <h3>最近调用</h3>
        <div class="panel-actions">
          <span class="panel-meta">最新 15 条 · 点击用户或模型可快速筛选</span>
          <button class="btn btn-sm" @click="openHistory">查看全部记录</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="log-table">
          <thead>
            <tr>
              <th>时间</th><th>用户</th><th>模型</th><th class="r">Tokens</th>
              <th class="r">消耗</th><th class="r">用时/首字</th><th>渠道</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="loading"><td colspan="7" class="state">加载中…</td></tr>
            <tr v-else-if="!logs.length"><td colspan="7" class="state">当前筛选暂无调用记录</td></tr>
            <tr v-for="row in logs" v-else :key="row.id" :class="[logCostClass(row), logLatencyClass(row)]">
              <td class="mono nowrap">{{ formatDateTime(row.created_at) }}</td>
              <td>
                <button class="table-link" :class="{ active: logUser(row) === selectedUser }" :disabled="isPersonalMode" @click="pickLogUser(row)">
                  {{ logUser(row) }}
                </button>
              </td>
              <td>
                <button class="model-chip" :class="{ active: row.model_name === filters.modelName }" @click="pickLogModel(row.model_name)">
                  {{ row.model_name || '-' }}
                </button>
              </td>
              <td class="r">
                <div class="token-stack mono">
                  <span>{{ formatTokens(row.prompt_tokens) }}</span>
                  <span>{{ formatTokens(row.completion_tokens) }}</span>
                </div>
              </td>
              <td class="r mono cost-cell">{{ formatUsd(row.quota, 4) }}</td>
              <td class="r latency-cell">
                <div class="latency-stack mono">
                  <span>{{ riskLatencyText(row) }}</span>
                  <span>{{ riskFirstResponseText(row) }}</span>
                </div>
              </td>
              <td><span class="badge badge-count channel-badge">{{ channelText(row) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 完整用户排行弹窗 -->
    <transition name="fade">
      <div v-if="rankAllOpen" class="modal-mask" @click.self="rankAllOpen = false">
        <div class="modal card">
          <div class="modal-head">
            <h3>用户用量排行 · 全部 {{ rankSorted.length }} 位</h3>
            <div class="rank-toggle">
              <button :class="{ active: rankMetric === 'quota' }" @click="rankMetric = 'quota'">消耗¥</button>
              <button :class="{ active: rankMetric === 'tokens' }" @click="rankMetric = 'tokens'">Token</button>
            </div>
            <button class="icon-btn" @click="rankAllOpen = false">✕</button>
          </div>
          <div class="modal-body">
            <button
              v-for="(u, i) in rankSorted"
              :key="u.username"
              class="rank-item"
              :class="{ active: u.username === selectedUser }"
              :disabled="isPersonalMode"
              @click="pickUserFromModal(u.username)"
            >
              <span class="rank-no" :class="`medal-${i + 1}`">
                <AppIcon v-if="i < 3" name="medal" :size="15" />
                <template v-else>{{ i + 1 }}</template>
              </span>
              <span class="rank-name">{{ u.username }}</span>
              <span class="rank-bar"><span class="rank-fill" :style="{ width: rankBarWidth(u), background: rankBarColor(i) }"></span></span>
              <span class="rank-val mono">{{ rankValText(u) }}</span>
            </button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 全部调用记录弹窗 -->
    <transition name="fade">
      <div v-if="historyOpen" class="modal-mask" @click.self="historyOpen = false">
        <div class="history-modal card">
          <div class="modal-head">
            <h3>全部调用记录</h3>
            <span class="history-count">{{ historyRangeText }}</span>
            <button class="icon-btn" title="关闭" @click="historyOpen = false">✕</button>
          </div>

          <div class="history-filters">
            <input
              v-model.trim="historyFilters.username"
              class="input"
              placeholder="用户名"
              :disabled="isPersonalMode"
              @keyup.enter="applyHistoryFilters"
            />
            <input
              v-model.trim="historyFilters.modelName"
              class="input"
              placeholder="模型"
              @keyup.enter="applyHistoryFilters"
            />
            <input
              v-model.trim="historyFilters.channel"
              class="input"
              placeholder="渠道"
              @keyup.enter="applyHistoryFilters"
            />
            <input
              v-model.trim="historyFilters.tokenName"
              class="input"
              placeholder="令牌"
              @keyup.enter="applyHistoryFilters"
            />
            <button class="btn btn-primary btn-sm" :disabled="historyLoading" @click="applyHistoryFilters">筛选</button>
            <button class="btn btn-sm" :disabled="historyLoading" @click="clearHistoryFilters">清空</button>
          </div>

          <div v-if="historyErr" class="history-error">{{ historyErr }}</div>

          <div class="history-table table-scroll">
            <table class="log-table">
              <thead>
                <tr>
                  <th>时间</th><th>用户</th><th>模型</th><th class="r">Tokens</th>
                  <th class="r">消耗</th><th class="r">用时/首字</th><th>渠道</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="historyLoading"><td colspan="7" class="state">加载中…</td></tr>
                <tr v-else-if="!historyRows.length"><td colspan="7" class="state">暂无匹配记录</td></tr>
                <tr v-for="row in historyRows" v-else :key="row.id" :class="[logCostClass(row), logLatencyClass(row)]">
                  <td class="mono nowrap">{{ formatDateTime(row.created_at) }}</td>
                  <td>
                    <button class="table-link" :disabled="isPersonalMode" @click="pickHistoryUser(row)">
                      {{ logUser(row) }}
                    </button>
                  </td>
                  <td>
                    <button class="model-chip" @click="pickHistoryModel(row.model_name)">
                      {{ row.model_name || '-' }}
                    </button>
                  </td>
                  <td class="r">
                    <div class="token-stack mono">
                      <span>{{ formatTokens(row.prompt_tokens) }}</span>
                      <span>{{ formatTokens(row.completion_tokens) }}</span>
                    </div>
                  </td>
                  <td class="r mono cost-cell">{{ formatUsd(row.quota, 4) }}</td>
                  <td class="r latency-cell">
                    <div class="latency-stack mono">
                      <span>{{ riskLatencyText(row) }}</span>
                      <span>{{ riskFirstResponseText(row) }}</span>
                    </div>
                  </td>
                  <td><span class="badge badge-count channel-badge">{{ channelText(row) }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="history-footer">
            <div class="page-size">
              每页
              <select class="select" :value="historyPageSize" @change="changeHistoryPageSize">
                <option value="30">30</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
              条
            </div>
            <div class="pager">
              <button class="btn btn-sm" :disabled="historyLoading || historyPage <= 1" @click="changeHistoryPage(-1)">上一页</button>
              <span class="mono">{{ historyPage }} / {{ historyTotalPages }}</span>
              <button class="btn btn-sm" :disabled="historyLoading || historyPage >= historyTotalPages" @click="changeHistoryPage(1)">下一页</button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <SettingsDrawer :open="drawerOpen" @close="drawerOpen = false" />
  </div>
</template>

<style scoped>
.screen {
  min-height: 100vh;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 24px 32px;
  max-width: 1600px;
  margin: 0 auto;
  overflow-x: hidden;
}
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  position: sticky;
  top: 0;
  z-index: 30;
  padding: 14px 18px;
  background: var(--glass-bg);
  backdrop-filter: blur(var(--glass-blur));
  -webkit-backdrop-filter: blur(var(--glass-blur));
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
}
.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.logo {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--primary-color);
  color: var(--primary-contrast);
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 18px;
}
.titles h1 {
  font-size: 18px;
  margin: 0;
  line-height: 1.2;
}
.titles .sub {
  font-size: 12px;
  color: var(--text-tertiary);
}
.controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.model-input {
  width: 150px;
}
.locked-user {
  width: 220px;
  height: 38px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-md);
  background: var(--bg-quinary);
  color: var(--text-secondary);
  font-size: 13px;
}
.locked-user span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.locked-user svg {
  flex-shrink: 0;
  color: var(--primary-active);
}
.filter-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  padding: 0 4px;
}
.summary-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.summary-label svg {
  color: var(--primary-active);
}
.summary-chips {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
}
.filter-chip {
  min-width: 0;
  max-width: 100%;
  height: 30px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-size: 12px;
  box-shadow: var(--shadow);
}
.filter-chip b {
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}
.chip-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.filter-chip.removable {
  padding-right: 6px;
}
.chip-remove {
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  flex-shrink: 0;
}
.chip-remove:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.clear-filters {
  margin-left: auto;
  flex-shrink: 0;
}
.icon-btn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 1px solid var(--border-color);
  background: var(--bg-secondary);
  color: var(--text-secondary);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: all 0.15s ease;
}
.icon-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.spin {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.err {
  padding: 12px 16px;
  color: var(--error-color);
  background: var(--bg-error-light);
  border-color: var(--failure-badge-border);
}
.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.kpi-main {
  grid-column: span 2;
}
.kpi-main :deep(.value) {
  font-size: 30px;
}
.rate-panel {
  grid-column: span 1;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.rate-head {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
}
.rate-head svg {
  color: #8b5cf6;
}
.rate-grid {
  display: grid;
  gap: 8px;
}
.rate-item {
  display: grid;
  grid-template-columns: 42px 1fr;
  align-items: baseline;
  column-gap: 8px;
  row-gap: 1px;
}
.rate-item span {
  color: var(--text-tertiary);
  font-size: 11px;
  letter-spacing: 0;
}
.rate-item strong {
  color: var(--text-primary);
  font-size: 18px;
  line-height: 1.1;
  text-align: right;
}
.rate-item em {
  grid-column: 2;
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
  text-align: right;
}
.panel {
  padding: 16px 18px;
}
.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}
.panel-head h3 {
  font-size: 15px;
  margin: 0;
}
.panel-meta {
  color: var(--text-tertiary);
  font-size: 12px;
}
.panel-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.rank {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
}
.rank-toggle {
  display: inline-flex;
  gap: 2px;
  background: var(--bg-tertiary);
  border-radius: var(--radius-sm);
  padding: 2px;
}
.rank-toggle button {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  padding: 3px 10px;
  border-radius: calc(var(--radius-sm) - 2px);
  cursor: pointer;
}
.rank-toggle button.active {
  background: var(--primary-color);
  color: var(--primary-contrast);
}
.rank-all-btn {
  width: 100%;
  margin-top: 8px;
  padding: 8px;
  border: 1px dashed var(--border-primary);
  background: transparent;
  color: var(--text-secondary);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 13px;
  transition: all 0.15s ease;
}
.rank-all-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 24px;
}
.modal {
  width: 560px;
  max-width: 100%;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  box-shadow: var(--floating-shadow);
}
.modal-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 18px;
  border-bottom: 1px solid var(--border-color);
}
.modal-head h3 {
  margin: 0;
  font-size: 15px;
  flex: 1;
}
.modal-body {
  overflow-y: auto;
  padding: 10px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.history-modal {
  width: min(1180px, calc(100vw - 48px));
  max-height: 84vh;
  display: flex;
  flex-direction: column;
  box-shadow: var(--floating-shadow);
}
.history-count {
  color: var(--text-tertiary);
  font-size: 12px;
  margin-right: 4px;
}
.history-filters {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) minmax(120px, 1fr) minmax(100px, 0.8fr) minmax(100px, 0.8fr) auto auto;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-quinary);
}
.history-error {
  margin: 12px 18px 0;
  color: var(--error-color);
  background: var(--bg-error-light);
  border: 1px solid var(--failure-badge-border);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  font-size: 12px;
}
.history-table {
  flex: 1;
  max-height: none;
  min-height: 280px;
  border-bottom: 1px solid var(--border-color);
}
.history-table .log-table th:first-child,
.history-table .log-table td:first-child {
  padding-left: 18px;
}
.history-table .log-table th:last-child,
.history-table .log-table td:last-child {
  padding-right: 18px;
}
.history-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
}
.page-size,
.pager {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 12px;
}
.page-size .select {
  height: 30px;
  padding: 0 8px;
}
.pager span {
  color: var(--text-primary);
  min-width: 64px;
  text-align: center;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.18s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.empty {
  text-align: center;
  color: var(--text-tertiary);
  padding: 50px 0;
}
.rank-item {
  display: grid;
  grid-template-columns: 24px 110px 1fr 72px;
  align-items: center;
  gap: 10px;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 6px 6px;
  border-radius: var(--radius-sm);
}
.rank-item:hover {
  background: var(--bg-hover);
}
.rank-item:disabled {
  cursor: default;
}
.rank-item:disabled:hover {
  background: transparent;
}
.rank-item.active {
  background: var(--primary-soft);
}
.rank-no {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  font-size: 12px;
}
.rank-no.medal-1 {
  color: #f5b50a;
}
.rank-no.medal-2 {
  color: #9ca3af;
}
.rank-no.medal-3 {
  color: #c77b3b;
}
.rank-name {
  font-size: 13px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rank-bar {
  height: 8px;
  background: var(--bg-tertiary);
  border-radius: 999px;
  overflow: hidden;
}
.rank-fill {
  display: block;
  height: 100%;
  background: var(--primary-color);
  border-radius: 999px;
}
.rank-val {
  font-size: 12px;
  text-align: right;
  color: var(--text-secondary);
}
.panel-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.panel-title h3 {
  flex-shrink: 0;
}
.risk-panel {
  padding-bottom: 14px;
}
.risk-head {
  align-items: center;
  gap: 12px;
}
.risk-counters {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}
.risk-counters span {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.risk-counters b {
  color: var(--text-primary);
  font-size: 13px;
}
.risk-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.risk-row {
  display: grid;
  grid-template-columns: 150px minmax(190px, 1fr) minmax(230px, 1.05fr) minmax(280px, 0.95fr) auto;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-color);
  border-left-width: 3px;
  border-radius: var(--radius-md);
  background: var(--bg-quinary);
}
.risk-row.risk-danger {
  border-left-color: var(--error-color);
  background: color-mix(in srgb, var(--error-color) 7%, var(--bg-quinary));
}
.risk-row.risk-warn {
  border-left-color: var(--warning-color);
  background: color-mix(in srgb, var(--warning-color) 7%, var(--bg-quinary));
}
.risk-row.risk-notice {
  border-left-color: #3b82f6;
}
.risk-time {
  color: var(--text-tertiary);
  font-size: 12px;
  white-space: nowrap;
}
.risk-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}
.risk-badge {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  max-width: 100%;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.risk-badge em {
  color: var(--text-primary);
  font-style: normal;
  font-variant-numeric: tabular-nums;
}
.risk-badge.tone-danger {
  color: var(--failure-badge-text);
  border-color: var(--failure-badge-border);
  background: var(--failure-badge-bg);
}
.risk-badge.tone-warn {
  color: #b45309;
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.12);
}
.risk-badge.tone-info {
  color: #1d4ed8;
  border-color: rgba(59, 130, 246, 0.32);
  background: rgba(59, 130, 246, 0.11);
}
.risk-badge.tone-notice {
  color: var(--primary-active);
  border-color: var(--border-primary);
  background: var(--primary-soft);
}
.risk-subject {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.risk-subject .table-link {
  flex: 0 1 94px;
}
.risk-subject .model-chip {
  flex: 1 1 auto;
  max-width: 210px;
}
.risk-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
}
.risk-metrics span {
  display: grid;
  gap: 2px;
  min-width: 0;
  text-align: right;
}
.risk-metrics b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
  font-size: 12px;
}
.risk-metrics em {
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
}
.risk-channel {
  justify-self: end;
}
.risk-empty {
  min-height: 108px;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 6px;
  color: var(--text-tertiary);
  text-align: center;
}
.risk-empty svg {
  color: var(--warning-color);
}
.risk-empty strong {
  color: var(--text-secondary);
  font-size: 13px;
}
.risk-empty span {
  font-size: 12px;
}
.log-panel {
  padding-bottom: 10px;
}
.table-scroll {
  width: 100%;
  min-width: 0;
  max-height: 560px;
  overflow: auto;
}
.log-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13px;
}
.log-table th {
  position: sticky;
  top: 0;
  z-index: 2;
  text-align: left;
  padding: 9px 12px;
  color: var(--text-secondary);
  font-weight: 600;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
  white-space: nowrap;
}
.log-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-color);
  vertical-align: middle;
}
.log-table tbody tr:last-child td {
  border-bottom: none;
}
.log-table tbody tr {
  transition: background 0.15s ease;
}
.log-table tbody tr:hover td {
  background: var(--bg-hover);
}
.log-table tbody tr.cost-hot td {
  background: color-mix(in srgb, #f59e0b 7%, var(--bg-secondary));
}
.log-table tbody tr.cost-hot:hover td {
  background: color-mix(in srgb, #f59e0b 12%, var(--bg-secondary));
}
.log-table .r {
  text-align: right;
}
.table-link,
.model-chip {
  border: none;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  font: inherit;
  padding: 0;
}
.table-link {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.table-link:hover,
.table-link.active {
  color: var(--primary-active);
}
.table-link:disabled {
  cursor: default;
}
.table-link:disabled:hover {
  color: var(--text-primary);
}
.model-chip {
  max-width: 190px;
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 3px 8px;
  color: #5b21b6;
  background: rgba(139, 92, 246, 0.12);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-chip:hover,
.model-chip.active {
  background: rgba(139, 92, 246, 0.2);
  color: #6d28d9;
}
.token-stack {
  display: inline-flex;
  justify-content: flex-end;
  gap: 6px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.token-stack span:first-child::after {
  content: "/";
  margin-left: 6px;
  color: var(--text-quaternary);
}
.latency-stack {
  display: inline-flex;
  justify-content: flex-end;
  gap: 6px;
  white-space: nowrap;
}
.latency-stack span:first-child {
  color: var(--text-primary);
  font-weight: 600;
}
.latency-stack span:first-child::after {
  content: "/";
  margin-left: 6px;
  color: var(--text-quaternary);
  font-weight: 400;
}
.latency-stack span:last-child {
  color: var(--text-secondary);
}
.cost-cell {
  color: var(--text-primary);
  font-weight: 600;
}
.cost-warm .cost-cell {
  color: #b45309;
}
.cost-hot .cost-cell {
  color: #d97706;
}
.latency-cell {
  color: var(--text-secondary);
}
.latency-warn .latency-cell {
  color: #b45309;
}
.latency-warn .latency-stack span:first-child {
  color: #b45309;
}
.latency-slow .latency-cell {
  color: var(--error-color);
  font-weight: 600;
}
.latency-slow .latency-stack span:first-child {
  color: var(--error-color);
}
.channel-badge {
  white-space: nowrap;
}
.nowrap {
  white-space: nowrap;
}
.state {
  text-align: center;
  color: var(--text-tertiary);
  padding: 30px 0;
}
@media (max-width: 1200px) {
  .risk-row {
    grid-template-columns: 140px minmax(160px, 1fr) minmax(210px, 1fr);
  }
  .risk-metrics {
    grid-column: 2 / 4;
  }
  .risk-channel {
    grid-column: 1;
    grid-row: 2;
    justify-self: start;
  }
}
@media (max-width: 900px) {
  .filter-summary {
    align-items: flex-start;
  }
  .summary-chips {
    width: 100%;
    flex-basis: calc(100% - 96px);
  }
  .clear-filters {
    margin-left: 0;
  }
  .kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .kpi-main,
  .rate-panel {
    grid-column: span 2;
  }
  .grid-2 {
    grid-template-columns: 1fr;
  }
  .risk-head,
  .panel-title {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }
  .risk-counters {
    justify-content: flex-start;
  }
  .risk-row {
    grid-template-columns: 132px minmax(0, 1fr);
  }
  .risk-tags,
  .risk-subject,
  .risk-metrics,
  .risk-channel {
    grid-column: 2;
  }
  .risk-channel {
    grid-row: auto;
    justify-self: start;
  }
  .history-filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .history-filters .btn {
    width: 100%;
  }
}
@media (max-width: 640px) {
  .kpis {
    grid-template-columns: 1fr;
  }
  .kpi-main,
  .rate-panel {
    grid-column: span 1;
  }
  .panel-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 3px;
  }
  .filter-summary {
    flex-direction: column;
    gap: 8px;
  }
  .summary-chips,
  .clear-filters {
    width: 100%;
  }
  .filter-chip {
    max-width: 100%;
  }
  .risk-row {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .risk-time,
  .risk-tags,
  .risk-subject,
  .risk-metrics,
  .risk-channel {
    grid-column: auto;
  }
  .risk-metrics span {
    text-align: left;
  }
  .history-modal {
    width: calc(100vw - 24px);
    max-height: 88vh;
  }
  .history-filters {
    grid-template-columns: 1fr;
  }
  .history-footer {
    align-items: stretch;
    flex-direction: column;
  }
  .pager {
    justify-content: space-between;
  }
}
</style>
