import { test, expect } from '../fixtures/test-fixtures.js'
import { ShellPage } from '../pages/shell.page.js'

test.describe('13 - Legacy Redirects & Error Pages (SYS)', () => {
  test('FTC-SYS-01 @smoke legacy fee URLs redirect cleanly preserving query params', async ({
    roleContext,
  }) => {
    const ctx = await roleContext('accountant')
    const page = await ctx.newPage()

    for (const oldPath of ['/bieu-phi', '/phi-dinh-ky', '/phi-co-dinh']) {
      await page.goto(oldPath)
      await expect(page).toHaveURL(/\/khoan-thu/)
    }

    await page.goto('/thu-ho')
    await expect(page).toHaveURL(/\/khoan-thu\?.*buoc=4/)
    expect(page.url()).toContain('ma-kh=1')

    await page.goto('/quy-bao-tri?quy=demo')
    await expect(page).toHaveURL(/\/khoan-thu\?.*buoc=3/)
    expect(page.url()).toContain('so-quy=1')
    expect(page.url()).toContain('quy=demo')

    await page.goto('/quy-va-dong-gop')
    await expect(page).toHaveURL(/\/quy-tu-nguyen/)

    await page.goto('/phi-dot-xuat?tab=tu-nguyen')
    await expect(page).toHaveURL(/\/quy-tu-nguyen/)

    await page.goto('/phi-phat-sinh?tab=bao-tri')
    await expect(page).toHaveURL(/\/khoan-thu\?.*buoc=3/)
    expect(page.url()).toContain('so-quy=1')
  })

  test('FTC-SYS-02 unknown URL shows NotFoundView', async ({ roleContext }) => {
    const ctx = await roleContext('resident1')
    const page = await ctx.newPage()
    const shell = new ShellPage(page)
    await page.goto('/trang-khong-ton-tai')
    await expect(shell.notFoundHeading).toBeVisible()
    await expect(shell.notFoundHeading).toContainText('Không tìm thấy trang')
  })

  test('ITC-SYS-02 /api/health returns UP for app and database', async ({ adminApi }) => {
    const health = await adminApi.expectOk(adminApi.get('/health'), 'GET /api/health')
    expect(health.status).toBe('UP')
    expect(health.database).toBe('UP')
  })
})
