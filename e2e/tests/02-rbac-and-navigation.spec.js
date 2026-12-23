import { test, expect } from '../fixtures/test-fixtures.js'
import { SEED_V8 } from '../fixtures/env.js'
import { ShellPage } from '../pages/shell.page.js'

test.describe('02 - RBAC & Navigation (RBAC)', () => {
  test('FTC-RBAC-01 @smoke ADMIN sees system menus without notice controls', async ({ roleContext }) => {
    const ctx = await roleContext('admin')
    const page = await ctx.newPage()
    const shell = new ShellPage(page)
    await page.goto('/tong-quan')
    const links = await shell.navLinks()
    expect(links.some((l) => l.includes('Thông báo đã gửi'))).toBe(false)
    await expect(page.getByRole('button', { name: 'Gửi thông báo' })).toHaveCount(0)
    expect(links.some((l) => l.includes('Quản lý tài khoản'))).toBe(true)
    expect(links.some((l) => l.includes('Nhật ký kiểm toán'))).toBe(true)
    expect(links.some((l) => l.includes('Thu phí') || l.includes('Khoản thu'))).toBe(false)
    expect(links.some((l) => l.includes('Thu hộ'))).toBe(false)
    expect(links.some((l) => l.includes('Phản ánh'))).toBe(false)
    await expect(shell.reportIssueButton).toHaveCount(0)
  })

  test('FTC-RBAC-02 / FTC-RBAC-03 / UTC-NAV-03 sidebar differs for MANAGER vs ACCOUNTANT', async ({ roleContext }) => {
    const mgrCtx = await roleContext('manager')
    const mgrPage = await mgrCtx.newPage()
    const mgrShell = new ShellPage(mgrPage)
    await mgrPage.goto('/khoan-thu')
    await expect(mgrPage).toHaveTitle(/Thu phí · BlueMoon/)
    const mgrLinks = await mgrShell.navLinks()
    expect(mgrLinks.some((l) => l.includes('Thông báo đã gửi'))).toBe(true)
    await expect(mgrPage.getByRole('button', { name: 'Gửi thông báo' })).toBeVisible()
    expect(mgrLinks.some((l) => l.includes('Nhân khẩu'))).toBe(true)
    expect(mgrLinks.some((l) => l.includes('Phản ánh'))).toBe(true)
    expect(mgrLinks.some((l) => l.includes('Nhật ký kiểm toán'))).toBe(false)

    const accCtx = await roleContext('accountant')
    const accPage = await accCtx.newPage()
    const accShell = new ShellPage(accPage)
    await accPage.goto('/khoan-thu')
    await expect(accPage).toHaveTitle(/Thu phí · BlueMoon/)
    const accLinks = await accShell.navLinks()
    expect(accLinks.some((l) => l.includes('Thu phí'))).toBe(true)
    expect(accLinks.some((l) => l.includes('Quỹ tự nguyện'))).toBe(true)
    expect(accLinks.some((l) => l.includes('Báo cáo tài chính'))).toBe(true)
    expect(accLinks.some((l) => l.includes('Nhân khẩu'))).toBe(false)
    expect(accLinks.some((l) => l.includes('Phản ánh'))).toBe(false)
  })

  test('FTC-RBAC-04 AUTHORITY has read-only residence navigation', async ({ roleContext }) => {
    const ctx = await roleContext('authority')
    const page = await ctx.newPage()
    const shell = new ShellPage(page)
    await page.goto('/tong-quan')
    const links = await shell.navLinks()
    expect(links.some((l) => l.includes('Căn hộ'))).toBe(true)
    expect(links.some((l) => l.includes('Nhân khẩu'))).toBe(true)
    expect(links.some((l) => l.includes('Thu phí'))).toBe(false)
    expect(links.some((l) => l.includes('Sổ thu tiền'))).toBe(false)
  })

  test('FTC-RBAC-05 / UTC-NAV-07 RESIDENT sees personal portal & Báo sai sót button', async ({ roleContext }) => {
    const ctx = await roleContext('resident1')
    const page = await ctx.newPage()
    const shell = new ShellPage(page)
    await page.goto('/khoan-thu')
    await expect(page).toHaveTitle(/Khoản thu · BlueMoon/)
    await expect(shell.reportIssueButton).toBeVisible()
    const links = await shell.navLinks()
    expect(links.some((l) => l.includes('Khoản thu'))).toBe(true)
    expect(links.some((l) => l.includes('Hộ gia đình'))).toBe(true)
    expect(links.some((l) => l.includes('Phản ánh'))).toBe(true)
    expect(links.some((l) => l.includes('Thu hộ'))).toBe(false)
  })

  test('FTC-RBAC-06 / FTC-RBAC-07 / FTC-RBAC-08 direct forbidden URLs show ForbiddenView', async ({ roleContext }) => {
    const resCtx = await roleContext('resident1')
    const resPage = await resCtx.newPage()
    const resShell = new ShellPage(resPage)
    for (const url of ['/quan-ly-tai-khoan', '/nhat-ky-kiem-toan', '/quy-tu-nguyen', '/bao-cao', '/can-ho']) {
      await resPage.goto(url)
      await resShell.expectForbidden()
    }

    const authCtx = await roleContext('authority')
    const authPage = await authCtx.newPage()
    const authShell = new ShellPage(authPage)
    for (const url of ['/khoan-thu', '/thanh-toan', '/quy-tu-nguyen', '/quan-ly-tai-khoan', '/phan-anh']) {
      await authPage.goto(url)
      await authShell.expectForbidden()
    }

    const accCtx = await roleContext('accountant')
    const accPage = await accCtx.newPage()
    const accShell = new ShellPage(accPage)
    for (const url of ['/nhan-khau', '/quan-ly-tai-khoan', '/nhat-ky-kiem-toan', '/phan-anh']) {
      await accPage.goto(url)
      await accShell.expectForbidden()
    }
  })

  test('FTC-RBAC-09 / ITC-RBAC-02 resident cannot read another household resources (404)', async ({
    resident1Api,
    resident2Api,
    runId,
  }) => {
    const ticket2 = await resident2Api.expectOk(
      resident2Api.post('/tickets', {
        householdId: SEED_V8.resident2HouseholdId,
        category: 'OTHER',
        title: `[E2E] Private ticket ${runId}`,
        description: 'Only resident2 household should access this ticket.',
      }),
      'Create ticket for resident2'
    )

    const householdRes = await resident1Api.get(`/households/${SEED_V8.resident2HouseholdId}`)
    expect(householdRes.status).toBe(404)

    const ticketRes = await resident1Api.get(`/tickets/${ticket2.id}`)
    expect(ticketRes.status).toBe(404)
  })
})
