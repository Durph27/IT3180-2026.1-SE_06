import { expect } from '@playwright/test'

export class AuthPage {
  constructor(page) {
    this.page = page
    this.usernameInput = page.locator('#login-username')
    this.passwordInput = page.locator('#login-password')
    this.submitButton = page.getByRole('button', { name: /đăng nhập/i })
    this.errorAlert = page.getByRole('alert')
  }

  async gotoLogin() {
    await this.page.goto('/dang-nhap')
    await expect(this.usernameInput).toBeVisible()
  }

  async login(username, password) {
    await this.usernameInput.fill(username)
    await this.passwordInput.fill(password)
    await this.submitButton.click()
  }

  async gotoRegister() {
    await this.page.goto('/dang-ky')
    await expect(this.page.locator('#register-identityNo')).toBeVisible()
  }
}
