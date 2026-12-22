// Pass-through utilities (UC-44 … UC-46): reading a provider's bill file, checking every row before
// upload, and the figures of a reconciliation. Pure functions; the components only render them.
import { parseVndInput } from './feeValidation.js'
import { formatMoney, toCents } from './billingUtils.js'
import { formatDateVn } from './residentDirectoryUtils.js'

export const SERVICE_TYPES = Object.freeze([
  { value: 'ELECTRICITY', label: 'Điện' },
  { value: 'WATER', label: 'Nước' },
  { value: 'INTERNET', label: 'Internet' },
  { value: 'OTHER', label: 'Khác' },
])

export function serviceTypeLabel(value) {
  return SERVICE_TYPES.find((option) => option.value === value)?.label ?? value ?? '—'
}

export const MAX_IMPORT_ROWS = 1000
const BILL_NO_MAX = 80

/** Customer codes match without case or spaces, as on the server: "pd 0100" is "PD0100". */
export function customerKey(code) {
  return String(code ?? '').replace(/\s+/g, '').toUpperCase()
}

const activeOn = (row, date) => row.validFrom <= date && (!row.validTo || row.validTo > date)

// ---- CSV ----

/** RFC 4180 CSV with a comma or semicolon delimiter (Excel in Vietnamese saves ";"). */
export function parseCsv(text) {
  const source = String(text ?? '').replace(/^﻿/, '')
  const firstLine = source.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i += 1 }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) { row.push(field); field = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1
      row.push(field); rows.push(row); row = []; field = ''
    } else field += char
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row) }
  return rows
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(headers, rows) {
  // The BOM lets Excel open Vietnamese text as UTF-8.
  return `﻿${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

const HEADER_ALIASES = {
  customerCode: ['ma_khach_hang', 'ma_kh', 'customer_code', 'customercode'],
  billNo: ['so_hoa_don', 'so_hd', 'bill_no', 'provider_bill_no', 'providerbillno'],
  amount: ['so_tien', 'tien', 'amount', 'thanh_tien'],
}

function headerKey(cell) {
  return String(cell ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
    .trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

export const TEMPLATE_HEADERS = Object.freeze(['ma_khach_hang', 'so_hoa_don', 'so_tien'])

export function billTemplateCsv() {
  return toCsv(TEMPLATE_HEADERS, [['PD01000102', '0001234', '452300'], ['PD01000104', '0001235', '1.215.000']])
}

/**
 * Reads a provider's bill file into rows { line, customerCode, billNo, amountText }, where line is
 * the row number as Excel shows it (the header is line 1). Blank rows are skipped.
 */
export function readBillFile(text) {
  const table = parseCsv(text)
  const headerIndex = table.findIndex((row) => row.some((cell) => cell.trim() !== ''))
  if (headerIndex < 0) return { rows: [], error: 'File không có dữ liệu.' }
  const header = table[headerIndex].map(headerKey)
  const column = {}
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = header.findIndex((cell) => aliases.includes(cell))
    if (index < 0) return { rows: [], error: `Thiếu cột ${TEMPLATE_HEADERS[Object.keys(HEADER_ALIASES).indexOf(field)]}. Dòng đầu của file phải là: ${TEMPLATE_HEADERS.join(', ')}.` }
    column[field] = index
  }
  const rows = []
  for (let i = headerIndex + 1; i < table.length; i += 1) {
    const cells = table[i]
    if (cells.every((cell) => cell.trim() === '')) continue
    rows.push({
      line: i + 1,
      customerCode: (cells[column.customerCode] ?? '').trim(),
      billNo: (cells[column.billNo] ?? '').trim(),
      amountText: (cells[column.amount] ?? '').trim(),
    })
  }
  if (rows.length === 0) return { rows, error: 'File chỉ có dòng tiêu đề, chưa có hóa đơn nào.' }
  if (rows.length > MAX_IMPORT_ROWS) return { rows: [], error: `Mỗi lần nhập tối đa ${MAX_IMPORT_ROWS} hóa đơn; file có ${rows.length} dòng. Hãy tách file.` }
  return { rows, error: '' }
}

/** "452300", "452.300" or "452.300 đ" → "452300.00"; zero is allowed for a bill. */
export function parseBillAmount(text) {
  if (/^0+([.,]0{1,2})?\s*(đ|₫)?$/i.test(String(text ?? '').trim())) return '0.00'
  return parseVndInput(text)
}

// ---- Checking rows before upload ----

/**
 * Who a customer code bills on the snapshot date. Codes follow the apartment: a code last used by a
 * household that has since left is linked to whoever lives in that apartment now. A code never seen
 * before waits for the accountant to pick the apartment (`choices`, keyed by customerKey).
 * Returns { subscription } for a code in use, { link } for a new link to create, or { error }/{ pick }.
 */
function resolveCode(code, { candidates, at, occupancies, choices, placeOfOccupancy, apartmentCode }) {
  const inUse = candidates.find((candidate) => activeOn(candidate, at))
  if (inUse) return { subscription: inUse }
  const occupancyById = new Map(occupancies.map((row) => [row.id, row]))
  const livingIn = (apartmentId) => occupancies.find((row) => row.apartmentId === apartmentId && activeOn(row, at))
  if (candidates.length > 0) {
    const latest = [...candidates].sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]
    const apartmentId = occupancyById.get(latest.occupancyId)?.apartmentId
    const current = apartmentId && livingIn(apartmentId)
    if (!current) return { error: `Căn ${apartmentCode(apartmentId) ?? 'của mã'} ${code} không có hộ ở vào ngày ${formatDateVn(at)}.` }
    const validFrom = latest.validTo && latest.validTo > current.validFrom ? latest.validTo : current.validFrom
    if (!latest.validTo || validFrom > at) return { error: `Mã khách hàng ${code} không hiệu lực vào ngày ${formatDateVn(at)}.` }
    return { link: { occupancyId: current.id, validFrom, place: placeOfOccupancy(current.id), moved: latest.occupancyId !== current.id } }
  }
  const chosen = occupancyById.get(choices.get(customerKey(code)))
  if (!chosen) return { pick: true }
  return { link: { occupancyId: chosen.id, validFrom: chosen.validFrom, place: placeOfOccupancy(chosen.id), moved: false } }
}

/**
 * Checks each row against the chosen provider's customer codes and the period's existing bills.
 * status: 'ok' (will be imported), 'duplicate' (already imported with the same amount, skipped),
 * 'pick' (a new code: choose its apartment) or 'error' with one or more messages. A row with `link`
 * creates its customer code just before the import. The server checks again.
 */
export function buildImportPreview(rows, {
  subscriptions = [], providerId, period, existingBills = [], placeOf = () => '', providers = [],
  occupancies = [], choices = new Map(), placeOfOccupancy = () => '', apartmentCode = () => null,
}) {
  const at = period?.snapshotDate
  const byCode = new Map()
  const elsewhere = new Map()
  for (const subscription of subscriptions) {
    const key = customerKey(subscription.customerCode)
    if (subscription.providerId !== providerId) elsewhere.set(key, subscription.providerId)
    else byCode.set(key, [...(byCode.get(key) ?? []), subscription])
  }
  const providerName = (id) => providers.find((provider) => provider.id === id)?.name ?? 'nhà cung cấp khác'
  const existing = new Map(existingBills.map((bill) => [`${bill.subscriptionId}|${bill.providerBillNo}`, bill]))
  const firstLine = new Map()
  return rows.map((row) => {
    const errors = []
    const result = { ...row, amount: null, subscriptionId: null, link: null, place: '', status: 'ok', errors }
    const key = customerKey(row.customerCode)
    const candidates = byCode.get(key) ?? []
    let pick = false
    if (!row.customerCode) errors.push('Thiếu mã khách hàng.')
    else if (candidates.length === 0 && elsewhere.has(key)) {
      errors.push(`Mã khách hàng ${row.customerCode} thuộc ${providerName(elsewhere.get(key))}; hãy chọn đúng nhà cung cấp.`)
    } else if (at) {
      const resolved = resolveCode(row.customerCode, { candidates, at, occupancies, choices, placeOfOccupancy, apartmentCode })
      if (resolved.error) errors.push(resolved.error)
      else if (resolved.pick) pick = true
      else if (resolved.subscription) {
        result.subscriptionId = resolved.subscription.id
        result.place = placeOf(resolved.subscription)
      } else {
        result.link = resolved.link
        result.place = resolved.link.place
      }
    }
    if (!row.billNo) errors.push('Thiếu số hóa đơn.')
    else if (row.billNo.length > BILL_NO_MAX) errors.push(`Số hóa đơn dài quá ${BILL_NO_MAX} ký tự.`)
    result.amount = parseBillAmount(row.amountText)
    if (!row.amountText) errors.push('Thiếu số tiền.')
    else if (!result.amount) errors.push(`Số tiền "${row.amountText}" không hợp lệ; nhập số đồng nguyên, ví dụ 452300 hoặc 452.300.`)
    const owner = result.subscriptionId ?? (result.link ? `moi:${key}` : null)
    if (owner && row.billNo) {
      const identity = `${owner}|${row.billNo}`
      if (firstLine.has(identity)) errors.push(`Trùng hóa đơn ở dòng ${firstLine.get(identity)}.`)
      else firstLine.set(identity, row.line)
      const old = result.subscriptionId ? existing.get(identity) : null
      if (old && result.amount && errors.length === 0) {
        if (toCents(old.amount) === toCents(result.amount)) result.status = 'duplicate'
        else errors.push(`Hóa đơn này đã được nhập với số tiền ${formatMoney(toCents(old.amount))}.`)
      }
    }
    if (errors.length > 0) result.status = 'error'
    else if (pick) result.status = 'pick'
    return result
  })
}

/** The customer codes to create before importing: one per new code. */
export function linksToCreate(preview) {
  const links = new Map()
  for (const row of preview) {
    const key = customerKey(row.customerCode)
    if (row.status === 'ok' && row.link && !links.has(key)) links.set(key, { customerCode: row.customerCode, ...row.link })
  }
  return [...links.values()]
}

export function summarizePreview(preview) {
  const count = (status) => preview.filter((row) => row.status === status).length
  const ready = preview.filter((row) => row.status === 'ok')
  return {
    total: preview.length,
    ready: ready.length,
    duplicates: count('duplicate'),
    errors: count('error'),
    toPick: new Set(preview.filter((row) => row.status === 'pick').map((row) => customerKey(row.customerCode))).size,
    amount: ready.reduce((sum, row) => sum + toCents(row.amount), 0n),
  }
}

/** The request body: only rows that are new; duplicates are already stored. */
export function importPayload(preview, periodId, linked = new Map()) {
  return preview.filter((row) => row.status === 'ok').map((row) => ({
    subscriptionId: row.subscriptionId ?? linked.get(customerKey(row.customerCode)), periodId, providerBillNo: row.billNo, amount: row.amount,
  }))
}

/** Puts the server's per-row details (bills[i].field) back on the file rows that were sent. */
export function applyServerErrors(preview, details = []) {
  const sent = preview.filter((row) => row.status === 'ok')
  const messages = new Map()
  for (const detail of details) {
    const match = /^bills\[(\d+)\]/.exec(detail.field ?? '')
    const row = match ? sent[Number(match[1])] : null
    if (row) messages.set(row, [...(messages.get(row) ?? []), detail.message])
  }
  return preview.map((row) => (messages.has(row) ? { ...row, status: 'error', errors: [...row.errors, ...messages.get(row)] } : row))
}

export function errorReportCsv(preview) {
  return toCsv(['dong', ...TEMPLATE_HEADERS, 'loi'], preview.filter((row) => row.status === 'error')
    .map((row) => [row.line, row.customerCode, row.billNo, row.amountText, row.errors.join(' ')]))
}

// ---- Reconciliation ----

export const ITEM_STATUS = Object.freeze({
  MATCHED: { label: 'Khớp', tone: 'success' },
  UNREMITTED: { label: 'Chưa chuyển đủ', tone: 'warning' },
  UNCOLLECTED: { label: 'Hộ chưa nộp đủ', tone: 'neutral' },
})

/** What still needs doing for one bill: pass money on first, then chase the household. */
export function itemStatus(item) {
  const billed = toCents(item.billedAmount)
  const collected = toCents(item.collectedAmount)
  const remitted = toCents(item.remittedAmount)
  if (remitted < collected) return 'UNREMITTED'
  if (collected < billed) return 'UNCOLLECTED'
  return 'MATCHED'
}

export function summarizeReconciliation(items = []) {
  const sum = (field) => items.reduce((total, item) => total + toCents(item[field]), 0n)
  const billed = sum('billedAmount')
  const collected = sum('collectedAmount')
  const remitted = sum('remittedAmount')
  return {
    billed, collected, remitted,
    uncollected: billed - collected,
    unremitted: collected - remitted,
    matched: items.filter((item) => itemStatus(item) === 'MATCHED').length,
    count: items.length,
  }
}

export function reconciliationSheets(rows) {
  const money = (value) => Number(toCents(value) / 100n)
  return [{
    name: 'Doi soat',
    headers: ['STT', 'Căn hộ', 'Mã khách hàng', 'Số hóa đơn', 'Phải thu', 'Đã thu', 'Đã chuyển', 'Chưa chuyển', 'Trạng thái', 'Ghi chú'],
    rows: rows.map((row, index) => [
      index + 1, row.place, row.customerCode, row.billNo,
      money(row.billedAmount), money(row.collectedAmount), money(row.remittedAmount),
      Number((toCents(row.collectedAmount) - toCents(row.remittedAmount)) / 100n),
      ITEM_STATUS[itemStatus(row)].label, row.note ?? '',
    ]),
  }]
}

/** Provider codes are unique and short; derived from the name ("Điện lực Hà Nội" → "DIEN_LUC_HA_NOI"). */
export function providerCodeFromName(name, existingCodes = []) {
  const base = String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'D')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 26).replace(/_+$/, '') || 'NCC'
  const taken = new Set(existingCodes.map((code) => String(code).toUpperCase()))
  if (!taken.has(base)) return base
  for (let suffix = 2; ; suffix += 1) if (!taken.has(`${base}_${suffix}`)) return `${base}_${suffix}`
}
