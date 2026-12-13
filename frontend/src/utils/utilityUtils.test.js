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
  assert.deepEqual(preview.map((row) => row.status), ['ok', 'error', 'error', 'error', 'error', 'error', 'duplicate', 'error'])
  assert.equal(preview[0].subscriptionId, 's1')
  assert.equal(preview[0].amount, '452300.00')
  assert.equal(preview[0].place, 'Căn B1-0102')
  assert.match(preview[1].errors[0], /không hiệu lực tại ngày chốt 25\/12\/2026/)
  assert.match(preview[2].errors[0], /NS-01 thuộc Nước sạch Hà Nội; hãy chọn đúng nhà cung cấp/)
  assert.match(preview[3].errors[0], /XX chưa được gắn với căn hộ/)
  preview.splice(3, 1)
  assert.deepEqual(preview[3].errors, ['Thiếu mã khách hàng.', 'Thiếu số hóa đơn.', 'Số tiền "12,5" không hợp lệ; nhập số đồng nguyên, ví dụ 452300 hoặc 452.300.'])
  assert.match(preview[4].errors[0], /Trùng hóa đơn ở dòng 2/)
  assert.match(preview[6].errors[0], /đã được nhập với số tiền 4\.000 ₫/)

  assert.deepEqual(summarizePreview(preview), { total: 7, ready: 1, duplicates: 1, errors: 5, amount: 45230000n })
  assert.deepEqual(importPayload(preview, 'p1'), [{ subscriptionId: 's1', periodId: 'p1', providerBillNo: 'HD-1', amount: '452300.00' }])
  assert.match(errorReportCsv(preview), /^﻿dong,ma_khach_hang,so_hoa_don,so_tien,loi\r\n3,PD0200,HD-2,1000,/)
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
