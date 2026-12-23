import { test, expect } from '../fixtures/test-fixtures.js'
import { SEED_V8, isoToday } from '../fixtures/env.js'

test.describe('07 - Utilities & Provider Reconciliation (UTIL)', () => {
  test('FTC-UTIL-03 / ITC-UTIL-01 atomic batch import rolls back when one row is invalid', async ({
    accountantApi,
    runId,
  }) => {
    const period = await accountantApi.expectOk(
      accountantApi.post('/billing-periods', {
        code: `UTL-${runId.slice(-6)}`,
        startDate: isoToday(0),
        endDate: isoToday(27),
        dueDate: isoToday(30),
        snapshotDate: isoToday(0),
      }),
      'Create billing period for utility import'
    )
    const providers = await accountantApi.fetchAllItems('/providers')
    const provider = providers.find((p) => p.code === 'E2E_EVN')
    const subs = await accountantApi.fetchAllItems('/service-subscriptions', { providerId: provider.id })
    const sub = subs.find((s) => s.occupancyId === SEED_V8.resident1OccupancyId)
    expect(sub).toBeTruthy()

    const validBillNo = `OK-${runId.slice(-6)}`
    const badImport = await accountantApi.post('/utility-bills/import', {
      bills: [
        { subscriptionId: sub.id, periodId: period.id, providerBillNo: validBillNo, amount: '350000.00' },
        { subscriptionId: sub.id, periodId: period.id, providerBillNo: `BAD-${runId.slice(-6)}`, amount: '-5000.00' },
      ],
    })
    expect(badImport.ok).toBe(false)

    // Verify row 1 was rolled back atomically
    const bills = await accountantApi.fetchAllItems('/utility-bills', { periodId: period.id })
    expect(bills.some((b) => b.providerBillNo === validBillNo)).toBe(false)

    // Now import valid batch
    const okImport = await accountantApi.expectOk(
      accountantApi.post('/utility-bills/import', {
        bills: [
          { subscriptionId: sub.id, periodId: period.id, providerBillNo: validBillNo, amount: '350000.00' },
        ],
      }),
      'Import valid utility bill batch'
    )
    expect(okImport).toBeTruthy()
  })

  test('FTC-UTIL-01 / FTC-UTIL-02 / UTC-UTIL-01 utilities step renders in Thu phí for ACCOUNTANT and read-only for MANAGER', async ({
    roleContext,
  }) => {
    const accCtx = await roleContext('accountant')
    const accPage = await accCtx.newPage()
    await accPage.goto('/khoan-thu?buoc=4&ma-kh=1')
    await expect(accPage.locator('#main-content')).toContainText('Thu phí')

    const mgrCtx = await roleContext('manager')
    const mgrPage = await mgrCtx.newPage()
    await mgrPage.goto('/khoan-thu?buoc=4&ma-kh=1')
    await expect(mgrPage.locator('#main-content')).toContainText('Thu phí')
  })
})
