<script setup>
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useConnectionStore } from '@/stores/connection'
import { useThemeStore } from '@/stores/theme'
import AppIcon from './AppIcon.vue'

const props = defineProps({ open: Boolean })
const emit = defineEmits(['close'])

const router = useRouter()
const conn = useConnectionStore()
const theme = useThemeStore()

const testing = ref(false)
const tip = ref('')

watch(
  () => props.open,
  (v) => {
    if (v) {
      conn.load()
      tip.value = ''
    }
  },
)

async function onTest() {
  testing.value = true
  tip.value = ''
  const r = await conn.test()
  tip.value = r.message
  testing.value = false
}

async function onLogout() {
  await conn.logout()
  router.replace('/login')
}
</script>

<template>
  <transition name="fade">
    <div v-if="open" class="mask" @click.self="emit('close')">
      <aside class="drawer">
        <div class="head">
          <h3>设置</h3>
          <button class="icon-btn" @click="emit('close')">✕</button>
        </div>

        <div class="section">
          <div class="section-title">当前连接</div>
          <div class="info">
            <div class="row"><span class="k">服务器</span><span class="v mono">{{ conn.mock ? 'MOCK 样例数据' : conn.baseUrl || '未配置' }}</span></div>
            <div class="row"><span class="k">模式</span><span class="v">{{ conn.accessMode === 'personal' ? '个人用户' : '管理员' }}</span></div>
            <div class="row"><span class="k">当前用户</span><span class="v mono">{{ conn.username || conn.displayName || '-' }}</span></div>
            <div class="row"><span class="k">用户 ID</span><span class="v mono">{{ conn.userId || '-' }}</span></div>
            <div class="row"><span class="k">令牌</span><span class="v mono">{{ conn.tokenConfigured ? conn.tokenMask : '未配置' }}</span></div>
          </div>
          <div class="btns">
            <button class="btn btn-sm" :disabled="testing || conn.mock" @click="onTest">
              {{ testing ? '测试中…' : '测试连接' }}
            </button>
            <button v-if="!conn.mock" class="btn btn-sm btn-danger" @click="onLogout">退出登录</button>
          </div>
          <p v-if="tip" class="tip">{{ tip }}</p>
        </div>

        <div class="section">
          <div class="section-title">外观</div>
          <div class="theme-switch">
            <button class="btn btn-sm" :class="{ 'btn-primary': theme.theme === 'light' }" @click="theme.theme !== 'light' && theme.toggle()">
              <AppIcon name="sun" :size="14" /> 亮色
            </button>
            <button class="btn btn-sm" :class="{ 'btn-primary': theme.theme === 'dark' }" @click="theme.theme !== 'dark' && theme.toggle()">
              <AppIcon name="moon" :size="14" /> 暗色
            </button>
          </div>
        </div>
      </aside>
    </div>
  </transition>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.32);
  z-index: 100;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: 360px;
  max-width: 90vw;
  height: 100%;
  background: var(--bg-secondary);
  border-left: 1px solid var(--border-color);
  padding: 20px;
  overflow-y: auto;
  box-shadow: var(--floating-shadow);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20px;
}
.head h3 {
  margin: 0;
  font-size: 16px;
}
.icon-btn {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 16px;
  cursor: pointer;
}
.section {
  margin-bottom: 24px;
}
.section-title {
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-tertiary);
  margin-bottom: 10px;
}
.info .row {
  display: flex;
  padding: 7px 0;
  border-bottom: 1px solid var(--border-color);
}
.info .row:last-child {
  border-bottom: none;
}
.info .k {
  width: 80px;
  color: var(--text-secondary);
  font-size: 13px;
  flex-shrink: 0;
}
.info .v {
  font-size: 13px;
  word-break: break-all;
}
.btns {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.btn-danger {
  color: var(--primary-contrast);
  background: var(--error-color);
  border-color: var(--error-color);
}
.tip {
  font-size: 12px;
  color: var(--text-secondary);
  margin: 10px 0 0;
}
.theme-switch {
  display: flex;
  gap: 8px;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.18s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
