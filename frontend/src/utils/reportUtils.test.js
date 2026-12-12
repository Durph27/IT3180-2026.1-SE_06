import test from 'node:test'
import assert from 'node:assert/strict'
import { buildXlsxBytes } from './excelExport.js'
import {
  buildChannelBreakdown,
  buildFinancialReportExcelSheets,
  buildMonthlyRevenueSeries,
  extractEmvTransferContent,
  getReportDatePreset,
} from './reportUtils.js'

test('extractEmvTransferContent parses tag 62 subtag 08 from EMVCo QR string', () => {
  const purpose = 'BM P101 BM261212A1B2C3D4'
  const sub62 = `08${String(purpose.length).padStart(2, '0')}${purpose}`
  const qr = `00020101021253037045802VN62${String(sub62.length).padStart(2, '0')}${sub62}6304ABCD`
  assert.equal(extractEmvTransferContent(qr), purpose)
  assert.equal(extractEmvTransferContent('invalid'), '')
})

test('getReportDatePreset computes accurate Vietnam calendar boundaries', () => {
  assert.deepEqual(getReportDatePreset('this_month', '2026-12-12'), { from: '2026-12-01', to: '2026-12-12' })
  assert.deepEqual(getReportDatePreset('last_month', '2026-03-10'), { from: '2026-02-01', to: '2026-02-28' })
  assert.deepEqual(getReportDatePreset('this_quarter', '2026-11-05'), { from: '2026-10-01', to: '2026-11-05' })
  assert.deepEqual(getReportDatePreset('this_year', '2026-12-12'), { from: '2026-01-01', to: '2026-12-12' })
})

test('buildChannelBreakdown and buildMonthlyRevenueSeries aggregate posted payments accurately', () => {
  const revenue = {
    from: '2026-11-01',
    to: '2026-12-12',
    currency: 'VND',
    totalCollected: '500000.00',
    byChannel: [
      { channel: 'CASH', amount: '100000.00' },
      { channel: 'BANK_TRANSFER', amount: '150000.00' },
      { channel: 'QR', amount: '250000.00' },
      { channel: 'EWALLET', amount: '0.00' },
    ],
  }
  const payments = [
    { id: 'p1', channel: 'QR', amount: '250000.00', status: 'POSTED', paidAt: '2026-12-10T04:00:00Z' },
    { id: 'p2', channel: 'CASH', amount: '100000.00', status: 'POSTED', paidAt: '2026-11-15T04:00:00Z' },
    { id: 'p3', channel: 'BANK_TRANSFER', amount: '150000.00', status: 'POSTED', paidAt: '2026-12-11T04:00:00Z' },
    { id: 'p4', channel: 'CASH', amount: '999000.00', status: 'VOIDED', paidAt: '2026-12-11T04:00:00Z' },
  ]

  const breakdown = buildChannelBreakdown(revenue, payments)
  const qr = breakdown.find((c) => c.channel === 'QR')
  assert.equal(qr.amountCents, 25000000n)
  assert.equal(qr.count, 1)
  assert.equal(qr.percent, 50)

  const series = buildMonthlyRevenueSeries(payments, '2026-11-01', '2026-12-12')
  assert.equal(series.length, 2)
  assert.equal(series[0].key, '2026-11')
  assert.equal(series[0].amountCents, 10000000n)
  assert.equal(series[1].key, '2026-12')
  assert.equal(series[1].amountCents, 40000000n)
})

test('buildFinancialReportExcelSheets generates valid multi-sheet OOXML xlsx archive', () => {
  const sheets = buildFinancialReportExcelSheets({
    from: '2026-12-01',
    to: '2026-12-12',
    revenue: {
      totalCollected: '250000.00',
      byChannel: [{ channel: 'QR', amount: '250000.00' }],
    },
    paymentsInRange: [{ id: 'p1', channel: 'QR', amount: '250000.00', status: 'POSTED', paidAt: '2026-12-10T04:00:00Z' }],
    debtRows: [{ householdId: 'hh-1', periodId: 'per-1', billedAmount: '400000.00', paidAmount: '100000.00', outstandingAmount: '300000.00' }],
    contributionRows: [{ campaignId: 'camp-1', householdId: 'hh-1', pledgedAmount: null, paidAmount: '50000.00' }],
    householdMap: { 'hh-1': { code: 'HO-101' } },
    apartmentMap: { 'hh-1': { code: 'P101' } },
    periodMap: { 'per-1': { startDate: '2026-12-01', dueDate: '2026-12-20' } },
    campaignMap: { 'camp-1': { name: 'Quỹ khuyến học' } },
  })
  assert.equal(sheets.length, 3)
  assert.equal(sheets[1].rows[0][0], 'P101')
  assert.equal(sheets[1].rows[0][6], 300000)

  const bytes = buildXlsxBytes(sheets)
  // PK zip signature
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
})
