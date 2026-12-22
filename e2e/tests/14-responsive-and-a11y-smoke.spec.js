import { test, expect } from '../fixtures/test-fixtures.js'
import { ShellPage } from '../pages/shell.page.js'

const ROLE_ROUTES = {
  admin: ['/tong-quan', '/thong-bao/da-gui', '/quan-ly-tai-khoan', '/nhat-ky-kiem-toan'],
  manager: ['/tong-quan', '/can-ho', '/nhan-khau', '/tam-tru-tam-vang', '/phuong-tien', '/khoan-thu', '/phan-anh'],
  accountant: ['/tong-quan', '/can-ho', '/khoan-thu', '/khoan-thu?buoc=3&so-quy=1', '/khoan-thu?buoc=4&ma-kh=1', '/quy-tu-nguyen', '/thanh-toan', '/bao-cao'],
  authority: ['/tong-quan', '/can-ho', '/nhan-khau', '/tam-tru-tam-vang'],
  resident1: ['/tong-quan', '/ho-gia-dinh', '/tam-tru-tam-vang', '/khoan-thu', '/thanh-toan', '/phan-anh', '/thong-bao'],
}

test.describe('14 - Responsive Layout, Drawer & A11y Smoke (UI)', () => {
  test('UTC-SYS-01 / UTC-SYS-02 @smoke no horizontal overflow or uncaught errors across role routes', async ({
    roleContext,
  }) => {
    for (const [roleKey, routes] of Object.entries(ROLE_ROUTES)) {
      const ctx = await roleContext(roleKey)
      const page = await ctx.newPage()
      const shell = new ShellPage(page)
      const pageErrors = []
      page.on('pageerror', (err) => pageErrors.push(`${roleKey}: ${err.message}`))

      for (const route of routes) {
        await page.goto(route)
        await expect(shell.main).toBeVisible()
        await shell.expectNoHorizontalOverflow()
      }
      expect(pageErrors, `Uncaught pageerrors for ${roleKey}`).toEqual([])
      await ctx.close()
    }
  })

  test('UTC-NAV-06 / UTC-NAV-08 mobile drawer opens/closes with Escape & skip link exists', async ({
    roleContext,
  }) => {
    const ctx = await roleContext('resident1')
    const page = await ctx.newPage()
    const shell = new ShellPage(page)
    await page.goto('/tong-quan')

    const skipLink = page.getByRole('link', { name: 'Đến nội dung chính' })
    await expect(skipLink).toHaveAttribute('href', '#main-content')

    const width = page.viewportSize()?.width || 1440
    if (width < 1024) {
      await shell.menuOpenButton.click()
      await expect(shell.menuCloseBackdrop).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(shell.menuCloseBackdrop).toHaveCount(0)
    }
  })
})
