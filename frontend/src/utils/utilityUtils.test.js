import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyServerErrors,
  billTemplateCsv,
  buildImportPreview,
  customerKey,
  errorReportCsv,
  importPayload,
  itemStatus,
  linksToCreate,
  parseBillAmount,
  parseCsv,
  providerCodeFromName,
  readBillFile,
  summarizePreview,
  summarizeReconciliation,
} from './utilityUtils.js'

const PERIOD = { id: 'p1', snapshotDate: '2026-12-25' }
const SUBSCRIPTIONS = [
  { id: 's1', providerId: 'evn', customerCode: 'PD 0100', validFrom: '2024-01-01', validTo: null },
  { id: 's2', providerId: 'evn', customerCode: 'PD0200', validFrom: '2024-01-01', validTo: '2026-12-01' },
  { id: 's3', providerId: 'water', customerCode: 'NS-01', validFrom: '2024-01-01', validTo: null },
]

test('CSV accepts quotes, CRLF, a BOM and the semicolon Excel uses in Vietnamese', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\r\n'), [['a', 'b'], ['x, y', 'he said "hi"']])
  assert.deepEqual(parseCsv('a;b\n1.000;2\n'), [['a', 'b'], ['1.000', '2']])
})

test('the bill file needs the three columns, under Vietnamese or plain headers', () => {
  const read = readBillFile('Mã khách hàng;Số hóa đơn;Số tiền\nPD0100;HD-1;452.300\n;;\nPD0200;HD-2;10000\n')
  assert.equal(read.error, '')
  assert.deepEqual(read.rows, [
    { line: 2, customerCode: 'PD0100', billNo: 'HD-1', amountText: '452.300' },
    { line: 4, customerCode: 'PD0200', billNo: 'HD-2', amountText: '10000' },
  ])
  assert.match(readBillFile('ma_khach_hang,so_tien\nPD,1\n').error, /Thiếu cột so_hoa_don/)
  assert.match(readBillFile('ma_khach_hang,so_hoa_don,so_tien\n').error, /chưa có hóa đơn/)
  assert.match(readBillFile('').error, /không có dữ liệu/)
  const template = readBillFile(billTemplateCsv())
  assert.equal(template.error, '')
  assert.equal(template.rows.length, 2)
})

test('bill amounts are whole đồng; zero is allowed', () => {
  assert.equal(parseBillAmount('452.300'), '452300.00')
  assert.equal(parseBillAmount('452300 đ'), '452300.00')
  assert.equal(parseBillAmount('0'), '0.00')
  assert.equal(parseBillAmount('1000,50'), null)
  assert.equal(parseBillAmount('abc'), null)
  assert.equal(customerKey(' pd 0100 '), 'PD0100')
})

test('each row is checked against the provider codes valid on the snapshot date', () => {
  const rows = [
    { line: 2, customerCode: 'pd0100', billNo: 'HD-1', amountText: '452.300' },
    { line: 3, customerCode: 'PD0200', billNo: 'HD-2', amountText: '1000' },
    { line: 4, customerCode: 'NS-01', billNo: 'HD-3', amountText: '1000' },
    { line: 9, customerCode: 'XX', billNo: 'HD-4', amountText: '1000' },
    { line: 5, customerCode: '', billNo: '', amountText: '12,5' },
    { line: 6, customerCode: 'PD 0100', billNo: 'HD-1', amountText: '452300' },
    { line: 7, customerCode: 'PD0100', billNo: 'HD-OLD', amountText: '5000' },
    { line: 8, customerCode: 'PD0100', billNo: 'HD-CHANGED', amountText: '5000' },
  ]
  const existingBills = [
    { subscriptionId: 's1', providerBillNo: 'HD-OLD', amount: '5000.00' },
    { subscriptionId: 's1', providerBillNo: 'HD-CHANGED', amount: '4000.00' },
  ]
  const preview = buildImportPreview(rows, { subscriptions: SUBSCRIPTIONS, providerId: 'evn', period: PERIOD, existingBills, placeOf: () => 'Căn B1-0102', providers: [{ id: 'water', name: 'Nước sạch Hà Nội' }] })
  assert.deepEqual(preview.map((row) => row.status), ['ok', 'error', 'error', 'pick', 'error', 'error', 'duplicate', 'error'])
  assert.equal(preview[0].subscriptionId, 's1')
  assert.equal(preview[0].amount, '452300.00')
  assert.equal(preview[0].place, 'Căn B1-0102')
  assert.match(preview[1].errors[0], /PD0200 không có hộ ở vào ngày 25\/12\/2026/)
  assert.match(preview[2].errors[0], /NS-01 thuộc Nước sạch Hà Nội; hãy chọn đúng nhà cung cấp/)
  // A code never seen before waits for its apartment to be picked.
  assert.deepEqual(preview[3].errors, [])
  preview.splice(3, 1)
  assert.deepEqual(preview[3].errors, ['Thiếu mã khách hàng.', 'Thiếu số hóa đơn.', 'Số tiền "12,5" không hợp lệ; nhập số đồng nguyên, ví dụ 452300 hoặc 452.300.'])
  assert.match(preview[4].errors[0], /Trùng hóa đơn ở dòng 2/)
  assert.match(preview[6].errors[0], /đã được nhập với số tiền 4\.000 ₫/)

  assert.deepEqual(summarizePreview(preview), { total: 7, ready: 1, duplicates: 1, errors: 5, toPick: 0, amount: 45230000n })
  assert.deepEqual(importPayload(preview, 'p1'), [{ subscriptionId: 's1', periodId: 'p1', providerBillNo: 'HD-1', amount: '452300.00' }])
  assert.match(errorReportCsv(preview), /^﻿dong,ma_khach_hang,so_hoa_don,so_tien,loi\r\n3,PD0200,HD-2,1000,/)
})

