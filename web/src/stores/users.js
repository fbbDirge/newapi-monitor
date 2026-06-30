import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { getCurrentUser, getUsers, pickPage } from '@/api/newapi'
import { useConnectionStore } from '@/stores/connection'

// 用户名解析：new-api 的统计/日志接口返回的名字是历史快照，
// 可能是登录名也可能是旧昵称（display_name）。这里缓存全量用户表，
// 把接口返回的名字尽量翻译成「现在的显示名」。
//
// 约定：优先展示 username（你在后台改的中文名）。统计接口给的字符串
// 可能命中 display_name，则反查到对应 username 展示。
export const useUsersStore = defineStore('users', () => {
  const loaded = ref(false)
  const list = ref([])
  // display_name → username（仅在 display_name 唯一且不和他人 username 冲突时建立）
  const byDisplay = ref({})
  // username → display_name
  const byUsername = ref({})
  // 存在歧义的 display_name。统计接口只给名字字符串时，这类名字不能可靠反查。
  const ambiguousDisplayNames = ref({})

  async function load(force = false) {
    if (loaded.value && !force) return
    try {
      const conn = useConnectionStore()
      const data = conn.accessMode === 'personal'
        ? { items: [await getCurrentUser()], total: 1 }
        : await getUsers({ page: 1, pageSize: 1000 })
      const items = pickPage(data).items.filter(Boolean) || []
      list.value = items
      const un = {}
      const displayBuckets = {}
      for (const u of items) {
        if (u.username) un[u.username] = u.display_name
        if (u.display_name) {
          displayBuckets[u.display_name] = displayBuckets[u.display_name] || []
          displayBuckets[u.display_name].push(u)
        }
      }

      const dn = {}
      const ambiguous = {}
      for (const [displayName, users] of Object.entries(displayBuckets)) {
        const user = users[0]
        const conflictsWithOtherUsername =
          un[displayName] !== undefined && user?.username !== displayName
        if (users.length === 1 && !conflictsWithOtherUsername) {
          dn[displayName] = user.username
        } else {
          ambiguous[displayName] = users.map((u) => u.username)
        }
      }
      byDisplay.value = dn
      byUsername.value = un
      ambiguousDisplayNames.value = ambiguous
      loaded.value = true
    } catch (e) {
      // 解析失败不影响主流程，名字回退为原样
      loaded.value = true
    }
  }

  // 把接口返回的名字解析为「最佳展示名」。
  function resolve(name) {
    if (!name) return name
    // 1. 它本身就是某用户的登录名 → 直接用（这是你改的中文名）
    if (byUsername.value[name] !== undefined) return name
    // 2. 它是某用户的旧昵称，且该昵称没有歧义 → 翻译成登录名
    if (byDisplay.value[name] !== undefined) return byDisplay.value[name]
    // 3. 查不到 → 原样返回
    return name
  }

  // 邮箱/手机号脱敏（用于实在映射不到的名字）
  function mask(name) {
    if (!name) return name
    if (name.includes('@')) {
      const [a, b] = name.split('@')
      const head = a.slice(0, 3)
      return `${head}***@${b}`
    }
    if (/^1\d{10}$/.test(name)) return name.slice(0, 3) + '****' + name.slice(-2)
    return name
  }

  // 累计总消耗（所有用户 used_quota 之和，注册以来，不受时间筛选影响）
  const totalUsedQuota = computed(() =>
    list.value.reduce((s, u) => s + (Number(u.used_quota) || 0), 0),
  )
  // 累计充值/剩余额度之和
  const totalQuota = computed(() =>
    list.value.reduce((s, u) => s + (Number(u.quota) || 0), 0),
  )

  return {
    loaded,
    list,
    load,
    resolve,
    mask,
    byDisplay,
    byUsername,
    ambiguousDisplayNames,
    totalUsedQuota,
    totalQuota,
  }
})
