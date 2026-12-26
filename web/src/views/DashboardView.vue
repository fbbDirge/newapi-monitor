<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useFiltersStore } from '@/stores/filters'
import { useThemeStore } from '@/stores/theme'
import { useUsersStore } from '@/stores/users'
import { useConnectionStore } from '@/stores/connection'
import { getDashboardSummary, getKeyRanking, getLogs, pickPage } from '@/api/newapi'
import { formatUsd, formatNumber, formatTokens, quotaToUsd } from '@/utils/quota'
import { formatDay, formatHour, formatDayHour, formatDateTime, bucketUnit, startOfDay, shanghaiDateOffset } from '@/utils/time'
import StatCard from '@/components/StatCard.vue'
import UserFilter from '@/components/UserFilter.vue'
import DateRangePicker from '@/components/DateRangePicker.vue'
import DateRangeBox from '@/components/DateRangeBox.vue'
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
const lastUpdated = ref('')
const drawerOpen = ref(false)
const historyOpen = ref(false)
const historyLoading = ref(false)
const historyErr = ref('')
const historyRows = ref([])
const historyTotal = ref(0)
const historyPage = ref(1)
const historyPageSize = ref(30)
const keyRowsRaw = ref([])
const keyLoading = ref(false)
const keyErr = ref('')
const keyWarning = ref('')
const keyScope = ref('current')
const keySource = ref('')
const keyDbConfigured = ref(false)
const keyHermes = ref({ configured: false, platforms: [], warnings: [] })
const keyMetric = ref('used') // used | remain | recent
const keyAllOpen = ref(false)
const keyAllPage = ref(1)
const keyAllPageSize = ref(50)
const historyFilters = reactive({
  username: '',
  modelName: '',
  channel: '',
  tokenName: '',
})
const keyAllFilters = reactive({
  keyword: '',
  owner: '',
  hermes: '',
  binding: '',
  usage: '',
  status: '',
  group: '',
  startDate: shanghaiDateOffset(-6),
  endDate: shanghaiDateOffset(0),
})
const keyAllSort = reactive({ field: '', dir: -1 }) // field: today | yesterday | 7d | range | used; dir: -1 降序 / 1 升序
const KEY_SORT_FIELDS = {
  today: 'todayQuota',
  yesterday: 'yesterdayQuota',
  '7d': 'sevenDayQuota',
  range: 'rangeQuota',
  used: 'usedQuota',
}
function toggleKeyAllSort(field) {
  if (keyAllSort.field !== field) {
    keyAllSort.field = field
    keyAllSort.dir = -1
  } else if (keyAllSort.dir === -1) {
    keyAllSort.dir = 1
  } else {
    keyAllSort.field = ''
    keyAllSort.dir = -1
  }
  keyAllPage.value = 1
}
function keySortArrow(field) {
  if (keyAllSort.field !== field) return '↕'
  return keyAllSort.dir === -1 ? '↓' : '↑'
}

const DEFAULT_PRESET = '7d'
const PRESET_LABELS = {
  today: '今天',
  '7d': '近7天',
  '14d': '近14天',
  '30d': '近30天',
  custom: '自定义',
}
const RISK_LIMIT = {
  latencySlow: 15,
  latencyWarn: 8,
  firstResponseSlow: 5,
  firstResponseWarn: 2.5,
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
    logs.value = pickPage(logData).items.slice(0, 15)
    lastUpdated.value = new Date().toLocaleTimeString('zh-CN')
  } catch (e) {
    errMsg.value = e.friendlyMessage || e.message
    stat.value = null
    daily.value = []
    byUser.value = []
    logs.value = []
  } finally {
    loading.value = false
  }
}

