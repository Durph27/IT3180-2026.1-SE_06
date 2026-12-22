import test from 'node:test'
import assert from 'node:assert/strict'
import { invoiceStaleness, parseStep, periodContents, resumeStep, STEP_STATE, stepStates } from './feeWorkflowUtils.js'

const PERIOD = { id: 'p1', code: 'KY-2026-12', startDate: '2026-12-01', endDate: '2026-12-31', snapshotDate: '2026-12-20', dueDate: '2027-01-10', status: 'DRAFT' }
const FEES = [
  { id: 'area', name: 'Phí quản lý', basis: 'PER_M2', active: true },
  { id: 'car', name: 'Phí gửi xe', basis: 'PER_VEHICLE', active: true },
]
const RATES = {
  area: [{ id: 'r-area', feeTypeId: 'area', vehicleType: null, unitPrice: '7000.00', effectiveFrom: '2026-01-01', effectiveTo: null }],
  car: [{ id: 'r-car', feeTypeId: 'car', vehicleType: 'CAR', unitPrice: '1200000.00', effectiveFrom: '2026-01-01', effectiveTo: null }],
}
const line = (fields) => ({ id: `l-${fields.feeTypeId}`, invoiceId: 'i1', rateId: null, vehicleId: null, utilityBillId: null, quantity: '1.000', ...fields })
const INVOICES = [{
  id: 'i1', periodId: 'p1', status: 'DRAFT', lines: [
    line({ feeTypeId: 'area', rateId: 'r-area', unitPrice: '7000.00', quantity: '50.000' }),
    line({ feeTypeId: 'car', rateId: 'r-car', vehicleId: 'v1', unitPrice: '1200000.00' }),
    line({ feeTypeId: 'power', utilityBillId: 'b1', unitPrice: '452300.00' }),
  ],
}]
const BILLS = [{ id: 'b1', periodId: 'p1' }]

test('steps come from the address, only 1 to 5', () => {
  assert.equal(parseStep('3'), 3)
  assert.equal(parseStep('5'), 5)
  assert.equal(parseStep('0'), null)
  assert.equal(parseStep('6'), null)
  assert.equal(parseStep(null), null)
})

test('bills that match the price list and the imported bills are not stale', () => {
  assert.deepEqual(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: FEES, ratesByFeeType: RATES, utilityBills: BILLS }), { stale: false, reasons: [] })
})

test('a new price, a paused fee, a newly priced fee and a late utility bill each ask to generate again', () => {
  const repriced = {
    ...RATES,
    area: [
      { ...RATES.area[0], effectiveTo: '2026-12-15' },
      { id: 'r-area-2', feeTypeId: 'area', vehicleType: null, unitPrice: '8000.00', effectiveFrom: '2026-12-15', effectiveTo: null },
    ],
  }
  assert.match(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: FEES, ratesByFeeType: repriced, utilityBills: BILLS }).reasons[0], /Giá của Phí quản lý đã thay đổi/)

  // A price corrected in place keeps its id but not its amount.
  const corrected = { ...RATES, car: [{ ...RATES.car[0], unitPrice: '1300000.00' }] }
  assert.match(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: FEES, ratesByFeeType: corrected, utilityBills: BILLS }).reasons[0], /Phí gửi xe/)

  const paused = FEES.map((fee) => (fee.id === 'car' ? { ...fee, active: false } : fee))
  assert.match(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: paused, ratesByFeeType: RATES, utilityBills: BILLS }).reasons[0], /Phí gửi xe/)

  const added = [...FEES, { id: 'flat', name: 'Phí vệ sinh', basis: 'PER_APARTMENT', active: true }]
  const addedRates = { ...RATES, flat: [{ id: 'r-flat', feeTypeId: 'flat', vehicleType: null, unitPrice: '50000.00', effectiveFrom: '2026-12-01', effectiveTo: null }] }
  assert.match(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: added, ratesByFeeType: addedRates, utilityBills: BILLS }).reasons[0], /Phí vệ sinh mới có giá/)
  // A fee priced only from after the snapshot does not belong on this month's bills.
  const later = { ...addedRates, flat: [{ ...addedRates.flat[0], effectiveFrom: '2026-12-21' }] }
  assert.equal(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: added, ratesByFeeType: later, utilityBills: BILLS }).stale, false)

  const late = [...BILLS, { id: 'b2', periodId: 'p1' }, { id: 'b3', periodId: 'other' }]
  assert.deepEqual(invoiceStaleness({ period: PERIOD, invoices: INVOICES, feeTypes: FEES, ratesByFeeType: RATES, utilityBills: late }).reasons, ['1 hóa đơn điện nước được nhập sau khi lập phiếu.'])
})

