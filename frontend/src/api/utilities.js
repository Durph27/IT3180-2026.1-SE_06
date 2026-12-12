import { api } from './client'

async function fetchAll(path, params, signal) {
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

// ---- Providers and the customer codes that tie their bills to an apartment ----

export function getAllProvidersApi(signal) {
  return fetchAll('/providers', { sort: 'name,asc' }, signal)
}

export async function createProviderApi({ code, name, serviceType, contact = null }) {
  const { data } = await api.post('/providers', { code, name, serviceType, contact })
  return data
}

export function getAllOccupanciesApi(signal) {
  return fetchAll('/occupancies', {}, signal)
}

export function getAllSubscriptionsApi(params = {}, signal) {
  return fetchAll('/service-subscriptions', { sort: 'customerCode,asc', ...params }, signal)
}

export async function createSubscriptionApi({ occupancyId, providerId, customerCode, validFrom, validTo = null }) {
  const { data } = await api.post('/service-subscriptions', { occupancyId, providerId, customerCode, validFrom, validTo })
  return data
}

/** Only the end date can change; null reopens the code. */
export async function updateSubscriptionApi(id, { validTo }) {
  const { data } = await api.patch(`/service-subscriptions/${id}`, { validTo })
  return data
}

// ---- Imported bills ----

export function getAllUtilityBillsApi(params = {}, signal) {
  return fetchAll('/utility-bills', { sort: 'importedAt,desc', ...params }, signal)
}

/**
 * All or nothing: either every bill is stored (or recognised as already imported) or none is,
 * and a 422/409 lists each failing row as details[{ field: "bills[i].…", message }].
 * Reuse the same idempotency key when retrying the same upload.
 */
export async function importUtilityBillsApi(bills, { idempotencyKey }) {
  const { data } = await api.post('/utility-bills/import', { bills }, { headers: { 'Idempotency-Key': idempotencyKey } })
  return data
}

// ---- Reconciliation with the provider ----

export function getAllReconciliationsApi(params = {}, signal) {
  return fetchAll('/reconciliations', { sort: 'createdAt,desc', ...params }, signal)
}

export async function createReconciliationApi({ providerId, periodId }) {
  const { data } = await api.post('/reconciliations', { providerId, periodId })
  return data
}

export async function updateReconciliationItemApi(reconciliationId, itemId, { remittedAmount, note = null }) {
  const { data } = await api.patch(`/reconciliations/${reconciliationId}/items/${itemId}`, { remittedAmount, note })
  return data
}

export async function confirmReconciliationApi(reconciliationId, { idempotencyKey }) {
  const { data } = await api.post(`/reconciliations/${reconciliationId}/confirm`, null, { headers: { 'Idempotency-Key': idempotencyKey } })
  return data
}
