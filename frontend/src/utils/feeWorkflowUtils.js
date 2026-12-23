import { GENERATED_BASES, isMaintenanceFeeType, rateActiveAt, toCents } from './billingUtils.js'

/**
 * The five steps an accountant goes through every month. The billing period comes first because
 * everything after it hangs off its first day: the price that applies, the maintenance split and
 * the imported utility bills.
 */
export const WORKFLOW_STEPS = Object.freeze([
  { number: 1, label: 'Đợt thu' },
  { number: 2, label: 'Phí định kỳ' },
  { number: 3, label: 'Phí phát sinh' },
  { number: 4, label: 'Điện nước' },
  { number: 5, label: 'Phiếu báo phí' },
])

export const BILLS_STEP = WORKFLOW_STEPS.length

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

/** Utility bills of the period imported after the draft bills were made. */
function pendingUtilityBills(period, invoices, utilityBills) {
  const billed = new Set(live(invoices).filter((invoice) => invoice.periodId === period.id)
    .flatMap((invoice) => invoice.lines ?? []).map((line) => line.utilityBillId).filter(Boolean))
  return utilityBills.filter((bill) => bill.periodId === period.id && !billed.has(bill.id))
}

/**
 * Whether the draft bills still match what steps 2 and 4 now say. Generating again fixes each of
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

  const pendingBills = pendingUtilityBills(period, invoices, utilityBills)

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
  if (!period) return WORKFLOW_STEPS.map((step) => (step.number === 1 ? STEP_STATE.TODO : STEP_STATE.LOCKED))
  const sent = period.status !== 'DRAFT'
  const generated = billsGenerated(period, invoices)
  const staleness = invoiceStaleness({ period, invoices, feeTypes, ratesByFeeType, utilityBills })
  const missingPrices = !sent && feesWithoutPriceAt({ feeTypes, ratesByFeeType }, period.snapshotDate).length > 0
  const lateUtilityBills = !sent && generated && pendingUtilityBills(period, invoices, utilityBills).length > 0
  // Checking a step is done once the accountant has moved past it or made the bills.
  const passed = (number) => sent || current > number || generated
  return [
    STEP_STATE.DONE,
    missingPrices ? STEP_STATE.WARNING : passed(2) ? STEP_STATE.DONE : STEP_STATE.TODO,
    passed(3) ? STEP_STATE.DONE : STEP_STATE.TODO,
    !lateUtilityBills && passed(4) ? STEP_STATE.DONE : STEP_STATE.TODO,
    sent ? STEP_STATE.DONE : staleness.stale ? STEP_STATE.WARNING : STEP_STATE.TODO,
  ]
}

/** Where "Tiếp tục" lands: the first step still to do, or the bills once they exist. */
export function resumeStep(period, invoices = []) {
  if (!period) return 1
  if (period.status !== 'DRAFT') return BILLS_STEP
  return billsGenerated(period, invoices) ? BILLS_STEP : 2
}

/** What goes with a draft period: its draft bills, maintenance rounds and imported utility bills. */
export function periodContents(period, data) {
  const ofPeriod = (rows = []) => rows.filter((row) => row.periodId === period.id).length
  return {
    invoices: (data.invoices ?? []).filter((row) => row.periodId === period.id && row.status !== 'CANCELLED').length,
    rounds: ofPeriod(data.maintenanceRounds),
    bills: ofPeriod(data.utilityBills),
  }
}
