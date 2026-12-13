import { api } from './client'

const inbox = '/me/notice-recipients'

export async function listNotices(history, params, signal) {
  const { data } = await api.get(history ? '/notices' : inbox, { params, signal })
  return data
}

export async function sendNotice(payload, key) {
  const { data } = await api.post('/notices', payload, { headers: { 'Idempotency-Key': key } })
  return data
}

export async function updateNotice(id, payload, key) {
  const { data } = await api.put(`/notices/${encodeURIComponent(id)}`, payload, { headers: { 'Idempotency-Key': key } })
  return data
}

export function markNoticeRead(id, version) {
  return api.post(`/notice-recipients/${encodeURIComponent(id)}/read`, null, { params: { version } })
}

export function markAllNoticesRead(revision) {
  return api.post(`${inbox}/read-all`, null, { params: { revision } })
}

export async function noticeSummary(counts, signal) {
  const { status, data } = await api.get(`${inbox}/summary`, { params: counts, signal, timeout: 35000 })
  return status === 204 ? null : data
}
