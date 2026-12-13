import { api } from './client.js'
import { apiErrorMessage } from './errors.js'

// Evidence files travel as base64 inside the JSON body, so creating a ticket can take longer than the default 10 s.
const UPLOAD_TIMEOUT_MS = 120000

export async function listTicketsApi(params = {}, signal) {
  const { data } = await api.get('/tickets', { params, signal })
  return data
}

/** Newest tickets first, page by page; stops at `limit` so a busy building cannot load without end. */
export async function getAllTicketsApi(params = {}, signal, limit = Infinity) {
  const rows = []
  let page = 0
  let totalPages = 1
  do {
    const data = await listTicketsApi({ sort: 'createdAt,desc', ...params, page, size: 100 }, signal)
    rows.push(...(data.content ?? []))
    totalPages = data.totalPages ?? 1
    page += 1
  } while (page < totalPages && rows.length < limit)
  return rows.slice(0, limit)
}

/** Building-wide counts per status, plus data corrections still waiting, read from page totals only. */
export async function getTicketCountsApi(signal) {
  const total = (params) => listTicketsApi({ ...params, page: 0, size: 1 }, signal).then((data) => data.totalElements ?? 0)
  const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CLOSED']
  const [values, openCorrections] = await Promise.all([
    Promise.all(statuses.map((status) => total({ status }))),
    total({ status: 'OPEN', category: 'DATA_CORRECTION' }),
  ])
  return { ...Object.fromEntries(statuses.map((status, index) => [status, values[index]])), openCorrections }
}

export async function getTicketApi(id, signal) {
  const { data } = await api.get(`/tickets/${encodeURIComponent(id)}`, { signal })
  return data
}

export async function createTicketApi({ householdId, category, title, description, attachments = [] }) {
  const { data } = await api.post('/tickets', {
    householdId,
    category,
    title: title.trim(),
    description: description.trim(),
    attachments,
  }, { timeout: UPLOAD_TIMEOUT_MS })
  return data
}

export async function getTicketUpdatesApi(id, signal) {
  const { data } = await api.get(`/tickets/${encodeURIComponent(id)}/updates`, {
    params: { sort: 'createdAt,asc', page: 0, size: 100 },
    signal,
  })
  return data.content ?? []
}

export async function addTicketUpdateApi(id, { newStatus, comment }) {
  const { data } = await api.post(`/tickets/${encodeURIComponent(id)}/updates`, {
    newStatus,
    comment: String(comment || '').trim(),
  })
  return data
}

export async function assignTicketApi(id, assignedTo) {
  const { data } = await api.put(`/tickets/${encodeURIComponent(id)}/assignee`, { assignedTo })
  return data
}

/** The download needs the bearer token, so it goes through the shared client instead of a plain <img src>. */
export async function getTicketAttachmentBlobApi(ticketId, attachmentId, signal) {
  const { data } = await api.get(
    `/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
    { responseType: 'blob', signal, timeout: UPLOAD_TIMEOUT_MS },
  )
  return data
}

export function ticketErrorMessage(error, fallback = 'Không thể xử lý phản ánh. Vui lòng thử lại.') {
  const status = error?.response?.status
  if (error?.code === 'ECONNABORTED') return 'Tải lên quá lâu. Vui lòng kiểm tra kết nối hoặc giảm dung lượng file.'
  if (status === 404) return 'Không tìm thấy phản ánh hoặc phản ánh không thuộc hộ của bạn.'
  if (status === 409) return 'Phản ánh đã được cập nhật hoặc đã kết thúc. Vui lòng tải lại để xem trạng thái mới.'
  return apiErrorMessage(error, fallback)
}
