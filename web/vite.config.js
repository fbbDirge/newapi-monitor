import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 后端代理目标（dev 期）。生产同源托管时不走这里。
// 用 127.0.0.1 而非 localhost，避免被解析为 IPv6 ::1 导致 ECONNREFUSED。
const BACKEND = process.env.BACKEND_ORIGIN || 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    proxy: {
      // 透传到 new-api 的代理前缀 + 自定义接口前缀，统一转给后端
      '/newapi': { target: BACKEND, changeOrigin: true },
      '/app-api': { target: BACKEND, changeOrigin: true },
    },
  },
})
