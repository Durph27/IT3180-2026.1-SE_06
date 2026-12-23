import fs from 'node:fs'
import { test as setup, expect } from '@playwright/test'
import { AUTH_DIR, E2E_ACCOUNTS, authStatePath } from '../fixtures/env.js'
import { runSeed } from '../fixtures/seed-data.js'

const STORAGE_ROLES = ['admin', 'manager', 'accountant', 'authority', 'resident1', 'resident2']

setup('seed E2E data and save authenticated browser states', async ({ browser }) => {
  await runSeed()
  fs.mkdirSync(AUTH_DIR, { recursive: true })

  for (const key of STORAGE_ROLES) {
    const account = E2E_ACCOUNTS[key]
    const context = await browser.newContext({ locale: 'vi-VN' })
    const page = await context.newPage()
    await page.goto('/dang-nhap')
    await page.locator('#login-username').fill(account.username)
    await page.locator('#login-password').fill(account.password)
    await page.getByRole('button', { name: /đăng nhập/i }).click()
    await expect(page).toHaveURL(/\/tong-quan/)
    await context.storageState({ path: authStatePath(key) })
    await context.close()
  }
})
