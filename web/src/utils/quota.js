// 配额换算：new-api 默认 500000 quota = 1 货币单位（QUOTA_PER_UNIT）。
// 本实例汇率设为 1 人民币 = 1 美金，按人民币 ¥ 计价展示。
// 如你的实例改过 QUOTA_PER_UNIT，调整这里的常量即可。
export const QUOTA_PER_UNIT = 500000

// 货币符号（本实例用人民币）
export const CURRENCY_SYMBOL = '¥'

/** quota → 货币数值。 */
export function quotaToAmount(quota) {
  return (Number(quota) || 0) / QUOTA_PER_UNIT
}

/** quota → '¥x.xx' 字符串。 */
export function formatAmount(quota, digits = 2) {
  return CURRENCY_SYMBOL + quotaToAmount(quota).toFixed(digits)
}

// 兼容旧引用名（语义已改为按货币单位换算，符号为 ¥）
export const quotaToUsd = quotaToAmount
export const formatUsd = formatAmount

/** 大数字千分位。 */
export function formatNumber(n) {
  return (Number(n) || 0).toLocaleString('en-US')
}

/** tokens 友好显示（k/M）。 */
export function formatTokens(n) {
  const v = Number(n) || 0
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(2) + 'M'
  if (v >= 1000) return (v / 1000).toFixed(1) + 'k'
  return String(v)
}
