<script setup>
import { computed, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useConnectionStore } from '@/stores/connection'
import { useThemeStore } from '@/stores/theme'
import AppIcon from '@/components/AppIcon.vue'

const router = useRouter()
const route = useRoute()
const conn = useConnectionStore()
const theme = useThemeStore()

const form = ref({ baseUrl: '', token: '', userId: '', accessMode: 'admin', remember: true })
const loading = ref(false)
const errMsg = ref('')

const isPersonal = computed(() => form.value.accessMode === 'personal')

async function onSubmit() {
  errMsg.value = ''
  if (!form.value.baseUrl || !form.value.token) {
    errMsg.value = '请填写服务器地址和访问令牌'
    return
  }
  loading.value = true
  try {
    await conn.login(form.value)
    const redirect = route.query.redirect || '/dashboard'
    router.replace(redirect)
  } catch (e) {
    errMsg.value = e.response?.data?.message || e.friendlyMessage || e.message || '登录失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-page">
    <button class="theme-btn" :title="theme.theme === 'dark' ? '切到亮色' : '切到暗色'" @click="theme.toggle">
      <AppIcon :name="theme.theme === 'dark' ? 'sun' : 'moon'" :size="18" />
    </button>

    <div class="login-card card">
      <div class="brand">
        <div class="logo">N</div>
        <div>
          <h1>new-api 监控看板</h1>
          <p class="text-secondary">连接你的 new-api 服务以查看用量</p>
        </div>
      </div>

      <form @submit.prevent="onSubmit">
        <div class="mode-switch" role="group" aria-label="登录模式">
          <button
            type="button"
            :class="{ active: form.accessMode === 'admin' }"
            @click="form.accessMode = 'admin'"
          >
            管理员
          </button>
          <button
            type="button"
            :class="{ active: form.accessMode === 'personal' }"
            @click="form.accessMode = 'personal'"
          >
            个人用户
          </button>
        </div>

        <div class="field">
          <label>服务器地址</label>
          <input
            v-model="form.baseUrl"
            class="input"
            placeholder="https://your-newapi.com"
            autocomplete="username"
          />
        </div>
        <div class="field">
          <label>系统访问令牌</label>
          <input
            v-model="form.token"
            class="input"
            type="password"
            placeholder="个人设置 → 安全设置 → 系统访问令牌"
            autocomplete="current-password"
          />
        </div>
        <div class="field">
          <label>用户 ID</label>
          <input v-model="form.userId" class="input" :placeholder="isPersonal ? '个人用户 ID，例如 3' : '管理员用户 ID，例如 1'" />
        </div>

        <label class="remember">
          <input v-model="form.remember" type="checkbox" />
          <span>记住登录</span>
        </label>

        <div v-if="errMsg" class="err">{{ errMsg }}</div>

        <button class="btn btn-primary submit" type="submit" :disabled="loading">
          {{ loading ? '连接中…' : '登录' }}
        </button>
      </form>

      <p class="hint text-tertiary">
        {{ isPersonal ? '个人用户模式只展示当前账号用量，不能切换到其他用户。' : '管理员模式可查看全局用量与全部用户。' }}
        令牌仅保存在后端，不会暴露给浏览器。
      </p>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: var(--bg-primary);
  padding: 24px;
  position: relative;
}
.theme-btn {
  position: absolute;
  top: 20px;
  right: 20px;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border: 1px solid var(--border-color);
  background: var(--bg-secondary);
  color: var(--text-secondary);
  border-radius: var(--radius-md);
  cursor: pointer;
}
.login-card {
  width: 100%;
  max-width: 420px;
  padding: 32px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 26px;
}
.logo {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: var(--primary-color);
  color: var(--primary-contrast);
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 20px;
  flex-shrink: 0;
}
.brand h1 {
  font-size: 18px;
  margin: 0 0 2px;
}
.brand p {
  font-size: 13px;
  margin: 0;
}
.field {
  margin-bottom: 16px;
}
.mode-switch {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 3px;
  margin-bottom: 18px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
}
.mode-switch button {
  height: 34px;
  border: none;
  border-radius: calc(var(--radius-md) - 3px);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.mode-switch button.active {
  background: var(--primary-color);
  color: var(--primary-contrast);
  box-shadow: var(--shadow);
}
.field label {
  display: block;
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.field .input {
  width: 100%;
  height: 38px;
}
.remember {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 18px;
  cursor: pointer;
}
.err {
  font-size: 13px;
  color: var(--error-color);
  background: var(--bg-error-light);
  border: 1px solid var(--failure-badge-border);
  border-radius: var(--radius-md);
  padding: 9px 12px;
  margin-bottom: 16px;
}
.submit {
  width: 100%;
  height: 40px;
}
.hint {
  font-size: 12px;
  margin: 18px 0 0;
  text-align: center;
}
</style>
