import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addFiles,
  allowedTransitions,
  countByStatus,
  dataCorrectionTitle,
  fileToBase64,
  filesToAttachments,
  filterTickets,
  formatFileSize,
  isFinalStatus,
  MAX_FILE_BYTES,
  rejectionReason,
  statusInfo,
  validateTicketForm,
} from './ticketValidation.js'

const fakeFile = (name, type, size) => ({ name, type, size })

test('validateTicketForm requires a known category, a title and a description', () => {
  assert.deepEqual(validateTicketForm({ category: 'INCIDENT', title: ' Thang máy ', description: 'Kêu to' }), {})
  const errors = validateTicketForm({ category: 'NOPE', title: '   ', description: '' })
  assert.match(errors.category, /loại phản ánh/)
  assert.match(errors.title, /tiêu đề/)
  assert.match(errors.description, /mô tả/)
  assert.match(validateTicketForm({ category: 'OTHER', title: 'x'.repeat(161), description: 'a' }).title, /160/)
})

test('addFiles keeps at most three supported files of 5 MB and explains every rejection', () => {
  const png = fakeFile('cccd.png', 'image/png', 1200)
  const { files, errors } = addFiles([], [
    png,
    fakeFile('anh.svg', 'image/svg+xml', 100),
    fakeFile('to.pdf', 'application/pdf', MAX_FILE_BYTES + 1),
    fakeFile('rong.jpg', 'image/jpeg', 0),
    fakeFile('cccd.png', 'image/png', 1200),
  ])
  assert.deepEqual(files, [png])
  assert.equal(errors.length, 4)
  assert.match(errors[0], /JPG, PNG, WEBP hoặc PDF/)
  assert.match(errors[1], /5 MB/)
  assert.match(errors[2], /rỗng/)
  assert.match(errors[3], /đã được chọn/)

  const full = addFiles([fakeFile('a.jpg', 'image/jpeg', 1), fakeFile('b.jpg', 'image/jpeg', 1)], [
    fakeFile('c.webp', 'image/webp', 1), fakeFile('d.pdf', 'application/pdf', 1),
  ])
  assert.equal(full.files.length, 3)
  assert.match(full.errors[0], /tối đa 3 file/)
})

test('fileToBase64 encodes bytes without a data: prefix', async () => {
  const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
  assert.equal(await fileToBase64(blob), 'iVBORw==')
  const file = new File(['%PDF-1.7'], 'giay.pdf', { type: 'application/pdf' })
  assert.deepEqual(await filesToAttachments([file]), [{ fileName: 'giay.pdf', contentType: 'application/pdf', dataBase64: btoa('%PDF-1.7') }])
})

test('allowedTransitions mirrors the server state machine', () => {
  const moves = (status, isHandler) => allowedTransitions(status, { isHandler }).map((move) => move.to)
  assert.deepEqual(moves('OPEN', true), ['IN_PROGRESS', 'REJECTED'])
  assert.deepEqual(moves('IN_PROGRESS', true), ['RESOLVED', 'REJECTED'])
  assert.deepEqual(moves('RESOLVED', true), ['IN_PROGRESS', 'CLOSED'])
  assert.deepEqual(moves('CLOSED', true), [])
  assert.deepEqual(moves('REJECTED', true), [])
  assert.deepEqual(moves('OPEN', false), [])
  assert.deepEqual(moves('RESOLVED', false), ['CLOSED'])
  assert.ok(allowedTransitions('OPEN', { isHandler: true }).find((move) => move.to === 'REJECTED').requiresReason)
  assert.ok(isFinalStatus('REJECTED') && isFinalStatus('CLOSED') && !isFinalStatus('RESOLVED'))
})

test('labels, counts, filters and rejection reasons', () => {
  assert.equal(statusInfo('OPEN').label, 'Chờ duyệt')
  assert.equal(statusInfo('UNKNOWN').tone, 'neutral')
  assert.equal(dataCorrectionTitle(' Lê Văn Cường '), 'Sai sót thông tin: Lê Văn Cường')
  assert.equal(dataCorrectionTitle(''), 'Sai sót thông tin nhân khẩu')
  assert.equal(dataCorrectionTitle('x'.repeat(200)).length, 160)
  assert.equal(formatFileSize(512), '512 B')
  assert.equal(formatFileSize(1.5 * 1024 * 1024), '1,5 MB')

  const tickets = [
    { id: '1', status: 'OPEN', category: 'INCIDENT', title: 'Thang máy kêu' },
    { id: '2', status: 'OPEN', category: 'DATA_CORRECTION', title: 'Sai sót thông tin: An' },
    { id: '3', status: 'REJECTED', category: 'SERVICE', title: 'Wifi sảnh' },
  ]
  assert.deepEqual(countByStatus(tickets), { OPEN: 2, IN_PROGRESS: 0, RESOLVED: 0, REJECTED: 1, CLOSED: 0 })
  assert.deepEqual(filterTickets(tickets, { status: 'OPEN', query: 'THANG' }).map((t) => t.id), ['1'])
  assert.deepEqual(filterTickets(tickets, { category: 'DATA_CORRECTION' }).map((t) => t.id), ['2'])
  assert.equal(rejectionReason([
    { newStatus: 'OPEN', comment: 'Đã tiếp nhận' },
    { newStatus: 'REJECTED', comment: 'Không thuộc phạm vi BQL' },
  ]), 'Không thuộc phạm vi BQL')
  assert.equal(rejectionReason([]), '')
})
