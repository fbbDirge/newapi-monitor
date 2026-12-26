<script setup>
// 日期区间选择框：快捷预设（今天/昨天/近一周/半个月/一个月）+ 自定义起止日期。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { shanghaiDateOffset } from '@/utils/time'
import AppIcon from '@/components/AppIcon.vue'

const props = defineProps({
  startDate: { type: String, default: '' },
  endDate: { type: String, default: '' },
})
const emit = defineEmits(['change'])

const root = ref(null)
const open = ref(false)

const presets = computed(() => [
  { key: 'today', label: '今天', startDate: shanghaiDateOffset(0), endDate: shanghaiDateOffset(0) },
  { key: 'yesterday', label: '昨天', startDate: shanghaiDateOffset(-1), endDate: shanghaiDateOffset(-1) },
  { key: '7d', label: '近一周', startDate: shanghaiDateOffset(-6), endDate: shanghaiDateOffset(0) },
  { key: '15d', label: '半个月', startDate: shanghaiDateOffset(-14), endDate: shanghaiDateOffset(0) },
  { key: '30d', label: '一个月', startDate: shanghaiDateOffset(-29), endDate: shanghaiDateOffset(0) },
])

const activePreset = computed(
  () => presets.value.find((p) => p.startDate === props.startDate && p.endDate === props.endDate) || null,
)

const rangeText = computed(() => `${props.startDate || '开始'} ~ ${props.endDate || '结束'}`)

function toggle() {
  open.value = !open.value
}

function choosePreset(preset) {
  emit('change', { startDate: preset.startDate, endDate: preset.endDate })
  open.value = false
}

function changeDate(target, value) {
  if (!value) return
  let startDate = target === 'start' ? value : props.startDate
  let endDate = target === 'end' ? value : props.endDate
  if (startDate && endDate && startDate > endDate) {
    if (target === 'start') endDate = startDate
    else startDate = endDate
  }
  emit('change', { startDate, endDate })
}

function onDocumentPointerDown(event) {
  if (root.value && !root.value.contains(event.target)) open.value = false
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <div ref="root" class="date-box">
    <button
      type="button"
      class="date-box-trigger"
      :class="{ open, matched: !!activePreset }"
      :title="rangeText"
      @click="toggle"
    >
      <AppIcon name="calendar" :size="14" />
      <span class="mono">{{ rangeText }}</span>
      <span class="date-box-caret">▾</span>
    </button>
    <transition name="pop">
      <div v-if="open" class="date-box-pop card">
        <div class="date-box-presets">
          <button
            v-for="preset in presets"
            :key="preset.key"
            type="button"
            :class="{ active: activePreset?.key === preset.key }"
            @click="choosePreset(preset)"
          >
            {{ preset.label }}
          </button>
        </div>
        <div class="date-box-custom">
          <input :value="startDate" type="date" class="input" title="开始日期" @change="changeDate('start', $event.target.value)" />
          <span>~</span>
          <input :value="endDate" type="date" class="input" title="结束日期" @change="changeDate('end', $event.target.value)" />
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.date-box {
  position: relative;
  min-width: 230px;
}
.date-box-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.date-box-trigger:hover {
  border-color: var(--border-hover);
}
.date-box-trigger.open {
  border-color: var(--primary-color);
  box-shadow: 0 0 0 3px var(--primary-soft);
}
.date-box-trigger svg {
  flex-shrink: 0;
  color: var(--text-tertiary);
}
.date-box-trigger.matched svg {
  color: var(--primary-active);
}
.date-box-trigger span.mono {
  flex: 1;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.date-box-caret {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--text-tertiary);
}
.date-box-pop {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 60;
  width: 320px;
  max-width: calc(100vw - 32px);
  padding: 12px;
  box-shadow: var(--floating-shadow);
}
.date-box-presets {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 10px;
}
.date-box-presets button {
  height: 30px;
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-sm);
  background: var(--bg-quinary);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.date-box-presets button:hover {
  background: var(--bg-hover);
  border-color: var(--border-hover);
  color: var(--text-primary);
}
.date-box-presets button.active {
  background: var(--primary-color);
  border-color: var(--primary-color);
  color: var(--primary-contrast);
}
.date-box-custom {
  display: flex;
  align-items: center;
  gap: 6px;
}
.date-box-custom span {
  color: var(--text-tertiary);
  font-size: 12px;
}
.date-box-custom .input {
  flex: 1;
  min-width: 0;
  height: 32px;
  font-size: 12px;
}
.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
@media (max-width: 480px) {
  .date-box-presets {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
