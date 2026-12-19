import { GENERATED_BASES, isMaintenanceFeeType, rateActiveAt, toCents } from './billingUtils.js'

/**
 * The four steps an accountant goes through every month. The billing period comes first because
 * everything after it hangs off its snapshot date: the price that applies, the maintenance split
 * and the imported utility bills.
 */
export const WORKFLOW_STEPS = Object.freeze([
  { number: 1, label: 'Đợt thu' },
  { number: 2, label: 'Phí định kỳ' },
  { number: 3, label: 'Khoản phát sinh' },
  { number: 4, label: 'Phiếu báo phí' },
])

export const PERIOD_STATUS_TONE = Object.freeze({ DRAFT: 'warning', ISSUED: 'info', CLOSED: 'success' })

export const STEP_STATE = Object.freeze({ DONE: 'done', WARNING: 'warning', TODO: 'todo', LOCKED: 'locked' })

export function parseStep(value) {
  const number = Number(value)
  return WORKFLOW_STEPS.some((step) => step.number === number) ? number : null
}

const live = (invoices = []) => invoices.filter((invoice) => invoice.status !== 'CANCELLED')

/**
 * Whether step 4 has run. A maintenance round already writes draft bills holding only its own
 * line, so a bill counts once it has a price-list line or an imported utility bill on it.
 */
export function billsGenerated(period, invoices = []) {
  return Boolean(period) && live(invoices).some((invoice) => invoice.periodId === period.id
    && (invoice.lines ?? []).some((line) => line.rateId || line.utilityBillId))
}

// Every occupancy gets a line for these, so a priced fee missing from every bill was added later.
const ALWAYS_BILLED = Object.freeze(['PER_M2', 'PER_APARTMENT'])

const namesOf = (fees) => [...new Set(fees.map((fee) => fee.name))].sort((a, b) => a.localeCompare(b, 'vi'))

/**
 * Whether the draft bills still match what steps 2 and 3 now say. Generating again fixes each of
 * these on the backend: it reprices or drops price-list lines, adds newly priced fees and puts the
 * imported utility bills on their apartments' bills.
 */
export function invoiceStaleness({ period, invoices = [], feeTypes = [], ratesByFeeType = {}, utilityBills = [] }) {
  if (!period || period.status !== 'DRAFT' || !billsGenerated(period, invoices)) return { stale: false, reasons: [] }
  const bills = live(invoices).filter((invoice) => invoice.periodId === period.id)
  const at = period.snapshotDate
  const feesById = new Map(feeTypes.map((fee) => [fee.id, fee]))
  const lines = bills.flatMap((invoice) => invoice.lines ?? [])

  const repriced = []
  for (const line of lines) {
    if (!line.rateId) continue
    const fee = feesById.get(line.feeTypeId)
    const rates = ratesByFeeType[line.feeTypeId] ?? []
    const rate = rates.find((row) => row.id === line.rateId)
    const current = fee?.active && rate
      ? rates.find((row) => (row.vehicleType ?? null) === (rate.vehicleType ?? null) && rateActiveAt(row, at))
      : null
    if (!current || current.id !== line.rateId || toCents(current.unitPrice) !== toCents(line.unitPrice)) {
      repriced.push(fee ?? { name: line.description })
    }
  }

  const billedFees = new Set(lines.map((line) => line.feeTypeId))
  const added = feeTypes.filter((fee) => fee.active && ALWAYS_BILLED.includes(fee.basis) && !billedFees.has(fee.id)
    && !isMaintenanceFeeType(fee, ratesByFeeType[fee.id] ?? [])
    && (ratesByFeeType[fee.id] ?? []).some((rate) => rateActiveAt(rate, at)))

  const billedBills = new Set(lines.map((line) => line.utilityBillId).filter(Boolean))
  const pendingBills = utilityBills.filter((bill) => bill.periodId === period.id && !billedBills.has(bill.id))

  const reasons = []
  if (repriced.length > 0) reasons.push(`Giá của ${namesOf(repriced).join(', ')} đã thay đổi sau khi lập phiếu.`)
  if (added.length > 0) reasons.push(`${namesOf(added).join(', ')} mới có giá nhưng chưa có trên phiếu.`)
  if (pendingBills.length > 0) reasons.push(`${pendingBills.length} hóa đơn điện nước được nhập sau khi lập phiếu.`)
  return { stale: reasons.length > 0, reasons }
}

/** Fees the monthly bills compute that have no price on the snapshot date. */
export function feesWithoutPriceAt({ feeTypes = [], ratesByFeeType = {} }, date) {
  return feeTypes.filter((fee) => fee.active && GENERATED_BASES.includes(fee.basis)
    && !isMaintenanceFeeType(fee, ratesByFeeType[fee.id] ?? [])
    && !(ratesByFeeType[fee.id] ?? []).some((rate) => rateActiveAt(rate, date)))
}

/**
 * The state of each step, read from the data rather than remembered, so leaving the page and
 * coming back shows the same progress. Without a period only the first step can be opened.
 */
export function stepStates({ period, invoices = [], feeTypes = [], ratesByFeeType = {}, utilityBills = [], current = 1 }) {
  if (!period) return [STEP_STATE.TODO, STEP_STATE.LOCKED, STEP_STATE.LOCKED, STEP_STATE.LOCKED]
  const sent = period.status !== 'DRAFT'
  const generated = billsGenerated(period, invoices)
  const staleness = invoiceStaleness({ period, invoices, feeTypes, ratesByFeeType, utilityBills })
  const missingPrices = !sent && feesWithoutPriceAt({ feeTypes, ratesByFeeType }, period.snapshotDate).length > 0
  return [
    STEP_STATE.DONE,
    // Checking the prices is done once the accountant has moved past them.
    missingPrices ? STEP_STATE.WARNING : sent || generated || current > 2 ? STEP_STATE.DONE : STEP_STATE.TODO,
    sent || current > 3 || (generated && !staleness.stale) ? STEP_STATE.DONE : STEP_STATE.TODO,
    sent ? STEP_STATE.DONE : staleness.stale ? STEP_STATE.WARNING : STEP_STATE.TODO,
  ]
}

/** Where "Tiếp tục" lands: the first step still to do, or the bills once they exist. */
export function resumeStep(period, invoices = []) {
  if (!period) return 1
  if (period.status !== 'DRAFT') return 4
  return billsGenerated(period, invoices) ? 4 : 2
}
