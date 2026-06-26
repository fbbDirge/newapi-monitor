<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useFiltersStore } from '@/stores/filters'
import { tsToLocalInput, localInputToTs } from '@/utils/time'

const filters = useFiltersStore()
const root = ref(null)
const firstInput = ref(null)
const customOpen = ref(false)
const startDate = ref('')
const startTime = ref('')
const endDate = ref('')
const endTime = ref('')
const errMsg = ref('')
const DAY = 86400

const presets = [
  { key: 'today', label: '今天' },
  { key: '7d', label: '最近7天' },
  { key: '14d', label: '最近14天' },
  { key: '30d', label: '最近30天' },
]

function choose(key) {
  customOpen.value = false
  errMsg.value = ''
  filters.setPreset(key)
}

function splitTs(ts) {
  const [date = '', time = ''] = tsToLocalInput(ts).split('T')
  return { date, time }
}

function syncDraft() {
  const start = splitTs(filters.startTs)
  const end = splitTs(filters.endTs)
  startDate.value = start.date
  startTime.value = start.time
  endDate.value = end.date
  endTime.value = end.time
  errMsg.value = ''
}

function toggleCustom() {
  if (!customOpen.value) syncDraft()
  customOpen.value = !customOpen.value
  if (customOpen.value) nextTick(() => firstInput.value?.focus())
}

function parseLocal(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return NaN
  const ts = localInputToTs(`${date}T${time}`)
  if (!Number.isFinite(ts)) return NaN

  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const parsed = new Date(ts * 1000)
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() + 1 !== m ||
    parsed.getDate() !== d ||
    parsed.getHours() !== h ||
    parsed.getMinutes() !== min
  ) {
    return NaN
  }
  return ts
}

function applyCustom() {
  if (!canApply.value) {
    errMsg.value = validationMessage.value
    return
  }
  const s = draftStartTs.value
  const e = draftEndTs.value
  filters.setCustomRange(s, e)
  customOpen.value = false
  errMsg.value = ''
}

function cancelCustom() {
  syncDraft()
  customOpen.value = false
}

function onDocumentPointerDown(event) {
  if (root.value && !root.value.contains(event.target)) customOpen.value = false
}

const selectedRangeText = computed(() => {
  const start = splitTs(filters.startTs)
  const end = splitTs(filters.endTs)
  return `${start.date} ${start.time} - ${end.date} ${end.time}`
})

const draftStartTs = computed(() => parseLocal(startDate.value, startTime.value))
const draftEndTs = computed(() => parseLocal(endDate.value, endTime.value))
const validationMessage = computed(() => {
  if (!Number.isFinite(draftStartTs.value) || !Number.isFinite(draftEndTs.value)) {
    return '请输入有效的日期和时间'
  }
  if (draftStartTs.value >= draftEndTs.value) return '结束时间需要晚于开始时间'
  return ''
})
const canApply = computed(() => !validationMessage.value)
const draftRangeText = computed(() => {
  if (!canApply.value) return '范围待确认'
  const minutes = Math.max(1, Math.round((draftEndTs.value - draftStartTs.value) / 60))
  if (minutes < 60) return `${minutes} 分钟`
  const hours = minutes / 60
  if (hours < 48) return `${hours.toFixed(hours >= 10 ? 0 : 1)} 小时`
  return `${(hours / 24).toFixed(hours >= 240 ? 0 : 1)} 天`
})

function setDraftRange(start, end) {
  const s = splitTs(start)
  const e = splitTs(end)
  startDate.value = s.date
  startTime.value = s.time
  endDate.value = e.date
  endTime.value = e.time
  errMsg.value = ''
}

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return Math.floor(d.getTime() / 1000)
}

function setQuickRange(type) {
  const now = Math.floor(Date.now() / 1000)
  const today = startOfToday()
  if (type === 'today') setDraftRange(today, now)
  if (type === 'yesterday') setDraftRange(today - DAY, today - 60)
  if (type === '24h') setDraftRange(now - DAY, now)
  if (type === '7d') setDraftRange(today - 6 * DAY, now)
}

function setEndNow() {
  if (!Number.isFinite(draftStartTs.value)) {
    errMsg.value = '请先填写有效的开始时间'
    return
  }
  setDraftRange(draftStartTs.value, Math.floor(Date.now() / 1000))
}

function normalizeDate(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length === 8) return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  return value
}