test('codes follow the apartment: a new household is linked, a new code takes the picked apartment', () => {
  const occupancies = [
    { id: 'o-old', apartmentId: 'a1', householdId: 'h1', validFrom: '2024-01-01', validTo: '2026-11-15' },
    { id: 'o-new', apartmentId: 'a1', householdId: 'h2', validFrom: '2026-11-15', validTo: null },
    { id: 'o-b', apartmentId: 'a2', householdId: 'h3', validFrom: '2025-03-01', validTo: null },
  ]
  const subscriptions = [{ id: 's-old', providerId: 'evn', occupancyId: 'o-old', customerCode: 'PD0300', validFrom: '2024-01-01', validTo: '2026-11-15' }]
  const rows = [
    { line: 2, customerCode: 'PD0300', billNo: 'HD-1', amountText: '1000' },
    { line: 3, customerCode: 'PD0900', billNo: 'HD-2', amountText: '2000' },
    { line: 4, customerCode: 'pd 0900', billNo: 'HD-3', amountText: '3000' },
  ]
  const options = { subscriptions, providerId: 'evn', period: PERIOD, occupancies, placeOfOccupancy: (id) => `Căn của ${id}` }
  const waiting = buildImportPreview(rows, options)
  assert.deepEqual(waiting.map((row) => row.status), ['ok', 'pick', 'pick'])
  assert.deepEqual(waiting[0].link, { occupancyId: 'o-new', validFrom: '2026-11-15', place: 'Căn của o-new', moved: true })
  assert.equal(summarizePreview(waiting).toPick, 1)

  const picked = buildImportPreview(rows, { ...options, choices: new Map([['PD0900', 'o-b']]) })
  assert.deepEqual(picked.map((row) => row.status), ['ok', 'ok', 'ok'])
  assert.deepEqual(linksToCreate(picked), [
    { customerCode: 'PD0300', occupancyId: 'o-new', validFrom: '2026-11-15', place: 'Căn của o-new', moved: true },
    { customerCode: 'PD0900', occupancyId: 'o-b', validFrom: '2025-03-01', place: 'Căn của o-b', moved: false },
  ])
  const linked = new Map([['PD0300', 'new-1'], ['PD0900', 'new-2']])
  assert.deepEqual(importPayload(picked, 'p1', linked).map((row) => row.subscriptionId), ['new-1', 'new-2', 'new-2'])

  // Nobody lives there on the snapshot date: the bill cannot be placed.
  const empty = buildImportPreview(rows.slice(0, 1), { ...options, occupancies: occupancies.filter((row) => row.id !== 'o-new') })
  assert.match(empty[0].errors[0], /không có hộ ở vào ngày 25\/12\/2026/)
})

test('server errors land on the file rows that were sent', () => {
  const preview = buildImportPreview([
    { line: 2, customerCode: 'NS-01', billNo: 'X', amountText: '1' },
    { line: 3, customerCode: 'PD0100', billNo: 'A', amountText: '1000' },
    { line: 4, customerCode: 'PD0100', billNo: 'B', amountText: '2000' },
  ], { subscriptions: SUBSCRIPTIONS, providerId: 'evn', period: PERIOD })
  const marked = applyServerErrors(preview, [{ field: 'bills[1].periodId', message: 'Kỳ thu đã phát hành.' }])
  assert.deepEqual(marked.map((row) => row.status), ['error', 'ok', 'error'])
  assert.deepEqual(marked[2].errors, ['Kỳ thu đã phát hành.'])
})

test('reconciliation status asks to pass money on before chasing households', () => {
  const items = [
    { billedAmount: '1000.00', collectedAmount: '1000.00', remittedAmount: '1000.00' },
    { billedAmount: '1000.00', collectedAmount: '600.00', remittedAmount: '200.00' },
    { billedAmount: '1000.00', collectedAmount: '600.00', remittedAmount: '600.00' },
  ]
  assert.deepEqual(items.map(itemStatus), ['MATCHED', 'UNREMITTED', 'UNCOLLECTED'])
  assert.deepEqual(summarizeReconciliation(items), {
    billed: 300000n, collected: 220000n, remitted: 180000n, uncollected: 80000n, unremitted: 40000n, matched: 1, count: 3,
  })
})

test('provider codes come from the name and stay unique', () => {
  assert.equal(providerCodeFromName('Điện lực Hà Nội'), 'DIEN_LUC_HA_NOI')
  assert.equal(providerCodeFromName('Điện lực Hà Nội', ['dien_luc_ha_noi']), 'DIEN_LUC_HA_NOI_2')
})
