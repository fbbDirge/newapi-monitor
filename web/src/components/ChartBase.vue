<script setup>
import { nextTick, onMounted, onBeforeUnmount, ref, watch, shallowRef } from 'vue'
import * as echarts from 'echarts'
import { useThemeStore } from '@/stores/theme'

const props = defineProps({
  option: { type: Object, required: true },
  height: { type: String, default: '300px' },
})

const el = ref(null)
const chart = shallowRef(null)
const theme = useThemeStore()
let resizeObserver
let resizeFrame = 0

// 跟随主题的坐标轴/文字颜色，注入到每次 setOption。
// 注意：xAxis/yAxis 可能是单个对象，也可能是数组（多轴），需分别处理，
// 否则用对象展开会破坏数组结构，导致 ECharts 报「yAxis 0 not found」。
function themedOption(opt) {
  const css = getComputedStyle(document.documentElement)
  const text = css.getPropertyValue('--text-secondary').trim()
  const grid = css.getPropertyValue('--chart-grid').trim()

  // axisLabel 用合并而非覆盖，保留调用方传入的 width/overflow/formatter 等
  const themeX = (ax) => ({
    ...ax,
    axisLine: { lineStyle: { color: grid } },
    axisLabel: { color: text, ...(ax.axisLabel || {}) },
    splitLine: { show: false },
  })
  const themeY = (ax) => ({
    ...ax,
    axisLine: { show: false },
    axisLabel: { color: text, ...(ax.axisLabel || {}) },
    splitLine: { lineStyle: { color: grid } },
  })
  const mapAxis = (axis, fn) =>
    Array.isArray(axis) ? axis.map(fn) : axis ? fn(axis) : axis

  const out = { textStyle: { color: text }, ...opt }
  if (opt.xAxis) out.xAxis = mapAxis(opt.xAxis, themeX)
  if (opt.yAxis) out.yAxis = mapAxis(opt.yAxis, themeY)
  return out
}

function render() {
  if (!chart.value) return
  chart.value.setOption(themedOption(props.option), true)
}

function resize() {
  chart.value?.resize()
}

function queueResize() {
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0
    resize()
  })
}

onMounted(() => {
  chart.value = echarts.init(el.value)
  render()
  resizeObserver = new ResizeObserver(queueResize)
  resizeObserver.observe(el.value)
  window.addEventListener('resize', queueResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', queueResize)
  resizeObserver?.disconnect()
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  chart.value?.dispose()
})

watch(() => props.option, render, { deep: true })
watch(
  () => props.height,
  async () => {
    await nextTick()
    queueResize()
  },
)
watch(() => theme.theme, render)
</script>

<template>
  <div ref="el" :style="{ width: '100%', height }"></div>
</template>
