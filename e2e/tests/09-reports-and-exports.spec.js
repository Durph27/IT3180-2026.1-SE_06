import { test, expect } from '../fixtures/test-fixtures.js'

test.describe('09 - Financial Reports & Exports (RPT)', () => {
  test('FTC-RPT-01 / FTC-RPT-03 ACCOUNTANT views reports and can export CSV', async ({
    accountantApi,
    roleContext,
  }) => {
    const ctx = await roleContext('accountant')
    const page = await ctx.newPage()
    await page.goto('/bao-cao')
    await expect(page.locator('#main-content')).toContainText('Báo cáo tài chính')

    for (const ep of [
      '/reports/revenue/export',
      '/reports/debts/export',
      '/reports/contributions/export',
      '/reports/collections/export',
    ]) {
      const res = await accountantApi.get(ep)
      expect(res.ok, `${ep} should succeed for ACCOUNTANT`).toBe(true)
    }
  })

  test('FTC-RPT-02 / FTC-RPT-04 MANAGER views reports but export API returns 403', async ({
    managerApi,
    roleContext,
  }) => {
    const ctx = await roleContext('manager')
    const page = await ctx.newPage()
    await page.goto('/bao-cao')
    await expect(page.locator('#main-content')).toContainText('Báo cáo tài chính')

    const exportRes = await managerApi.get('/reports/revenue/export')
    expect(exportRes.status).toBe(403)
  })
})
