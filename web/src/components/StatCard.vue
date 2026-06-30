<script setup>
import AppIcon from './AppIcon.vue'

defineProps({
  label: String,
  value: [String, Number],
  unit: String,
  sub: String,
  badge: String, // 右上角小标签，如「最近7天」
  icon: String,
  // 主题色：blue green violet orange teal rose
  tone: { type: String, default: 'blue' },
})
</script>

<template>
  <div class="stat" :class="`tone-${tone}`">
    <span class="bar"></span>
    <div class="top">
      <span class="label">{{ label }}</span>
      <span v-if="badge" class="badge-tag">{{ badge }}</span>
    </div>
    <div class="value">
      <AppIcon v-if="icon" :name="icon" :size="18" class="ico" />
      <span class="value-main">{{ value }}</span>
      <span v-if="unit" class="value-unit">{{ unit }}</span>
    </div>
    <div v-if="sub" class="sub">{{ sub }}</div>
  </div>
</template>

<style scoped>
.stat {
  position: relative;
  padding: 16px 18px;
  border-radius: var(--radius-lg);
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
}
.bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.label {
  font-size: 13px;
  color: var(--text-secondary);
}
.badge-tag {
  font-size: 11px;
  color: var(--text-tertiary);
  background: var(--bg-tertiary);
  padding: 2px 7px;
  border-radius: 999px;
}
.value {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 26px;
  font-weight: 700;
  line-height: 1.1;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.value .ico {
  flex-shrink: 0;
}
.value-main {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.value-unit {
  flex-shrink: 0;
  align-self: flex-end;
  margin-bottom: 2px;
  color: var(--text-tertiary);
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
}
.sub {
  font-size: 12px;
  color: var(--text-tertiary);
}
/* 各色调：顶部色条 + 图标色 */
.tone-blue .bar { background: linear-gradient(90deg, #3b82f6, #60a5fa); }
.tone-blue .ico { color: #3b82f6; }
.tone-green .bar { background: linear-gradient(90deg, #16a34a, #4ade80); }
.tone-green .ico { color: #16a34a; }
.tone-violet .bar { background: linear-gradient(90deg, #8b5cf6, #a78bfa); }
.tone-violet .ico { color: #8b5cf6; }
.tone-orange .bar { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
.tone-orange .ico { color: #f59e0b; }
.tone-teal .bar { background: linear-gradient(90deg, #14b8a6, #2dd4bf); }
.tone-teal .ico { color: #14b8a6; }
.tone-rose .bar { background: linear-gradient(90deg, #ec4899, #f472b6); }
.tone-rose .ico { color: #ec4899; }
</style>