test('sent periods and periods without bills are never stale', () => {
  const late = [...BILLS, { id: 'b2', periodId: 'p1' }]
  assert.equal(invoiceStaleness({ period: { ...PERIOD, status: 'ISSUED' }, invoices: INVOICES, feeTypes: FEES, ratesByFeeType: RATES, utilityBills: late }).stale, false)
  assert.equal(invoiceStaleness({ period: PERIOD, invoices: [], feeTypes: FEES, ratesByFeeType: RATES, utilityBills: late }).stale, false)
})

test('progress is read from the data, so it survives leaving the page', () => {
  const { DONE, WARNING, TODO, LOCKED } = STEP_STATE
  const args = { feeTypes: FEES, ratesByFeeType: RATES, utilityBills: BILLS }
  assert.deepEqual(stepStates({ period: null, ...args }), [TODO, LOCKED, LOCKED, LOCKED, LOCKED])
  assert.deepEqual(stepStates({ period: PERIOD, invoices: [], ...args }), [DONE, TODO, TODO, TODO, TODO])
  assert.deepEqual(stepStates({ period: PERIOD, invoices: INVOICES, ...args }), [DONE, DONE, DONE, DONE, TODO])
  // A utility bill imported after the bills were made reopens step 4 and flags step 5.
  assert.deepEqual(stepStates({ period: PERIOD, invoices: INVOICES, ...args, utilityBills: [...BILLS, { id: 'b2', periodId: 'p1' }] }), [DONE, DONE, DONE, TODO, WARNING])
  const unpriced = [...FEES, { id: 'flat', name: 'Phí vệ sinh', basis: 'PER_APARTMENT', active: true }]
  assert.equal(stepStates({ period: PERIOD, invoices: [], ...args, feeTypes: unpriced })[1], WARNING)
  assert.deepEqual(stepStates({ period: { ...PERIOD, status: 'ISSUED' }, invoices: INVOICES, ...args }), [DONE, DONE, DONE, DONE, DONE])
  // Moving on counts as having checked the prices, the maintenance and the utility bills.
  assert.deepEqual(stepStates({ period: PERIOD, invoices: [], ...args, current: 3 }), [DONE, DONE, TODO, TODO, TODO])
  assert.deepEqual(stepStates({ period: PERIOD, invoices: [], ...args, current: 4 }), [DONE, DONE, DONE, TODO, TODO])
  assert.deepEqual(stepStates({ period: PERIOD, invoices: [], ...args, current: 5 }), [DONE, DONE, DONE, DONE, TODO])
  assert.equal(stepStates({ period: PERIOD, invoices: [], ...args, feeTypes: unpriced, current: 3 })[1], WARNING)
})

test('"Tiếp tục" opens the price list before bills exist and the bills afterwards', () => {
  assert.equal(resumeStep(null), 1)
  assert.equal(resumeStep(PERIOD, []), 2)
  assert.equal(resumeStep(PERIOD, INVOICES), 5)
  assert.equal(resumeStep(PERIOD, [{ ...INVOICES[0], status: 'CANCELLED' }]), 2)
  assert.equal(resumeStep({ ...PERIOD, status: 'CLOSED' }, []), 5)
})

test('bills written by a maintenance round alone do not count as generated', () => {
  const maintenanceOnly = [{ id: 'i1', periodId: 'p1', status: 'DRAFT', lines: [line({ feeTypeId: 'mnt', unitPrice: '10000.00' })] }]
  assert.equal(resumeStep(PERIOD, maintenanceOnly), 2)
  assert.deepEqual(stepStates({ period: PERIOD, invoices: maintenanceOnly, feeTypes: FEES, ratesByFeeType: RATES }), [STEP_STATE.DONE, STEP_STATE.TODO, STEP_STATE.TODO, STEP_STATE.TODO, STEP_STATE.TODO])
  assert.equal(invoiceStaleness({ period: PERIOD, invoices: maintenanceOnly, feeTypes: FEES, ratesByFeeType: RATES, utilityBills: BILLS }).stale, false)
})

test('deleting a draft lists what goes with it', () => {
  const data = {
    invoices: [...INVOICES, { id: 'i2', periodId: 'p1', status: 'CANCELLED' }, { id: 'i3', periodId: 'other', status: 'DRAFT' }],
    maintenanceRounds: [{ id: 'm1', periodId: 'p1' }],
    utilityBills: [...BILLS, { id: 'b9', periodId: 'other' }],
  }
  assert.deepEqual(periodContents(PERIOD, data), { invoices: 1, rounds: 1, bills: 1 })
  assert.deepEqual(periodContents(PERIOD, {}), { invoices: 0, rounds: 0, bills: 0 })
})
