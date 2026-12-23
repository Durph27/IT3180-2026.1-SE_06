import { test, expect } from '../fixtures/test-fixtures.js'
import { E2E_ACCOUNTS, SEED_V8 } from '../fixtures/env.js'
import { AuthPage } from '../pages/auth.page.js'
import { ShellPage } from '../pages/shell.page.js'

test.describe('01 - Authentication & Registration (AUTH)', () => {
  test('FTC-AUTH-01 @smoke staff logs in by username and keeps session on reload', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoLogin()
    await auth.login(E2E_ACCOUNTS.manager.username, E2E_ACCOUNTS.manager.password)
    await expect(page).toHaveURL(/\/tong-quan/)
    await expect(page.locator('#main-content')).toBeVisible()
    await page.reload()
    await expect(page).toHaveURL(/\/tong-quan/)
  })

  test('FTC-AUTH-02 @smoke resident logs in by CCCD', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoLogin()
    await auth.login(SEED_V8.resident1IdentityNo, E2E_ACCOUNTS.resident1.password)
    await expect(page).toHaveURL(/\/tong-quan/)
    await expect(page.locator('button[aria-label^="Menu tài khoản "]')).toContainText(
      SEED_V8.resident1FullName
    )
  })

  test('FTC-AUTH-03 / UTC-AUTH-01 invalid password shows alert and password toggle works', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoLogin()

    const toggle = page.getByRole('button', { name: 'Hiện mật khẩu' })
    await auth.passwordInput.fill('WrongPass123!')
    await toggle.click()
    await expect(auth.passwordInput).toHaveAttribute('type', 'text')
    await expect(page.getByRole('button', { name: 'Ẩn mật khẩu' })).toHaveAttribute('aria-pressed', 'true')

    await auth.login(E2E_ACCOUNTS.manager.username, 'WrongPass123!')
    await expect(auth.errorAlert).toBeVisible()
    await expect(page).toHaveURL(/\/dang-nhap/)
  })

  test('FTC-AUTH-04 locked account cannot log in', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoLogin()
    await auth.login(E2E_ACCOUNTS.locked.username, E2E_ACCOUNTS.locked.password)
    await expect(auth.errorAlert).toBeVisible()
    await expect(page).toHaveURL(/\/dang-nhap/)
  })

  test('FTC-AUTH-05 empty login fields are blocked client-side', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoLogin()
    await auth.submitButton.click()
    await expect(page).toHaveURL(/\/dang-nhap/)
  })

  test('FTC-AUTH-08 / FTC-AUTH-10 / UTC-AUTH-03 registration validates CCCD/phone and rejects mismatch', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoRegister()
    await expect(page.locator('#register-password-hint')).toContainText('Ít nhất 12 ký tự')
    await page.locator('#register-identityNo').fill(SEED_V8.registerCandidateIdentityNo)
    await page.locator('#register-phone').fill('0900000000')
    await page.locator('#register-password').fill('ValidPass12345!')
    await page.locator('#register-confirmPassword').fill('ValidPass12345!')
    await page.getByRole('button', { name: /đăng ký|tạo tài khoản/i }).click()
    await expect(page.getByRole('alert')).toBeVisible()
  })

  test('FTC-AUTH-09 duplicate CCCD registration is rejected', async ({ page }) => {
    const auth = new AuthPage(page)
    await auth.gotoRegister()
    await page.locator('#register-identityNo').fill(SEED_V8.resident1IdentityNo)
    await page.locator('#register-phone').fill(SEED_V8.resident1Phone)
    await page.locator('#register-password').fill('ValidPass12345!')
    await page.locator('#register-confirmPassword').fill('ValidPass12345!')
    await page.getByRole('button', { name: /đăng ký|tạo tài khoản/i }).click()
    await expect(page.getByRole('alert')).toBeVisible()
  })

  test('FTC-AUTH-11 signed-out deep link returns to requested page after login', async ({ page }) => {
    await page.goto('/phan-anh')
    await expect(page).toHaveURL(/\/dang-nhap/)
    const auth = new AuthPage(page)
    await auth.login(E2E_ACCOUNTS.resident1.username, E2E_ACCOUNTS.resident1.password)
    await expect(page).toHaveURL(/\/phan-anh/)
  })

  test('FTC-AUTH-12 deliberate logout sends next login to /tong-quan', async ({ page }) => {
    const auth = new AuthPage(page)
    const shell = new ShellPage(page)
    await auth.gotoLogin()
    await auth.login(E2E_ACCOUNTS.manager.username, E2E_ACCOUNTS.manager.password)
    await expect(page).toHaveURL(/\/tong-quan/)
    await page.goto('/nhan-khau')
    await expect(page).toHaveURL(/\/nhan-khau/)
    await shell.logout()

    await auth.login(E2E_ACCOUNTS.accountant.username, E2E_ACCOUNTS.accountant.password)
    await expect(page).toHaveURL(/\/tong-quan/)
  })
})
