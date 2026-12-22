import { test as base, expect } from '@playwright/test'
import { ApiClient } from './api-client.js'
import { E2E_ACCOUNTS, authStatePath, makeRunId } from './env.js'

async function makeAuthedApi(accountKey) {
  const acc = E2E_ACCOUNTS[accountKey]
  const anon = new ApiClient()
  const { token } = await anon.login(acc.username, acc.password)
  return new ApiClient(token)
}

export const test = base.extend({
  runId: async ({}, use) => {
    await use(makeRunId())
  },
  roleContext: async ({ browser }, use) => {
    const opened = []
    const createFor = async (accountKey, extraOptions = {}) => {
      const ctx = await browser.newContext({
        storageState: authStatePath(accountKey),
        locale: 'vi-VN',
        timezoneId: 'Asia/Ho_Chi_Minh',
        ...extraOptions,
      })
      opened.push(ctx)
      return ctx
    }
    await use(createFor)
    await Promise.all(opened.map((ctx) => ctx.close()))
  },
  adminApi: async ({}, use) => use(await makeAuthedApi('admin')),
  managerApi: async ({}, use) => use(await makeAuthedApi('manager')),
  accountantApi: async ({}, use) => use(await makeAuthedApi('accountant')),
  authorityApi: async ({}, use) => use(await makeAuthedApi('authority')),
  resident1Api: async ({}, use) => use(await makeAuthedApi('resident1')),
  resident2Api: async ({}, use) => use(await makeAuthedApi('resident2')),
})

export { expect }
