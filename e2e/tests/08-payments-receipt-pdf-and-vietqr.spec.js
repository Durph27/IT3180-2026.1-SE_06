import { test, expect } from '../fixtures/test-fixtures.js'
import { ApiClient } from '../fixtures/api-client.js'
import { E2E_ENV, SEED_V8, isoToday } from '../fixtures/env.js'

test.describe('08 - Payments, Receipt PDF & VietQR (PAY, QR)', () => {
  test('FTC-PAY-01..06 @smoke manual payment -> idempotency -> receipt PDF -> void', async ({
    accountantApi,
    roleContext,
    runId,
  }) => {
    const code = `PAY-${runId.slice(-6)}`
    const period = await accountantApi.expectOk(
      accountantApi.post('/billing-periods', {
        code,
        startDate: isoToday(0),
        endDate: isoToday(27),
        dueDate: isoToday(30),
        snapshotDate: isoToday(0),
      }),
      'Create period for payment test'
    )
    await accountantApi.expectOk(
      accountantApi.post(`/billing-periods/${period.id}/generate-invoices`),
      'Generate invoices'
    )
    await accountantApi.expectOk(
      accountantApi.post(`/billing-periods/${period.id}/issue`),
      'Issue period'
    )

    const invoices = await accountantApi.fetchAllItems('/invoices', {
      periodId: period.id,
      householdId: SEED_V8.resident1HouseholdId,
    })
    expect(invoices.length).toBeGreaterThanOrEqual(1)
    const invoice = invoices[0]
    const total = Number(invoice.totalAmount || invoice.outstandingAmount || 0)
    expect(total).toBeGreaterThan(0)

    const payAmount = total.toFixed(2)
    const idemKey = ApiClient.newIdempotencyKey('pay-e2e')
    const payBody = {
      householdId: SEED_V8.resident1HouseholdId,
      channel: 'CASH',
      amount: payAmount,
      paidAt: new Date().toISOString(),
      allocations: [{ invoiceId: invoice.id, amount: payAmount }],
    }

    const payment = await accountantApi.expectOk(
      accountantApi.post('/payments', payBody, { headers: { 'Idempotency-Key': idemKey } }),
      'Record payment'
    )
    // Idempotency replay returns same payment
    const replay = await accountantApi.post('/payments', payBody, {
      headers: { 'Idempotency-Key': idemKey },
    })
    expect(replay.ok).toBe(true)
    expect(replay.data.id).toBe(payment.id)

    // Conflicting body with same Idempotency-Key must return 409
    const conflict = await accountantApi.post(
      '/payments',
      { ...payBody, channel: 'BANK_TRANSFER' },
      { headers: { 'Idempotency-Key': idemKey } }
    )
    expect(conflict.status).toBe(409)

    // Receipt snapshot & PDF
    const receipt = await accountantApi.expectOk(
      accountantApi.get(`/payments/${payment.id}/receipt`),
      'Get receipt'
    )
    const pdfRes = await fetch(`${E2E_ENV.apiURL}/receipts/${receipt.id}/pdf`, {
      headers: { Authorization: `Bearer ${accountantApi.token}` },
    })
    expect([200, 503]).toContain(pdfRes.status)
    if (pdfRes.status === 200) {
      expect(pdfRes.headers.get('content-type') || '').toContain('application/pdf')
    }

    // Payments screen renders
    const ctx = await roleContext('accountant')
    const page = await ctx.newPage()
    await page.goto('/thanh-toan')
    await expect(page.locator('#main-content')).toContainText('Sổ thu tiền')

    // Void payment with reason
    const voided = await accountantApi.expectOk(
      accountantApi.post(`/payments/${payment.id}/void`, { reason: '[E2E] Hủy thử nghiệm' }),
      'Void payment'
    )
    expect(voided.status).toBe('VOIDED')
  })

  test('FTC-QR-01 / FTC-QR-02 resident VietQR screen loads on /khoan-thu', async ({ roleContext }) => {
    const ctx = await roleContext('resident1')
    const page = await ctx.newPage()
    await page.goto('/khoan-thu')
    await expect(page.locator('#main-content')).toContainText('Khoản thu')
  })
})
