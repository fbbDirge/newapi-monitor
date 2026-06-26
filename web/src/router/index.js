import { createRouter, createWebHistory } from 'vue-router'
import { useConnectionStore } from '@/stores/connection'

const routes = [
  { path: '/', redirect: '/dashboard' },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true },
  },
  {
    path: '/dashboard',
    name: 'dashboard',
    component: () => import('@/views/DashboardView.vue'),
  },
  // 兼容旧路径，统一回大屏
  { path: '/users', redirect: '/dashboard' },
  { path: '/logs', redirect: '/dashboard' },
  { path: '/settings', redirect: '/dashboard' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

// 登录守卫：未配置连接时跳登录页。
router.beforeEach(async (to) => {
  const conn = useConnectionStore()
  if (!conn.loaded) await conn.load()

  if (to.meta.public) {
    if (to.name === 'login' && conn.configured) return { path: '/dashboard' }
    return true
  }
  if (!conn.configured) {
    return { path: '/login', query: to.fullPath !== '/dashboard' ? { redirect: to.fullPath } : {} }
  }
  return true
})

export default router
