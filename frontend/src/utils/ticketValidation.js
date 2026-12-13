// Pure helpers for resident tickets (US04, US17-US19). Limits mirror docs/api/openapi.json and TicketService.
import { formatDateTimeVietnam } from './maintenanceUtils.js'

export const TITLE_MAX = 160
export const DESCRIPTION_MAX = 4000
export const COMMENT_MAX = 2000
export const MAX_FILES = 3
export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const ACCEPTED_FILE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
export const FILE_INPUT_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf'

export const TICKET_CATEGORIES = Object.freeze([
  { value: 'INCIDENT', label: 'Sự cố kỹ thuật', shortLabel: 'Sự cố' },
  { value: 'SERVICE', label: 'Dịch vụ', shortLabel: 'Dịch vụ' },
  { value: 'DATA_CORRECTION', label: 'Sai sót thông tin', shortLabel: 'Sai sót thông tin' },
  { value: 'OTHER', label: 'Khác', shortLabel: 'Khác' },
])

// OPEN reads as "Chờ duyệt": the board decides whether to accept or reject it.
export const TICKET_STATUSES = Object.freeze({
  OPEN: { label: 'Chờ duyệt', tone: 'warning' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'info' },
  RESOLVED: { label: 'Đã giải quyết', tone: 'success' },
  CLOSED: { label: 'Đã đóng', tone: 'neutral' },
  REJECTED: { label: 'Từ chối', tone: 'error' },
})
export const TICKET_STATUS_ORDER = Object.freeze(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CLOSED'])
const FINAL_STATUSES = new Set(['CLOSED', 'REJECTED'])

export function categoryLabel(value, { short = false } = {}) {
  const item = TICKET_CATEGORIES.find((category) => category.value === value)
  if (!item) return value || '—'
  return short ? item.shortLabel : item.label
}

export function statusInfo(status) {
  return TICKET_STATUSES[status] ?? { label: status || '—', tone: 'neutral' }
}

export function isFinalStatus(status) {
  return FINAL_STATUSES.has(status)
}

/**
 * Status moves the current user may take, mirroring TicketService on the server:
 * handlers (ticket.handle) accept, reject, resolve, reopen or close; residents only confirm a RESOLVED ticket.
 * A move with requiresReason needs a comment the resident will read.
 */
export function allowedTransitions(status, { isHandler = false } = {}) {
  if (isHandler) {
    switch (status) {
      case 'OPEN':
        return [
          { to: 'IN_PROGRESS', label: 'Duyệt & nhận xử lý', variant: 'primary', defaultComment: 'Ban quản trị đã tiếp nhận và đang xử lý.' },
          { to: 'REJECTED', label: 'Từ chối', variant: 'danger', requiresReason: true },
        ]
      case 'IN_PROGRESS':
        return [
          { to: 'RESOLVED', label: 'Đã giải quyết', variant: 'success', defaultComment: 'Ban quản trị đã xử lý xong phản ánh.' },
          { to: 'REJECTED', label: 'Từ chối', variant: 'danger', requiresReason: true },
        ]
      case 'RESOLVED':
        return [
          { to: 'IN_PROGRESS', label: 'Mở lại', variant: 'outline', requiresReason: true },
          { to: 'CLOSED', label: 'Đóng phản ánh', variant: 'outline', defaultComment: 'Ban quản trị đóng phản ánh.' },
        ]
      default:
        return []
    }
  }
  if (status === 'RESOLVED') {
    return [{ to: 'CLOSED', label: 'Xác nhận đã xong', variant: 'success', defaultComment: 'Cư dân xác nhận phản ánh đã được giải quyết.' }]
  }
  return []
}

export function dataCorrectionTitle(fullName) {
  const name = String(fullName || '').trim()
  return (name ? `Sai sót thông tin: ${name}` : 'Sai sót thông tin nhân khẩu').slice(0, TITLE_MAX)
}

export function validateTicketForm({ category, title, description }) {
  const errors = {}
  if (!TICKET_CATEGORIES.some((item) => item.value === category)) errors.category = 'Vui lòng chọn loại phản ánh.'
  const trimmedTitle = String(title || '').trim()
  if (!trimmedTitle) errors.title = 'Vui lòng nhập tiêu đề.'
  else if (trimmedTitle.length > TITLE_MAX) errors.title = `Tiêu đề tối đa ${TITLE_MAX} ký tự.`
  const trimmedDescription = String(description || '').trim()
  if (!trimmedDescription) errors.description = 'Vui lòng mô tả nội dung phản ánh.'
  else if (trimmedDescription.length > DESCRIPTION_MAX) errors.description = `Nội dung tối đa ${DESCRIPTION_MAX} ký tự.`
  return errors
}

/**
 * Adds newly picked files to the current selection. Rejected files come back with a reason;
 * the server still checks each file's signature, this only gives the resident an early answer.
 */
export function addFiles(current, incoming) {
  const accepted = [...current]
  const errors = []
  for (const file of incoming) {
    if (!ACCEPTED_FILE_TYPES.includes(file.type)) {
      errors.push(`"${file.name}" không được hỗ trợ. Chỉ nhận JPG, PNG, WEBP hoặc PDF.`)
    } else if (file.size <= 0) {
      errors.push(`"${file.name}" là file rỗng.`)
    } else if (file.size > MAX_FILE_BYTES) {
      errors.push(`"${file.name}" vượt quá 5 MB (${formatFileSize(file.size)}).`)
    } else if (accepted.some((item) => item.name === file.name && item.size === file.size)) {
      errors.push(`"${file.name}" đã được chọn.`)
    } else if (accepted.length >= MAX_FILES) {
      errors.push(`Chỉ đính kèm tối đa ${MAX_FILES} file. "${file.name}" chưa được thêm.`)
    } else {
      accepted.push(file)
    }
  }
  return { files: accepted, errors }
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 0 })} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`
}

/** Standard base64 without the "data:" prefix, as TicketAttachmentUpload.dataBase64 expects. */
export async function fileToBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export async function filesToAttachments(files) {
  return Promise.all(files.map(async (file) => ({
    fileName: file.name,
    contentType: file.type,
    dataBase64: await fileToBase64(file),
  })))
}

export function countByStatus(tickets) {
  const counts = Object.fromEntries(TICKET_STATUS_ORDER.map((status) => [status, 0]))
  for (const ticket of tickets) if (ticket.status in counts) counts[ticket.status] += 1
  return counts
}

export function filterTickets(tickets, { status = '', category = '', query = '' } = {}) {
  const term = query.trim().toLocaleLowerCase('vi')
  return tickets.filter((ticket) => (!status || ticket.status === status)
    && (!category || ticket.category === category)
    && (!term || String(ticket.title || '').toLocaleLowerCase('vi').includes(term)))
}

/** The reason a resident sees for a rejected ticket: the comment of the update that rejected it. */
export function rejectionReason(updates) {
  return [...updates].reverse().find((update) => update.newStatus === 'REJECTED')?.comment ?? ''
}

export function isPreviewableImage(contentType) {
  return contentType === 'image/jpeg' || contentType === 'image/png' || contentType === 'image/webp'
}

// The board list loads at most this many tickets; counts still come from the server totals.
export const MANAGEMENT_LIMIT = 1000

/** Board messages after a status move, keyed by from→to. */
export function transitionNotice(from, to) {
  if (to === 'IN_PROGRESS') return from === 'RESOLVED' ? 'Đã mở lại phản ánh.' : 'Đã duyệt và nhận xử lý phản ánh.'
  return {
    RESOLVED: 'Đã đánh dấu phản ánh đã giải quyết. Cư dân sẽ được mời xác nhận.',
    CLOSED: 'Đã đóng phản ánh.',
    REJECTED: 'Đã từ chối phản ánh. Cư dân sẽ thấy lý do từ chối.',
  }[to] ?? 'Đã cập nhật phản ánh.'
}

/** Accounts that can take a ticket: active staff (no resident link) holding the board role. */
export function ticketHandlers(users, rolesByUser) {
  return users
    .filter((user) => user.status === 'ACTIVE' && !user.residentId)
    .filter((user) => (rolesByUser[user.id] ?? []).some((role) => role.code === 'MANAGER'))
    .sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), 'vi'))
}

/** One "Phản ánh" sheet for downloadXlsx, in the order the board sees the list. */
export function ticketExportSheet(tickets, { placeOf = () => '', nameOf = () => '' } = {}) {
  return {
    name: 'Phản ánh',
    headers: ['Ngày gửi', 'Căn hộ', 'Tiêu đề', 'Loại', 'Trạng thái', 'Người gửi', 'Người xử lý', 'Số file minh chứng', 'Nội dung'],
    rows: tickets.map((ticket) => [
      formatDateTimeVietnam(ticket.createdAt),
      placeOf(ticket.householdId) || '',
      ticket.title,
      categoryLabel(ticket.category),
      statusInfo(ticket.status).label,
      nameOf(ticket.createdBy) || '',
      ticket.assignedTo ? nameOf(ticket.assignedTo) || '' : 'Chưa phân công',
      ticket.attachments?.length ?? 0,
      ticket.description,
    ]),
  }
}
