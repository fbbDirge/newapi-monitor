import { defineStore } from 'pinia'
import { ref } from 'vue'
import http from '@/api/http'

// 连接状态：从后端读取当前 new-api 连接配置（不含完整 token）。
export const useConnectionStore = defineStore('connection', () => {
  const baseUrl = ref('')
  const userId = ref('')
  const accessMode = ref('admin')
  const username = ref('')
  const displayName = ref('')
  const role = ref(0)
  const tokenConfigured = ref(false)
  const tokenMask = ref('')
  const mock = ref(false)
  const configured = ref(false) // 是否已登录（后端具备可用连接）
  const loaded = ref(false) // 是否已向后端确认过状态
  const status = ref('unknown') // unknown | ok | fail
  const message = ref('')

  async function load() {
    try {
      const { data } = await http.get('/app-api/settings')
      const d = data.data || data
      baseUrl.value = d.baseUrl || ''
      userId.value = d.userId || ''
      accessMode.value = d.accessMode || 'admin'
      username.value = d.username || ''
      displayName.value = d.displayName || ''
      role.value = Number(d.role) || 0
      tokenConfigured.value = !!d.tokenConfigured
      tokenMask.value = d.tokenMask || ''
      mock.value = !!d.mock
      configured.value = !!d.configured
    } catch (e) {
      message.value = e.message
    } finally {
      loaded.value = true
    }
  }

  // 登录：保存连接并实测，成功才置为已登录。
  async function login({ baseUrl: b, token, userId: u, accessMode: mode = 'admin', remember = true }) {
    const { data } = await http.post('/app-api/login', {
      baseUrl: b,
      token,
      userId: u,
      accessMode: mode,
      remember,
    })
    await load()
    return data
  }

  // 登出：清除后端连接配置。
  async function logout() {
    try {
      await http.post('/app-api/logout')
    } finally {
      configured.value = false
      tokenConfigured.value = false
      baseUrl.value = ''
      userId.value = ''
      accessMode.value = 'admin'
      username.value = ''
      displayName.value = ''
      role.value = 0
      status.value = 'unknown'
    }
  }

  async function save({ baseUrl: b, token, userId: u, accessMode: mode }) {
    const { data } = await http.put('/app-api/settings', { baseUrl: b, token, userId: u, accessMode: mode })
    await load()
    return data
  }

  async function test() {
    try {
      const { data } = await http.get('/app-api/test-connection')
      status.value = data.success ? 'ok' : 'fail'
      message.value = data.message || ''
      return data
    } catch (e) {
      status.value = 'fail'
      message.value = e.response?.data?.message || e.message
      return { success: false, message: message.value }
    }
  }

  return {
    baseUrl,
    userId,
    accessMode,
    username,
    displayName,
    role,
    tokenConfigured,
    tokenMask,
    mock,
    configured,
    loaded,
    status,
    message,
    load,
    login,
    logout,
    save,
    test,
  }
})
