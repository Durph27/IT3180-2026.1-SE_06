import { test, expect } from '../fixtures/test-fixtures.js'
import { isoToday } from '../fixtures/env.js'

test.describe('05 - Billing 4-Step Workflow (BILL)', () => {
  test('FTC-BILL-01..06 / FTC-BILL-10 @smoke create DRAFT period -> generate -> issue -> resident sees -> close', async ({
    accountantApi,
    resident1Api,
    roleContext,
    runId,
  }) => {
    const code = `E2E-${runId.slice(-6)}`
    const startDate = isoToday(0)
    const endDate = isoToday(27)
    const dueDate = isoToday(30)

    const period = await accountantApi.expectOk(
      accountantApi.post('/billing-periods', {
        code,
        startDate,
        endDate,
        dueDate,
        snapshotDate: startDate,
      }),
      'Create DRAFT billing period'
    )
    expect(period.status).toBe('DRAFT')

    // Resident must NOT see DRAFT period
    const resPeriodsDraft = await resident1Api.fetchAllItems('/billing-periods')
    expect(resPeriodsDraft.some((p) => p.code === code)).toBe(false)

    // Generate draft invoices
    const generated = await accountantApi.expectOk(
      accountantApi.post(`/billing-periods/${period.id}/generate-invoices`),
      'Generate draft invoices'
    )
    expect(generated).toBeTruthy()

    // Staff UI shows 4-step workflow for the period
    const accCtx = await roleContext('accountant')
    const accPage = await accCtx.newPage()
    await accPage.goto(`/khoan-thu?ky=${code}`)
    await expect(accPage.locator('#main-content')).toContainText('Thu phí')

    // Issue period -> resident sees it
    const issued = await accountantApi.expectOk(
      accountantApi.post(`/billing-periods/${period.id}/issue`),
      'Issue billing period'
    )
    expect(issued.status).toBe('ISSUED')

    const resCtx = await roleContext('resident1')
    const resPage = await resCtx.newPage()
    await resPage.goto(`/khoan-thu?ky=${code}`)
    await expect(resPage.locator('#main-content')).toContainText('Khoản thu')

    // Close period
    const closed = await accountantApi.expectOk(
      accountantApi.post(`/billing-periods/${period.id}/close`),
      'Close billing period'
    )
    expect(closed.status).toBe('CLOSED')
  })

  test('FTC-BILL-11 MANAGER sees read-only billing workflow', async ({ roleContext }) => {
    const ctx = await roleContext('manager')
    const page = await ctx.newPage()
    await page.goto('/khoan-thu')
    await expect(page.locator('#main-content')).toContainText('Thu phí')
    await expect(page.getByRole('button', { name: /phát hành kỳ thu/i })).toHaveCount(0)
  })
})
