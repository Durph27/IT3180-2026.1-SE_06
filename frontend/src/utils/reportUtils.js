import { todayInVietnam } from '../residents/validation.js'
import { formatMoney, periodMonthLabel, toCents } from './billingUtils.js'
import { PAYMENT_CHANNEL_LABELS } from './paymentUtils.js'

const CHANNEL_ORDER = ['QR', 'BANK_TRANSFER', 'CASH', 'EWALLET']

function pad2(n) {
  return String(n).padStart(2, '0')
}

function toIsoDate(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function addMonths(year, month, delta) {
  const idx = year * 12 + (month - 1) + delta
  const y = Math.floor(idx / 12)
  const m = (idx % 12) + 1
  return { year: y, month: m }
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function getReportDatePreset(preset, today = todayInVietnam()) {
  const [yStr, mStr] = today.split('-')
  const year = Number(yStr)
  const month = Number(mStr)

  switch (preset) {
    case 'this_month': {
      return { from: toIsoDate(year, month, 1), to: today }
    }
    case 'this_quarter': {
      const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1
      return { from: toIsoDate(year, qStartMonth, 1), to: today }
    }
    case 'last_6_months': {
      const start = addMonths(year, month, -5)
      return { from: toIsoDate(start.year, start.month, 1), to: today }
    }
    case 'this_year': {
      return { from: toIsoDate(year, 1, 1), to: today }
    }
    case 'last_month': {
      const prev = addMonths(year, month, -1)
      return {
        from: toIsoDate(prev.year, prev.month, 1),
        to: toIsoDate(prev.year, prev.month, daysInMonth(prev.year, prev.month)),
      }
    }
    default:
      return { from: toIsoDate(year, month, 1), to: today }
  }
}

/**
 * Parses EMVCo TLV string and extracts tag 62 -> subtag 08 (Purpose of Transaction).
 */
export function extractEmvTransferContent(qrContent) {
  if (!qrContent || typeof qrContent !== 'string') return ''
  const parseTlv = (str) => {
    const map = {}
    let idx = 0
    while (idx + 4 <= str.length) {
      const tag = str.slice(idx, idx + 2)
      const len = Number.parseInt(str.slice(idx + 2, idx + 4), 10)
      if (!Number.isFinite(len) || len < 0 || idx + 4 + len > str.length) break
      map[tag] = str.slice(idx + 4, idx + 4 + len)
      idx += 4 + len
    }
    return map
  }
  const root = parseTlv(qrContent)
  if (!root['62']) return ''
  const additional = parseTlv(root['62'])
  return additional['08'] || ''
}

function toVietnamMonthKey(isoTimestamp) {
  if (!isoTimestamp) return null
  const ms = Date.parse(isoTimestamp)
  if (Number.isNaN(ms)) return null
  // Vietnam is fixed UTC+7 (no DST)
  const vnDate = new Date(ms + 7 * 3600 * 1000)
  return `${vnDate.getUTCFullYear()}-${pad2(vnDate.getUTCMonth() + 1)}`
}

function toVietnamDateKey(isoTimestamp) {
  if (!isoTimestamp) return null
  const ms = Date.parse(isoTimestamp)
  if (Number.isNaN(ms)) return null
  const vnDate = new Date(ms + 7 * 3600 * 1000)
  return vnDate.toISOString().slice(0, 10)
}

export function filterPostedPaymentsInRange(payments = [], from, to) {
  return payments.filter((p) => {
    if (p.status !== 'POSTED') return false
    const day = toVietnamDateKey(p.paidAt)
    if (!day) return false
    if (from && day < from) return false
    if (to && day > to) return false
    return true
  })
}

export function buildChannelBreakdown(revenueReport, paymentsInRange = []) {
  const amountMap = new Map(CHANNEL_ORDER.map((ch) => [ch, 0n]))
  for (const row of revenueReport?.byChannel ?? []) {
    amountMap.set(row.channel, toCents(row.amount))
  }

  const countMap = new Map(CHANNEL_ORDER.map((ch) => [ch, 0]))
  for (const p of paymentsInRange) {
    if (p.status !== 'POSTED') continue
    countMap.set(p.channel, (countMap.get(p.channel) ?? 0) + 1)
  }

  let totalCents = toCents(revenueReport?.totalCollected)
  if (totalCents === 0n) {
    for (const v of amountMap.values()) totalCents += v
  }

  return CHANNEL_ORDER.map((channel) => {
    const amountCents = amountMap.get(channel) ?? 0n
    const percent = totalCents > 0n ? Number((amountCents * 1000n) / totalCents) / 10 : 0
    return {
      channel,
      label: PAYMENT_CHANNEL_LABELS[channel] || channel,
      amountCents,
      count: countMap.get(channel) ?? 0,
      percent,
    }
  })
}

export function buildMonthlyRevenueSeries(payments = [], from, to) {
  const byMonth = new Map()
  if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) {
    let [y, m] = from.split('-').map(Number)
    const [endY, endM] = to.split('-').map(Number)
    let guard = 0
    while ((y < endY || (y === endY && m <= endM)) && guard < 24) {
      const key = `${y}-${pad2(m)}`
      byMonth.set(key, { key, label: `T${pad2(m)}/${y}`, amountCents: 0n, count: 0 })
      const next = addMonths(y, m, 1)
      y = next.year
      m = next.month
      guard += 1
    }
  }

  for (const p of payments) {
    if (p.status !== 'POSTED') continue
    const day = toVietnamDateKey(p.paidAt)
    if (!day) continue
    if (from && day < from) continue
    if (to && day > to) continue
    const key = toVietnamMonthKey(p.paidAt)
    if (!key) continue
    const existing = byMonth.get(key) ?? {
      key,
      label: `T${key.slice(5)}/${key.slice(0, 4)}`,
      amountCents: 0n,
      count: 0,
    }
    existing.amountCents += toCents(p.amount)
    existing.count += 1
    byMonth.set(key, existing)
  }

  return [...byMonth.values()].sort((a, b) => a.key.localeCompare(b.key))
}

function centsToDongNumber(cents) {
  return Number(cents / 100n)
}

export function buildFinancialReportExcelSheets({
  from,
  to,
  revenue,
  paymentsInRange = [],
  debtRows = [],
  contributionRows = [],
  householdMap = {},
  apartmentMap = {},
  periodMap = {},
  campaignMap = {},
}) {
  const channels = buildChannelBreakdown(revenue, paymentsInRange)
  const revenueSheet = {
    name: 'Tong hop doanh thu',
    headers: ['Hạng mục / Kênh thu', 'Số giao dịch', 'Số tiền (VND)', 'Tỷ trọng (%)'],
    rows: [
      [`Khoảng thời gian: ${from} đến ${to}`, '', '', ''],
      ...channels.map((c) => [
        c.label,
        c.count,
        centsToDongNumber(c.amountCents),
        `${c.percent.toFixed(1)}%`,
      ]),
      [
        'TỔNG THỰC THU',
        paymentsInRange.filter((p) => p.status === 'POSTED').length,
        centsToDongNumber(toCents(revenue?.totalCollected)),
        '100.0%',
      ],
    ],
  }

  const debtSheet = {
    name: 'Cong no dong',
    headers: ['Căn hộ', 'Mã hộ', 'Kỳ thu', 'Hạn nộp', 'Phải thu (VND)', 'Đã thu (VND)', 'Còn nợ (VND)'],
    rows: debtRows.map((row) => {
      const hh = householdMap[row.householdId]
      const apt = apartmentMap[row.householdId]
      const period = periodMap[row.periodId]
      return [
        apt?.code || '—',
        hh?.code || row.householdId,
        period ? periodMonthLabel(period) : row.periodId,
        period?.dueDate || '—',
        centsToDongNumber(toCents(row.billedAmount)),
        centsToDongNumber(toCents(row.paidAmount)),
        centsToDongNumber(toCents(row.outstandingAmount)),
      ]
    }),
  }

  const contribSheet = {
    name: 'Dong gop tu nguyen',
    headers: ['Chiến dịch', 'Căn hộ', 'Mã hộ', 'Mức cam kết (VND)', 'Đã đóng góp (VND)'],
    rows: contributionRows.map((row) => {
      const campaign = campaignMap[row.campaignId]
      const hh = householdMap[row.householdId]
      const apt = apartmentMap[row.householdId]
      return [
        campaign?.name || row.campaignId,
        apt?.code || '—',
        hh?.code || row.householdId,
        row.pledgedAmount == null ? '—' : centsToDongNumber(toCents(row.pledgedAmount)),
        centsToDongNumber(toCents(row.paidAmount)),
      ]
    }),
  }

  if (debtSheet.rows.length === 0) {
    debtSheet.rows.push(['Không có công nợ tồn đọng', '', '', '', 0, 0, 0])
  }
  if (contribSheet.rows.length === 0) {
    contribSheet.rows.push(['Chưa có khoản đóng góp nào', '', '', 0, 0])
  }

  return [revenueSheet, debtSheet, contribSheet]
}

export function formatMoneyCompact(cents) {
  return formatMoney(cents)
}
