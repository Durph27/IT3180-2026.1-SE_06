import { test } from 'node:test'
import assert from 'node:assert/strict'
import { auditChanges, auditQuery, auditTime, emptyFilters } from './auditLogs.js'

const id = 'bbbe1234-d68f-4fe5-b543-4f3ecb462d9c'

test('empty audit filters are omitted and identifiers match the endpoint verbatim', () => {
  assert.deepEqual(auditQuery(emptyFilters), { params: {} })
  const query = { actorId: id, entityId: id, requestId: 'req-1', action: 'PUT', entityType: 'users' }
  assert.deepEqual(auditQuery({ ...query, requestId: ' req-1 ' }), { params: query })
  assert.ok(auditQuery({ actorId: 'bad' }).error)
  assert.ok(auditQuery({ entityId: '1-2-3-4-5' }).error)
})

test('an inclusive Vietnamese date range becomes a half-open instant interval even on leap days', () => {
  assert.deepEqual(auditQuery({ from: '2024-02-29', to: '2024-02-29' }), {
    params: { from: '2024-02-29T00:00:00+07:00', to: '2024-02-29T17:00:00.000Z' },
  })
  assert.ok(auditQuery({ from: '2025-01-01', to: '2024-12-31' }).error)
  assert.deepEqual(auditTime('2025-12-31T17:00:00Z'), { date: '01/01/2026', time: '00:00:00' })
})

test('comparison handles missing sides, zero versions and sanitized reasons', () => {
  assert.deepEqual(auditChanges({ beforeData: null, afterData: null }), [])
  assert.deepEqual(auditChanges({
    beforeData: { version: 0, status: 'DRAFT' },
    afterData: { version: 1, status: 'CANCELLED', auditReason: '[REDACTED]' },
  }), [
    { name: 'Phiên bản', before: '0', after: '1' },
    { name: 'Trạng thái', before: 'Bản nháp (DRAFT)', after: 'Đã hủy (CANCELLED)' },
    { name: 'Lý do', before: undefined, after: 'Đã ẩn' },
  ])
})

test('legacy request and result arrays keep field paths and exclude unrecognized fields', () => {
  const rows = auditChanges({ afterData: {
    request: { roleIds: [id], password: 'private' },
    result: [{ id, amount: 500, fullName: 'private' }], unknown: { status: 'private' },
  } })
  assert.deepEqual(rows.map((row) => row.name), ['Yêu cầu › Mã vai trò › 1', 'Kết quả › 1 › Mã bản ghi'])
  assert.ok(rows.every((row) => row.after === id))
})
