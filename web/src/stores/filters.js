import { defineStore } from 'pinia'
import { ref } from 'vue'
import { rangePreset } from '@/utils/time'

// 全局筛选：时间范围 + 选中用户名 + 模型。看板与日志共享，实现联动。
export const useFiltersStore = defineStore('filters', () => {
  const preset = ref('7d') // today | 7d | 30d | custom
  const init = rangePreset('7d')
  const startTs = ref(init.start)
  const endTs = ref(init.end)
  const username = ref('') // 空 = 全部用户
  const modelName = ref('')

  function setPreset(p) {
    preset.value = p
    if (p !== 'custom') {
      const r = rangePreset(p)
      startTs.value = r.start
      endTs.value = r.end
    }
  }

  function setCustomRange(start, end) {
    preset.value = 'custom'
    startTs.value = start
    endTs.value = end
  }

  function setUsername(u) {
    username.value = u || ''
  }

  function setModel(m) {
    modelName.value = m || ''
  }

  return { preset, startTs, endTs, username, modelName, setPreset, setCustomRange, setUsername, setModel }
})
