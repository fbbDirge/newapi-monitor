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

/** tokens 友好显示（中文量级：万/百万/千万/亿/万亿）。 */
export function formatTokens(n) {
  const v = Number(n) || 0
  const format = (value, digits = 1) => Number(value.toFixed(digits)).toLocaleString('zh-CN')
  if (v >= 1_000_000_000_000) return format(v / 1_000_000_000_000, 2) + '万亿'
  if (v >= 100_000_000) return format(v / 100_000_000, 2) + '亿'
  if (v >= 10_000_000) return format(v / 10_000_000, 1) + '千万'
  if (v >= 1_000_000) return format(v / 1_000_000, 1) + '百万'
  if (v >= 10_000) return format(v / 10_000, 1) + '万'
  return formatNumber(v)
}