async function loadKeys({ refresh = false } = {}) {
  keyLoading.value = true
  keyErr.value = ''
  keyWarning.value = ''
  try {
    const pageSize = 500
    const maxPages = 20
    let page = 1
    let total = 0
    const items = []
    do {
      const data = await getKeyRanking({
        page,
        pageSize,
        sort: keyMetric.value,
        refresh: refresh && page === 1,
        startDate: keyAllFilters.startDate,
        endDate: keyAllFilters.endDate,
      })
      const pageData = pickPage(data)
      items.push(...pageData.items)
      total = Number(pageData.total) || items.length
      keyScope.value = data.scope || 'current'
      keySource.value = data.source || ''
      keyDbConfigured.value = !!data.dbConfigured
      keyWarning.value = data.warning || ''
      keyHermes.value = data.hermes || { configured: false, platforms: [], warnings: [] }
      page += 1
    } while (items.length < total && page <= maxPages)
    keyRowsRaw.value = items.filter(Boolean)
  } catch (e) {
    keyErr.value = e.friendlyMessage || e.message
    keyRowsRaw.value = []
  } finally {
    keyLoading.value = false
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

const keyRows = computed(() =>
  keyRowsRaw.value.map((row) => ({
    ...row,
    ownerName: row.owner_username || row.owner_display_name || (row.owner_user_id ? `用户 #${row.owner_user_id}` : '-'),
    ownerSub: row.owner_display_name && row.owner_display_name !== row.owner_username ? row.owner_display_name : '',
    ownerId: Number(row.owner_user_id || row.user_id) || 0,
    nameText: row.name || `Key #${row.id || '-'}`,
    keyText: row.key || '已隐藏',
    usedQuota: Number(row.used_quota) || 0,
    remainQuota: Number(row.remain_quota) || 0,
    accessedAt: Number(row.accessed_time) || 0,
    createdAt: Number(row.created_time) || 0,
    expiredAt: Number(row.expired_time) || 0,
    unlimited: Boolean(row.unlimited_quota),
    todayQuota: Number(row.today_quota) || 0,
    yesterdayQuota: Number(row.yesterday_quota) || 0,
    sevenDayQuota: Number(row.seven_day_quota) || 0,
    rangeQuota: Number(row.range_quota) || 0,
    hermesAssignments: Array.isArray(row.hermes_assignments) ? row.hermes_assignments : [],
  })),
)
const keyStats = computed(() => ({
  total: keyRows.value.length,
  owners: new Set(keyRows.value.map((row) => row.ownerId).filter(Boolean)).size,
  active: keyRows.value.filter((row) => Number(row.status) === 1).length,
  unlimited: keyRows.value.filter((row) => row.unlimited).length,
  usedQuota: keyRows.value.reduce((s, row) => s + row.usedQuota, 0),
  remainQuota: keyRows.value.reduce((s, row) => s + (row.unlimited ? 0 : row.remainQuota), 0),
  boundKeys: keyRows.value.filter((row) => row.hermesAssignments.length).length,
  containers: new Set(
    keyRows.value.flatMap((row) => row.hermesAssignments.map((item) => `${item.docker_host}/${item.container_name}`)),
  ).size,
  todayQuota: keyRows.value.reduce((sum, row) => sum + row.todayQuota, 0),
  yesterdayQuota: keyRows.value.reduce((sum, row) => sum + row.yesterdayQuota, 0),
  sevenDayQuota: keyRows.value.reduce((sum, row) => sum + row.sevenDayQuota, 0),
  rangeQuota: keyRows.value.reduce((sum, row) => sum + row.rangeQuota, 0),
}))
const keyHermesWarnings = computed(() => keyHermes.value?.warnings || [])
const keyRangeLabel = computed(() => {
  const start = keyAllFilters.startDate || '-'
  const end = keyAllFilters.endDate || '-'
  return start === end ? start : `${start} 至 ${end}`
})
const keyMetricLabel = computed(() => {
  if (keyMetric.value === 'remain') return '按余额排序'
  if (keyMetric.value === 'recent') return '按最近调用排序'
  return '按已用排序'
})
const keyScopeText = computed(() => (keyScope.value === 'all' ? '全部用户 Key' : '当前账号 Key'))
const keySorted = computed(() => {
  const key = keyMetric.value
  return [...keyRows.value].sort((a, b) => {
    if (key === 'remain') {
      if (a.unlimited !== b.unlimited) return a.unlimited ? -1 : 1
      return (b.remainQuota || 0) - (a.remainQuota || 0)
    }
    if (key === 'recent') return (b.accessedAt || 0) - (a.accessedAt || 0)
    return (b.usedQuota || 0) - (a.usedQuota || 0)
  })
})
const keyRankRows = computed(() => keySorted.value.slice(0, 10))
const keyPreviewText = computed(() => {
  if (!keyRows.value.length) return '暂无 Key'
  return `预览前 ${Math.min(10, keyRows.value.length)} 条 / 共 ${formatNumber(keyRows.value.length)} 条`
})
const keyAllFilteredRows = computed(() => {
  const keyword = keyAllFilters.keyword.trim().toLowerCase()
  const owner = keyAllFilters.owner.trim().toLowerCase()
  const hermes = keyAllFilters.hermes.trim().toLowerCase()
  const group = keyAllFilters.group.trim().toLowerCase()
  const status = keyAllFilters.status
  const binding = keyAllFilters.binding
  const usage = keyAllFilters.usage
  const rows = keySorted.value.filter((row) => {
    if (status && String(row.status) !== status) return false
    if (binding === 'bound' && !row.hermesAssignments.length) return false
    if (binding === 'unbound' && row.hermesAssignments.length) return false
    if (usage === 'used' && row.rangeQuota <= 0) return false
    if (usage === 'unused' && row.rangeQuota > 0) return false
    if (owner) {
      const ownerText = `${row.ownerName} ${row.ownerSub} ${row.ownerId}`.toLowerCase()
      if (!ownerText.includes(owner)) return false
    }
    if (group && !String(row.group || '').toLowerCase().includes(group)) return false
    if (hermes) {
      const hermesText = row.hermesAssignments
        .map((item) => `${item.usage_name} ${item.username} ${item.instance_name} ${item.container_name} ${item.docker_host} ${item.platform_name}`)
        .join(' ')
        .toLowerCase()
      if (!hermesText.includes(hermes)) return false
    }
    if (keyword) {
      const text = `${row.nameText} ${row.keyText} ${row.id || ''}`.toLowerCase()
      if (!text.includes(keyword)) return false
    }
    return true
  })
  const sortKey = KEY_SORT_FIELDS[keyAllSort.field]
  if (sortKey) {
    rows.sort((a, b) => (keyAllSort.dir === 1 ? a[sortKey] - b[sortKey] : b[sortKey] - a[sortKey]))
  }
  return rows
})
const keyFilteredUsageStats = computed(() => ({
  todayQuota: keyAllFilteredRows.value.reduce((sum, row) => sum + row.todayQuota, 0),
  yesterdayQuota: keyAllFilteredRows.value.reduce((sum, row) => sum + row.yesterdayQuota, 0),
  sevenDayQuota: keyAllFilteredRows.value.reduce((sum, row) => sum + row.sevenDayQuota, 0),
  rangeQuota: keyAllFilteredRows.value.reduce((sum, row) => sum + row.rangeQuota, 0),
}))
const keyAllTotalPages = computed(() =>
  Math.max(1, Math.ceil((Number(keyAllFilteredRows.value.length) || 0) / keyAllPageSize.value)),
)
const keyAllRows = computed(() => {
  const page = Math.min(Math.max(1, keyAllPage.value), keyAllTotalPages.value)
  const start = (page - 1) * keyAllPageSize.value
  return keyAllFilteredRows.value.slice(start, start + keyAllPageSize.value)
})
const keyAllRangeText = computed(() => {
  const total = keyAllFilteredRows.value.length
  if (!total) return '暂无 Key'
  const page = Math.min(Math.max(1, keyAllPage.value), keyAllTotalPages.value)
  const start = (page - 1) * keyAllPageSize.value + 1
  const end = Math.min(total, page * keyAllPageSize.value)
  return `${start}-${end} / ${formatNumber(total)}`
})
function keyStatusText(status) {
  const map = { 1: '启用', 2: '禁用', 3: '过期', 4: '耗尽' }
  return map[Number(status)] || '未知'
}
function keyStatusTone(status) {
  const map = { 1: 'ok', 2: 'off', 3: 'warn', 4: 'danger' }
  return map[Number(status)] || 'off'
}
// 耗尽但余额已充值：new-api 不会自动恢复状态，需要手动启用
function keyStatusInfo(row) {
  const status = Number(row.status)
  if (status === 4 && !row.unlimited && row.remainQuota > 0) {
    return {
      text: '耗尽·未启用',
      tone: 'warn',
      hint: `余额已充值（${formatUsd(row.remainQuota)}）。new-api 耗尽后不会自动恢复状态，需在 new-api 管理后台手动启用，否则该 Key 仍会被拒绝`,
    }
  }
  return { text: keyStatusText(status), tone: keyStatusTone(status), hint: '' }
}
function keyRemainText(row) {
  return row.unlimited ? '无限额' : formatUsd(row.remainQuota)
}
function openKeyAll() {
  keyAllPage.value = 1
  keyAllOpen.value = true
}
function applyKeyAllFilters() {
  keyAllPage.value = 1
}
function clearKeyAllFilters() {
  keyAllFilters.keyword = ''
  keyAllFilters.owner = ''
  keyAllFilters.hermes = ''
  keyAllFilters.binding = ''
  keyAllFilters.usage = ''
  keyAllFilters.status = ''
  keyAllFilters.group = ''
  keyAllFilters.startDate = shanghaiDateOffset(-6)
  keyAllFilters.endDate = shanghaiDateOffset(0)
  keyAllPage.value = 1
  loadKeys()
}
function onKeyDateChange({ startDate, endDate }) {
  keyAllFilters.startDate = startDate
  keyAllFilters.endDate = endDate
  applyKeyDateFilters()
}
function applyKeyDateFilters() {
  if (keyAllFilters.startDate && keyAllFilters.endDate && keyAllFilters.startDate > keyAllFilters.endDate) {
    keyAllFilters.endDate = keyAllFilters.startDate
  }
  keyAllPage.value = 1
  loadKeys()
}
function changeKeyAllPage(delta) {
  keyAllPage.value = Math.min(Math.max(1, keyAllPage.value + delta), keyAllTotalPages.value)
}
function changeKeyAllPageSize(event) {
  keyAllPageSize.value = Number(event.target.value) || 50
  keyAllPage.value = 1
}
function filterKeyOwner(row) {
  keyAllFilters.owner = row.ownerName === '-' ? '' : row.ownerName
  applyKeyAllFilters()
}

function hermesPrimary(row) {
  return row.hermesAssignments[0] || null
}

function hermesUserText(row) {
  const item = hermesPrimary(row)
  return item?.usage_name || item?.username || (item?.user_id ? `用户 ${String(item.user_id).slice(0, 8)}` : '-')
}

function hermesInstanceText(row) {
  const item = hermesPrimary(row)
  if (!item) return '未绑定 Hermes'
  return item.instance_name || item.container_name || '已绑定实例'
}

function keyBindingText(row) {
  return row.hermesAssignments.length ? '已绑定' : '未绑定'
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
watch(() => keyMetric.value, () => {
  keyAllPage.value = 1
  if (!keyLoading.value) loadKeys()
})
watch(() => filters.modelName, (value) => {
  if (value !== modelDraft.value) modelDraft.value = value
})
watch(() => theme.theme, () => {}) // 图表自身响应主题
onMounted(async () => {
  if (!conn.loaded) await conn.load()
  if (isPersonalMode.value) filters.setUsername('')
  await usersStore.load(true) // 先加载用户名映射，再拉数据
  loadKeys()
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

    <!-- Key 排名 -->
    <section class="card panel key-panel">
      <div class="panel-head key-head">
        <div class="panel-title">
          <h3>Key 排名与余额</h3>
          <span class="panel-meta">{{ keyMetricLabel }} · {{ keyScopeText }}</span>
        </div>
        <div class="panel-actions">
          <div class="rank-toggle">
            <button :class="{ active: keyMetric === 'used' }" @click="keyMetric = 'used'">消耗</button>
            <button :class="{ active: keyMetric === 'remain' }" @click="keyMetric = 'remain'">余额</button>
            <button :class="{ active: keyMetric === 'recent' }" @click="keyMetric = 'recent'">最近</button>
          </div>
          <button class="btn btn-primary btn-sm" :disabled="keyLoading || !keyRows.length" @click="openKeyAll">
            查看全部 Key
          </button>
          <button class="btn btn-sm" :disabled="keyLoading" @click="loadKeys({ refresh: true })">
            {{ keyLoading ? '刷新中' : '刷新' }}
          </button>
        </div>
      </div>
      <div class="key-summary">
        <div class="key-summary-item"><span>Key 总数</span><strong class="mono">{{ formatNumber(keyStats.total) }}</strong></div>
        <div class="key-summary-item"><span>所属用户</span><strong class="mono">{{ formatNumber(keyStats.owners) }}</strong></div>
        <div class="key-summary-item"><span>启用</span><strong class="mono">{{ formatNumber(keyStats.active) }}</strong></div>
        <div class="key-summary-item"><span>无限额</span><strong class="mono">{{ formatNumber(keyStats.unlimited) }}</strong></div>
        <div class="key-summary-item"><span>累计消耗</span><strong class="mono">{{ formatUsd(keyStats.usedQuota) }}</strong></div>
        <div class="key-summary-item"><span>有限余额</span><strong class="mono">{{ formatUsd(keyStats.remainQuota) }}</strong></div>
        <div class="key-summary-item"><span>已绑定 Hermes</span><strong class="mono">{{ formatNumber(keyStats.boundKeys) }}</strong></div>
        <div class="key-summary-item"><span>使用容器</span><strong class="mono">{{ formatNumber(keyStats.containers) }}</strong></div>
      </div>
      <div class="key-period-summary">
        <div><span>今天消耗</span><strong class="mono">{{ formatUsd(keyStats.todayQuota) }}</strong></div>
        <div><span>昨天消耗</span><strong class="mono">{{ formatUsd(keyStats.yesterdayQuota) }}</strong></div>
        <div><span>近 7 天消耗</span><strong class="mono">{{ formatUsd(keyStats.sevenDayQuota) }}</strong></div>
      </div>
      <div v-if="keyWarning" class="key-warning">{{ keyWarning }}</div>
      <div v-for="warning in keyHermesWarnings" :key="warning" class="key-warning">{{ warning }}</div>
      <div v-if="keyErr" class="key-error">{{ keyErr }}</div>
      <div class="table-scroll key-table">
        <table class="log-table">
          <thead>
            <tr>
              <th>排名</th><th>所属用户</th><th>Key</th><th>Hermes 使用</th><th>Docker / 容器</th><th>状态</th><th>分组</th>
              <th class="r">余额</th><th class="r">累计消耗</th><th class="r">最近使用</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="keyLoading"><td colspan="10" class="state">加载中…</td></tr>
            <tr v-else-if="!keyRankRows.length"><td colspan="10" class="state">暂无 Key 数据</td></tr>
            <tr v-for="(row, i) in keyRankRows" v-else :key="row.id || row.keyText">
              <td>
                <span class="key-rank-no" :class="`medal-${i + 1}`">
                  <AppIcon v-if="i < 3" name="medal" :size="15" />
                  <template v-else>{{ i + 1 }}</template>
                </span>
              </td>
              <td>
                <div class="key-owner-cell">
                  <strong>{{ row.ownerName }}</strong>
                  <span v-if="row.ownerSub">{{ row.ownerSub }}</span>
                </div>
              </td>
              <td>
                <div class="key-name-cell" :title="`${row.nameText}\n${row.keyText}`">
                  <strong>{{ row.nameText }}</strong>
                  <span class="mono">{{ row.keyText }}</span>
                </div>
              </td>
              <td>
                <div class="key-hermes-cell" :title="row.hermesAssignments.map((item) => `${item.username || '-'} · ${item.instance_name || '-'} · ${item.container_name || '-'}`).join('\n')">
                  <strong>{{ hermesUserText(row) }}</strong>
                  <span>{{ hermesInstanceText(row) }}<template v-if="row.hermesAssignments.length > 1"> +{{ row.hermesAssignments.length - 1 }}</template></span>
                </div>
              </td>
              <td>
                <div v-if="hermesPrimary(row)" class="key-hermes-cell">
                  <strong class="mono">{{ hermesPrimary(row).docker_host }}</strong>
                  <span class="mono">{{ hermesPrimary(row).container_name || '-' }}</span>
                </div>
                <span v-else>-</span>
              </td>
              <td><span class="key-status" :class="`tone-${keyStatusInfo(row).tone}`" :title="keyStatusInfo(row).hint || undefined">{{ keyStatusInfo(row).text }}</span></td>
              <td><span class="badge badge-count key-group">{{ row.group || '-' }}</span></td>
              <td class="r mono">{{ keyRemainText(row) }}</td>
              <td class="r mono">{{ formatUsd(row.usedQuota) }}</td>
              <td class="r mono nowrap">{{ formatDateTime(row.accessedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="keyRows.length" class="key-table-foot">
        <span>{{ keyPreviewText }}</span>
        <button type="button" class="table-link" @click="openKeyAll">打开完整列表</button>
      </div>
    </section>

    <!-- 全部 Key 弹窗 -->
    <transition name="fade">
      <div v-if="keyAllOpen" class="modal-mask" @click.self="keyAllOpen = false">
        <div class="key-all-modal card">
          <div class="modal-head">
            <h3>全部用户 Key · {{ keyScopeText }}</h3>
            <span class="history-count">{{ keyAllRangeText }}</span>
            <button class="icon-btn" title="关闭" @click="keyAllOpen = false">✕</button>
          </div>

          <div class="key-all-filters">
            <input
              v-model.trim="keyAllFilters.keyword"
              class="input"
              placeholder="Key 名称 / 掩码"
              @input="applyKeyAllFilters"
              @keyup.enter="applyKeyAllFilters"
            />
            <input
              v-model.trim="keyAllFilters.owner"
              class="input"
              placeholder="所属用户"
              @input="applyKeyAllFilters"
              @keyup.enter="applyKeyAllFilters"
            />
            <input
              v-model.trim="keyAllFilters.hermes"
              class="input"
              placeholder="使用人 / 实例 / 容器 / 主机"
              @input="applyKeyAllFilters"
              @keyup.enter="applyKeyAllFilters"
            />
            <select v-model="keyAllFilters.binding" class="select" @change="applyKeyAllFilters">
              <option value="">全部绑定状态</option>
              <option value="bound">已绑定 Hermes</option>
              <option value="unbound">未绑定 Hermes</option>
            </select>
            <select v-model="keyAllFilters.status" class="select" @change="applyKeyAllFilters">
              <option value="">全部状态</option>
              <option value="1">启用</option>
              <option value="2">禁用</option>
              <option value="3">过期</option>
              <option value="4">耗尽</option>
            </select>
            <input
              v-model.trim="keyAllFilters.group"
              class="input"
              placeholder="分组"
              @input="applyKeyAllFilters"
              @keyup.enter="applyKeyAllFilters"
            />
            <DateRangeBox
              :start-date="keyAllFilters.startDate"
              :end-date="keyAllFilters.endDate"
              @change="onKeyDateChange"
            />
            <select v-model="keyAllFilters.usage" class="select" @change="applyKeyAllFilters">
              <option value="">全部区间调用</option>
              <option value="used">区间有消耗</option>
              <option value="unused">区间无消耗</option>
            </select>
            <button class="btn btn-sm" :disabled="keyLoading" @click="loadKeys({ refresh: true })">
              {{ keyLoading ? '刷新中' : '刷新' }}
            </button>
            <button class="btn btn-sm" :disabled="keyLoading" @click="clearKeyAllFilters">清空</button>
          </div>

          <div v-if="keyWarning" class="key-warning key-all-alert">{{ keyWarning }}</div>
          <div v-if="keyErr" class="key-error key-all-alert">{{ keyErr }}</div>

          <div class="key-range-summary">
            <span>{{ keyRangeLabel }}</span>
            <strong class="mono">区间消耗 {{ formatUsd(keyFilteredUsageStats.rangeQuota) }}</strong>
            <span>今天 {{ formatUsd(keyFilteredUsageStats.todayQuota) }}</span>
            <span>昨天 {{ formatUsd(keyFilteredUsageStats.yesterdayQuota) }}</span>
            <span>近 7 天 {{ formatUsd(keyFilteredUsageStats.sevenDayQuota) }}</span>
          </div>

          <div class="key-all-table table-scroll">
            <table class="log-table">
              <thead>
                <tr>
                  <th>排名</th><th>所属用户</th><th>Key</th><th>绑定状态</th><th>Hermes 使用</th><th>Docker / 容器</th><th>状态</th><th>分组</th>
                  <th class="r">余额</th>
                  <th class="r"><button type="button" class="th-sort" :class="{ active: keyAllSort.field === 'today' }" title="按今天消耗排序" @click="toggleKeyAllSort('today')">今天<span class="sort-ind">{{ keySortArrow('today') }}</span></button></th>
                  <th class="r"><button type="button" class="th-sort" :class="{ active: keyAllSort.field === 'yesterday' }" title="按昨天消耗排序" @click="toggleKeyAllSort('yesterday')">昨天<span class="sort-ind">{{ keySortArrow('yesterday') }}</span></button></th>
                  <th class="r"><button type="button" class="th-sort" :class="{ active: keyAllSort.field === '7d' }" title="按近 7 天消耗排序" @click="toggleKeyAllSort('7d')">近 7 天<span class="sort-ind">{{ keySortArrow('7d') }}</span></button></th>
                  <th class="r"><button type="button" class="th-sort" :class="{ active: keyAllSort.field === 'range' }" title="按所选区间消耗排序" @click="toggleKeyAllSort('range')">所选区间<span class="sort-ind">{{ keySortArrow('range') }}</span></button></th>
                  <th class="r"><button type="button" class="th-sort" :class="{ active: keyAllSort.field === 'used' }" title="按累计消耗排序" @click="toggleKeyAllSort('used')">累计消耗<span class="sort-ind">{{ keySortArrow('used') }}</span></button></th><th class="r">最近使用</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="keyLoading"><td colspan="15" class="state">加载中…</td></tr>
                <tr v-else-if="!keyAllRows.length"><td colspan="15" class="state">暂无匹配 Key</td></tr>
                <tr v-for="(row, i) in keyAllRows" v-else :key="`all-${row.id || row.keyText}`">
                  <td>
                    <span class="key-rank-no" :class="`medal-${(keyAllPage - 1) * keyAllPageSize + i + 1}`">
                      {{ (keyAllPage - 1) * keyAllPageSize + i + 1 }}
                    </span>
                  </td>
                  <td>
                    <button type="button" class="key-owner-cell key-owner-button" @click="filterKeyOwner(row)">
                      <strong>{{ row.ownerName }}</strong>
                      <span v-if="row.ownerSub">{{ row.ownerSub }}</span>
                    </button>
                  </td>
                  <td>
                    <div class="key-name-cell" :title="`${row.nameText}\n${row.keyText}`">
                      <strong>{{ row.nameText }}</strong>
                      <span class="mono">{{ row.keyText }}</span>
                    </div>
                  </td>
                  <td>
                    <span class="key-status" :class="row.hermesAssignments.length ? 'tone-ok' : 'tone-off'">
                      {{ keyBindingText(row) }}
                    </span>
                  </td>
                  <td>
                    <div class="key-hermes-cell" :title="row.hermesAssignments.map((item) => `${item.username || '-'} · ${item.instance_name || '-'} · ${item.container_name || '-'}`).join('\n')">
                      <strong>{{ hermesUserText(row) }}</strong>
                      <span>{{ hermesInstanceText(row) }}<template v-if="row.hermesAssignments.length > 1"> +{{ row.hermesAssignments.length - 1 }}</template></span>
                    </div>
                  </td>
                  <td>
                    <div v-if="hermesPrimary(row)" class="key-hermes-cell">
                      <strong class="mono">{{ hermesPrimary(row).docker_host }}</strong>
                      <span class="mono">{{ hermesPrimary(row).container_name || '-' }}</span>
                    </div>
                    <span v-else>-</span>
                  </td>
                  <td><span class="key-status" :class="`tone-${keyStatusInfo(row).tone}`" :title="keyStatusInfo(row).hint || undefined">{{ keyStatusInfo(row).text }}</span></td>
                  <td><span class="badge badge-count key-group">{{ row.group || '-' }}</span></td>
                  <td class="r mono">{{ keyRemainText(row) }}</td>
                  <td class="r mono key-usage-value">{{ formatUsd(row.todayQuota) }}</td>
                  <td class="r mono key-usage-value">{{ formatUsd(row.yesterdayQuota) }}</td>
                  <td class="r mono key-usage-value">{{ formatUsd(row.sevenDayQuota) }}</td>
                  <td class="r mono key-usage-value key-range-value">{{ formatUsd(row.rangeQuota) }}</td>
                  <td class="r mono">{{ formatUsd(row.usedQuota) }}</td>
                  <td class="r mono nowrap">{{ formatDateTime(row.accessedAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="history-footer">
            <div class="page-size">
              每页
              <select class="select" :value="keyAllPageSize" @change="changeKeyAllPageSize">
                <option value="30">30</option>
                <option value="50">50</option>
                <option value="100">100</option>
                <option value="200">200</option>
              </select>
              条
            </div>
            <div class="pager">
              <button class="btn btn-sm" :disabled="keyLoading || keyAllPage <= 1" @click="changeKeyAllPage(-1)">上一页</button>
              <span class="mono">{{ keyAllPage }} / {{ keyAllTotalPages }}</span>
              <button class="btn btn-sm" :disabled="keyLoading || keyAllPage >= keyAllTotalPages" @click="changeKeyAllPage(1)">下一页</button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- 模型调用占比（独立 card，横向条形图） -->
    <section class="card panel">
        <div class="panel-head">
          <h3>模型调用占比</h3>
        <span class="panel-meta">Top {{ modelRank.length }} · 按调用次数</span>
      </div>
      <div v-if="!modelRank.length" class="empty">暂无数据</div>
      <ChartBase v-else :option="modelBarOption" :height="modelBarHeight" />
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
.key-panel {
  overflow: hidden;
}
.key-head {
  align-items: center;
}
.key-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}
.key-summary-item {
  display: grid;
  gap: 4px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-quinary);
}
.key-summary-item span {
  color: var(--text-tertiary);
  font-size: 12px;
}
.key-summary-item strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-primary);
  font-size: 15px;
  line-height: 1.2;
}
.key-period-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: -2px 0 12px;
  border: 1px solid var(--border-color);
  background: var(--bg-quinary);
}
.key-period-summary > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
  padding: 10px 14px;
}
.key-period-summary > div + div {
  border-left: 1px solid var(--border-color);
}
.key-period-summary span {
  color: var(--text-secondary);
  font-size: 12px;
}
.key-period-summary strong {
  color: var(--text-primary);
  font-size: 14px;
  white-space: nowrap;
}
.key-error {
  margin-bottom: 12px;
  color: var(--error-color);
  background: var(--bg-error-light);
  border: 1px solid var(--failure-badge-border);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  font-size: 12px;
}
.key-warning {
  margin-bottom: 12px;
  color: #b45309;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.28);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  font-size: 12px;
}
.key-table {
  max-height: 360px;
}
.key-table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 2px 0;
  color: var(--text-tertiary);
  font-size: 12px;
}
.key-table-foot .table-link {
  color: var(--primary-active);
  white-space: nowrap;
}
.key-table .log-table th:first-child,
.key-table .log-table td:first-child {
  width: 64px;
  padding-left: 12px;
}
.key-table .log-table th:last-child,
.key-table .log-table td:last-child {
  padding-right: 12px;
}
.key-rank-no {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  color: var(--text-tertiary);
  background: var(--bg-tertiary);
  font-size: 12px;
}
.key-rank-no.medal-1 {
  color: #f5b50a;
  background: rgba(245, 181, 10, 0.12);
}
.key-rank-no.medal-2 {
  color: #9ca3af;
  background: rgba(156, 163, 175, 0.14);
}
.key-rank-no.medal-3 {
  color: #c77b3b;
  background: rgba(199, 123, 59, 0.13);
}
.key-name-cell {
  display: grid;
  gap: 2px;
  min-width: 220px;
  max-width: 340px;
}
.key-hermes-cell {
  display: grid;
  gap: 2px;
  min-width: 150px;
  max-width: 230px;
}
.key-owner-cell {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.key-name-cell strong,
.key-hermes-cell strong,
.key-hermes-cell span,
.key-owner-cell strong,
.key-owner-cell span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.key-name-cell strong,
.key-hermes-cell strong,
.key-owner-cell strong {
  color: var(--text-primary);
  font-size: 13px;
}
.key-name-cell span,
.key-hermes-cell span,
.key-owner-cell span {
  color: var(--text-tertiary);
  font-size: 12px;
}
.key-name-cell strong,
.key-name-cell span {
  overflow: visible;
  text-overflow: clip;
}
.key-name-cell strong {
  white-space: normal;
  word-break: break-all;
}
.key-name-cell span {
  white-space: nowrap;
}
.key-status {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 12px;
  white-space: nowrap;
}
.key-status.tone-ok {
  color: var(--success-color);
  background: var(--success-badge-bg);
}
.key-status.tone-off {
  color: var(--text-tertiary);
  background: var(--bg-tertiary);
}
.key-status.tone-warn {
  color: #b45309;
  background: rgba(245, 158, 11, 0.12);
}
.key-status.tone-danger {
  color: var(--error-color);
  background: var(--bg-error-light);
}
.key-group {
  max-width: 210px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.key-all-modal {
  width: min(1500px, calc(100vw - 48px));
  max-height: 84vh;
  display: flex;
  flex-direction: column;
  box-shadow: var(--floating-shadow);
}
.key-all-filters {
  display: grid;
  grid-template-columns: repeat(4, minmax(140px, 1fr)) auto auto;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-quinary);
}
.th-sort {
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.th-sort:hover {
  color: var(--text-primary);
}
.th-sort.active {
  color: var(--primary-active);
}
.sort-ind {
  font-size: 10px;
  color: var(--text-tertiary);
}
.th-sort.active .sort-ind {
  color: var(--primary-active);
}
.key-range-summary {
  display: flex;
  align-items: center;
  gap: 18px;
  min-height: 42px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-size: 12px;
  white-space: nowrap;
  overflow-x: auto;
}
.key-range-summary strong {
  color: var(--text-primary);
  font-size: 13px;
}
.key-usage-value {
  color: var(--text-secondary);
  white-space: nowrap;
}
.key-range-value {
  color: var(--primary-active);
  font-weight: 600;
}
.key-all-alert {
  margin: 12px 18px 0;
}
.key-all-table {
  flex: 1;
  max-height: none;
  min-height: 320px;
  border-bottom: 1px solid var(--border-color);
}
.key-all-table .log-table th:first-child,
.key-all-table .log-table td:first-child {
  padding-left: 18px;
}
.key-all-table .log-table th:last-child,
.key-all-table .log-table td:last-child {
  padding-right: 18px;
}
.key-all-table .key-rank-no {
  width: auto;
  min-width: 34px;
  padding: 0 8px;
}
.key-owner-button {
  width: 100%;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
  text-align: left;
  font: inherit;
}
.key-owner-button:hover strong {
  color: var(--primary-active);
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
  .key-summary {
    grid-template-columns: repeat(4, minmax(0, 1fr));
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
  .key-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .panel-title {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }
  .history-filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .key-all-filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .history-filters .btn {
    width: 100%;
  }
  .key-all-filters .btn {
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
  .key-summary {
    grid-template-columns: 1fr;
  }
  .key-period-summary {
    grid-template-columns: 1fr;
  }
  .key-period-summary > div + div {
    border-top: 1px solid var(--border-color);
    border-left: none;
  }
  .key-head .panel-actions {
    width: 100%;
    justify-content: space-between;
  }
  .history-modal {
    width: calc(100vw - 24px);
    max-height: 88vh;
  }
  .key-all-modal {
    width: calc(100vw - 24px);
    max-height: 88vh;
  }
  .history-filters {
    grid-template-columns: 1fr;
  }
  .key-all-filters {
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
