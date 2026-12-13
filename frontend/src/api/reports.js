import { api } from './client'

async function fetchAllReportRows(path, params, signal) {
  const rows = []
  let page = 0
  let totalPages = 1
  do {
    const { data } = await api.get(path, { params: { ...params, page, size: 100 }, signal })
    rows.push(...(data.content ?? []))
    totalPages = data.totalPages ?? 1
    page += 1
  } while (page < totalPages)
  return rows
}

export async function getRevenueReportApi({ from, to }, signal) {
  const { data } = await api.get('/reports/revenue', { params: { from, to }, signal })
  return data
}

export async function getDebtReportApi(params = {}, signal) {
  const { data } = await api.get('/reports/debts', { params, signal })
  return data
}

export function getAllDebtReportRowsApi(params = {}, signal) {
  return fetchAllReportRows('/reports/debts', params, signal)
}

export async function getContributionReportApi(params = {}, signal) {
  const { data } = await api.get('/reports/contributions', { params, signal })
  return data
}

export function getAllContributionReportRowsApi(params = {}, signal) {
  return fetchAllReportRows('/reports/contributions', params, signal)
}

export async function exportReportCsvApi(type, params = {}, signal) {
  const response = await api.get(`/reports/${type}/export`, {
    params,
    responseType: 'blob',
    signal,
  })
  const disposition = response.headers?.['content-disposition'] || ''
  const match = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(disposition)
  const rawName = match?.[1] || match?.[2]
  const filename = rawName ? decodeURIComponent(rawName) : `bao-cao-${type}.csv`
  return { blob: response.data, filename }
}
