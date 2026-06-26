<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { searchUsers, pickPage } from '@/api/newapi'
import AppIcon from './AppIcon.vue'

const props = defineProps({ modelValue: { type: String, default: '' } })
const emit = defineEmits(['update:modelValue'])

const keyword = ref('')
const open = ref(false)
const loading = ref(false)
const options = ref([])
let timer = null
let requestSeq = 0
let skipNextKeywordFetch = false

async function fetchUsers(kw) {
  const seq = ++requestSeq
  loading.value = true
  try {
    const data = await searchUsers({ keyword: kw, pageSize: 20 })
    if (seq !== requestSeq) return
    options.value = pickPage(data).items
  } catch (e) {
    if (seq !== requestSeq) return
    options.value = []
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(keyword, (kw) => {
  clearTimeout(timer)
  if (skipNextKeywordFetch) {
    skipNextKeywordFetch = false
    return
  }
  if (!open.value) return
  timer = setTimeout(() => fetchUsers(kw), 250)
})

watch(
  () => props.modelValue,
  (value) => {
    if (value !== keyword.value) keyword.value = value || ''
  },
  { immediate: true },
)

onBeforeUnmount(() => clearTimeout(timer))

function openDropdown() {
  open.value = true
  if (!options.value.length) fetchUsers(keyword.value)
}

function closeIfOutside(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) open.value = false
}

function pick(username) {
  emit('update:modelValue', username)
  keyword.value = username
  open.value = false
}

function clear() {
  emit('update:modelValue', '')
  skipNextKeywordFetch = true
  keyword.value = ''
  open.value = true
  clearTimeout(timer)
  fetchUsers('')
}
</script>

<template>
  <div class="user-filter" @focusout="closeIfOutside" tabindex="-1">
    <div class="field">
      <AppIcon name="search" :size="15" class="ico" />
      <input
        v-model="keyword"
        class="input"
        placeholder="按用户名筛选（留空为全部）"
        @focus="openDropdown"
        @click="openDropdown"
      />
      <button v-if="modelValue || keyword" class="clear" @mousedown.prevent="clear">×</button>
    </div>
    <div v-if="open" class="dropdown card">
      <div v-if="loading" class="item muted">加载中…</div>
      <div v-else-if="!options.length" class="item muted">无匹配用户</div>
      <button
        v-for="u in options"
        :key="u.id"
        class="item"
        :class="{ active: u.username === modelValue }"
        @mousedown.prevent="pick(u.username)"
      >
        <span class="name">{{ u.username }}</span>
        <span class="meta">{{ u.display_name || '' }} · {{ u.group }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.user-filter {
  position: relative;
  width: 240px;
}
.field {
  position: relative;
  display: flex;
  align-items: center;
}
.field .ico {
  position: absolute;
  left: 10px;
  color: var(--text-tertiary);
}
.field .input {
  width: 100%;
  padding-left: 32px;
  padding-right: 26px;
}
.clear {
  position: absolute;
  right: 8px;
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 16px;
  cursor: pointer;
  line-height: 1;
}
.dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 280px;
  overflow-y: auto;
  z-index: 20;
  padding: 4px;
  box-shadow: var(--floating-shadow);
}
.item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 7px 10px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  border-radius: var(--radius-sm);
  cursor: pointer;
  text-align: left;
}
.item:hover {
  background: var(--bg-hover);
}
.item.active {
  background: var(--primary-soft);
}
.item.muted {
  color: var(--text-tertiary);
  cursor: default;
}
.name {
  font-size: 13px;
  font-weight: 500;
}
.meta {
  font-size: 11px;
  color: var(--text-tertiary);
}
</style>
