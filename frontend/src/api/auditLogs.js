import { api } from './client'

export async function getAuditLogs(params, signal) {
  const { data } = await api.get('/audit-logs', { params, signal })
  return data
}

export async function getAuditLog(id, signal) {
  const { data } = await api.get('/audit-logs/' + encodeURIComponent(id), { signal })
  return data
}
