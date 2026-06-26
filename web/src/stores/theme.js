import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

const STORAGE_KEY = 'newapi-dashboard-theme'

export const useThemeStore = defineStore('theme', () => {
  const saved = localStorage.getItem(STORAGE_KEY)
  const theme = ref(saved === 'dark' || saved === 'light' ? saved : 'light')

  function apply(value) {
    document.documentElement.setAttribute('data-theme', value)
  }

  function toggle() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }

  watch(
    theme,
    (v) => {
      apply(v)
      localStorage.setItem(STORAGE_KEY, v)
    },
    { immediate: true },
  )

  return { theme, toggle }
})
