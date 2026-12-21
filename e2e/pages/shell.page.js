import { expect } from '@playwright/test'

export class ShellPage {
  constructor(page) {
    this.page = page
    this.sidebar = page.locator('#app-sidebar')
    this.main = page.locator('#main-content')
    this.menuOpenButton = page.getByRole('button', { name: 'Mở menu điều hướng' })
    this.menuCloseBackdrop = page.getByRole('button', { name: 'Đóng menu điều hướng' })
    this.reportIssueButton = page.getByRole('button', { name: 'Báo sai sót' })
    this.forbiddenHeading = page.locator('#forbidden-title')
    this.notFoundHeading = page.locator('#not-found-title')
  }

  async openAccountMenu() {
    const trigger = this.page.locator('button[aria-label^="Menu tài khoản "]')
    await trigger.click()
    await expect(this.page.locator('#account-menu')).toBeVisible()
  }

  async logout() {
    await this.openAccountMenu()
    await this.page.locator('#account-menu').getByRole('button', { name: /đăng xuất/i }).click()
    await expect(this.page).toHaveURL(/\/dang-nhap/)
  }

  async expectForbidden() {
    await expect(this.forbiddenHeading).toBeVisible()
    await expect(this.forbiddenHeading).toContainText('Bạn không có quyền truy cập')
  }

  async expectNoHorizontalOverflow() {
    const overflow = await this.page.evaluate(() => {
      return document.documentElement.scrollWidth - window.innerWidth
    })
    expect(overflow, `Horizontal overflow detected: ${overflow}px`).toBeLessThanOrEqual(1)
  }

  async navLinks() {
    const texts = await this.sidebar.locator('nav a').allInnerTexts()
    return texts.map((t) => t.replace(/\s+/g, ' ').trim())
  }
}
