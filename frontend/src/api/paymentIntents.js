import { api } from './client'
import { generateIdempotencyKey } from '../utils/billingUtils'

export async function getVietQrConfigApi(signal) {
  const { data } = await api.get('/vietqr/config', { signal })
  return data
}

export async function getPaymentIntentsApi(params = {}, signal) {
  const { data } = await api.get('/payment-intents', { params, signal })
  return data
}

export async function createPaymentIntentApi(payload, { idempotencyKey } = {}, signal) {
  const key = idempotencyKey || generateIdempotencyKey()
  const { data } = await api.post('/payment-intents', payload, {
    headers: { 'Idempotency-Key': key },
    signal,
  })
  return data
}

export async function getPaymentIntentApi(id, signal) {
  const { data } = await api.get(`/payment-intents/${id}`, { signal })
  return data
}

export async function cancelPaymentIntentApi(id, version, signal) {
  const { data } = await api.post(`/payment-intents/${id}/cancel`, { version }, { signal })
  return data
}

export async function simulateSePayPaymentApi(id, signal) {
  const { data } = await api.post(`/payment-intents/${id}/simulate-sepay`, null, { signal })
  return data
}