function normalizeTime(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (!digits) return value
  if (digits.length <= 2) return `${digits.padStart(2, '0')}:00`
  if (digits.length === 3) return `0${digits[0]}:${digits.slice(1)}`
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`
}

function tidyDate(target) {
  const value = normalizeDate(target === 'start' ? startDate.value : endDate.value)
  if (target === 'start') startDate.value = value
  else endDate.value = value
}

function tidyTime(target) {
  const value = normalizeTime(target === 'start' ? startTime.value : endTime.value)
  if (target === 'start') startTime.value = value
  else endTime.value = value
}

function autoFormatDate(target, value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length !== 8 || value !== digits) return
  const next = normalizeDate(value)
  if (target === 'start') startDate.value = next
  else endDate.value = next
}

function autoFormatTime(target, value) {
  const digits = String(value || '').replace(/\D/g, '')
  if ((digits.length !== 3 && digits.length !== 4) || value !== digits) return
  const next = normalizeTime(value)
  if (target === 'start') startTime.value = next
  else endTime.value = next
}

watch(() => [filters.startTs, filters.endTs], syncDraft, { immediate: true })
watch(startDate, (value) => autoFormatDate('start', value))
watch(endDate, (value) => autoFormatDate('end', value))
watch(startTime, (value) => autoFormatTime('start', value))
watch(endTime, (value) => autoFormatTime('end', value))

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <div ref="root" class="range" @keydown.escape="customOpen = false">
    <button
      v-for="p in presets"
      :key="p.key"
      class="seg"
      :class="{ active: filters.preset === p.key }"
      @click="choose(p.key)"
    >
      {{ p.label }}
    </button>
    <button
      class="seg"
      :class="{ active: filters.preset === 'custom' }"
      :aria-expanded="customOpen"
      @click="toggleCustom"
    >
      自定义
    </button>
    <transition name="pop">
      <div v-if="customOpen" class="custom card">
        <div class="custom-head">
          <div>
            <h4>自定义时间</h4>
            <span>{{ selectedRangeText }}</span>
          </div>
          <strong>{{ draftRangeText }}</strong>
        </div>
        <div class="quick-row">
          <button type="button" @click="setQuickRange('today')">今天</button>
          <button type="button" @click="setQuickRange('yesterday')">昨天</button>
          <button type="button" @click="setQuickRange('24h')">近24小时</button>
          <button type="button" @click="setQuickRange('7d')">近7天</button>
        </div>
        <form class="custom-form" @submit.prevent="applyCustom">
          <label class="dt-row">
            <span>开始</span>
            <input
              ref="firstInput"
              v-model.trim="startDate"
              class="dt-input mono"
              inputmode="numeric"
              autocomplete="off"
              placeholder="YYYY-MM-DD"
              @blur="tidyDate('start')"
            />
            <input
              v-model.trim="startTime"
              class="dt-input time mono"
              inputmode="numeric"
              autocomplete="off"
              placeholder="HH:mm"
              @blur="tidyTime('start')"
            />
          </label>
          <label class="dt-row">
            <span>结束</span>
            <input
              v-model.trim="endDate"
              class="dt-input mono"
              inputmode="numeric"
              autocomplete="off"
              placeholder="YYYY-MM-DD"
              @blur="tidyDate('end')"
            />
            <input
              v-model.trim="endTime"
              class="dt-input time mono"
              inputmode="numeric"
              autocomplete="off"
              placeholder="HH:mm"
              @blur="tidyTime('end')"
            />
          </label>
          <div class="inline-actions">
            <button type="button" @click="setEndNow">结束设为现在</button>
          </div>
          <div v-if="errMsg || validationMessage" class="custom-error">{{ errMsg || validationMessage }}</div>
          <div class="custom-actions">
            <button type="button" class="btn btn-sm" @click="cancelCustom">取消</button>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="!canApply">应用</button>
          </div>
        </form>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.range {
  position: relative;
  display: inline-flex;
  gap: 4px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-md);
  padding: 3px;
}
.seg {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  padding: 5px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 13px;
}
.seg:hover {
  color: var(--text-primary);
}
.seg.active {
  background: var(--primary-color);
  color: var(--primary-contrast);
}
.custom {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  width: 386px;
  max-width: calc(100vw - 32px);
  padding: 14px;
  box-shadow: var(--floating-shadow);
}
.custom-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.custom-head h4 {
  margin: 0;
  font-size: 14px;
  line-height: 1.3;
}
.custom-head strong {
  flex-shrink: 0;
  color: var(--primary-active);
  background: var(--primary-soft);
  border-radius: 999px;
  padding: 3px 8px;
  font-size: 12px;
  line-height: 1.4;
}
.custom-head span {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.quick-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 12px;
}
.quick-row button,
.inline-actions button {
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-sm);
  background: var(--bg-quinary);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 12px;
  height: 30px;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.quick-row button:hover,
.inline-actions button:hover {
  background: var(--bg-hover);
  border-color: var(--border-hover);
  color: var(--text-primary);
}
.custom-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dt-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 86px;
  align-items: center;
  gap: 8px;
}
.dt-row span {
  color: var(--text-secondary);
  font-size: 12px;
}
.dt-input {
  width: 100%;
  height: 34px;
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-md);
  background: var(--bg-quinary);
  color: var(--text-primary);
  outline: none;
  padding: 0 10px;
  font-size: 13px;
  letter-spacing: 0;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
.dt-input:focus {
  border-color: var(--primary-color);
  background: var(--bg-secondary);
  box-shadow: 0 0 0 3px var(--primary-soft);
}
.time {
  text-align: center;
}
.inline-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: -2px;
}
.inline-actions button {
  width: auto;
  padding: 0 10px;
}
.custom-error {
  color: var(--error-color);
  background: var(--bg-error-light);
  border: 1px solid var(--failure-badge-border);
  border-radius: var(--radius-sm);
  padding: 7px 9px;
  font-size: 12px;
}
.custom-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 2px;
}
.custom-actions .btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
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
@media (max-width: 640px) {
  .range {
    width: 100%;
    overflow-x: auto;
  }
  .seg {
    white-space: nowrap;
  }
  .custom {
    left: 0;
    right: auto;
  }
  .dt-row {
    grid-template-columns: 42px minmax(0, 1fr);
  }
  .quick-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dt-row .time {
    grid-column: 2;
  }
}
</style>
