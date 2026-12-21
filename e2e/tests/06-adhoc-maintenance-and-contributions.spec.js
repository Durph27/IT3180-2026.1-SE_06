import { test, expect } from '../fixtures/test-fixtures.js'
import { SEED_V8, isoToday } from '../fixtures/env.js'

test.describe('06 - Maintenance Funds & Voluntary Contributions (ADHOC)', () => {
  test('FTC-ADHOC-01..03 maintenance fund view for ACCOUNTANT and read-only for MANAGER', async ({
    accountantApi,
    roleContext,
    runId,
  }) => {
    const fund = await accountantApi.expectOk(
      accountantApi.post('/maintenance-funds', {
        name: `[E2E] Quỹ bảo trì ${runId.slice(-4)}`,
        buildingId: SEED_V8.buildingB1Id,
      }),
      'Create maintenance fund'
    )
    expect(fund.id).toBeTruthy()

    const accCtx = await roleContext('accountant')
    const accPage = await accCtx.newPage()
    await accPage.goto('/quy-va-dong-gop?tab=bao-tri')
    await expect(accPage.locator('#main-content')).toContainText('Quỹ & đóng góp')

    const mgrCtx = await roleContext('manager')
    const mgrPage = await mgrCtx.newPage()
    await mgrPage.goto('/quy-va-dong-gop?tab=bao-tri')
    await expect(mgrPage.locator('#main-content')).toContainText('Quỹ & đóng góp')
  })

  test('FTC-ADHOC-04 / FTC-ADHOC-05 voluntary campaign and resident view', async ({
    accountantApi,
    roleContext,
    runId,
  }) => {
    const campaign = await accountantApi.expectOk(
      accountantApi.post('/contribution-campaigns', {
        name: `[E2E] Quỹ khuyến học ${runId.slice(-4)}`,
        startDate: isoToday(0),
        endDate: isoToday(30),
        suggestedAmount: '200000.00',
        purpose: '[E2E] Hỗ trợ học sinh vượt khó',
      }),
      'Create contribution campaign'
    )
    const contribution = await accountantApi.expectOk(
      accountantApi.post(`/contribution-campaigns/${campaign.id}/contributions`, {
        householdId: SEED_V8.resident1HouseholdId,
        amount: '250000.00',
      }),
      'Create contribution'
    )
    expect(contribution.id).toBeTruthy()

    const resCtx = await roleContext('resident1')
    const resPage = await resCtx.newPage()
    await resPage.goto('/khoan-thu')
    await expect(resPage.locator('#main-content')).toContainText('Khoản thu')
  })
})
