import { test, expect } from '../fixtures/test-fixtures.js'

test.describe('12 - Users & Audit Logs (AUD)', () => {
  test('FTC-AUD-01 / FTC-AUD-03 / FTC-AUD-04 ADMIN creates, locks, unlocks and resets password', async ({
    adminApi,
    runId,
  }) => {
    const username = `e2e_tmp_${runId.slice(-6).toLowerCase()}`
    const user = await adminApi.expectOk(
      adminApi.post('/users', {
        username,
        displayName: `Temp E2E ${runId.slice(-4)}`,
        password: 'TempPassword1234!',
      }),
      'Create temporary user'
    )
    expect(user.status).toBe('ACTIVE')

    await adminApi.expectOk(
      adminApi.put(`/users/${user.id}/status`, { status: 'LOCKED' }),
      'Lock temporary user'
    )
    await adminApi.expectOk(
      adminApi.post(`/users/${user.id}/reset-password`, { newPassword: 'NewTempPassword1234!' }),
      'Reset password'
    )
    await adminApi.expectOk(
      adminApi.put(`/users/${user.id}/status`, { status: 'ACTIVE' }),
      'Unlock temporary user'
    )
  })

  test('FTC-AUD-05 / FTC-AUD-06 @smoke ADMIN inspects audit logs with sensitive data redacted', async ({
    adminApi,
    roleContext,
  }) => {
    const logs = await adminApi.fetchAllItems('/audit-logs')
    expect(logs.length).toBeGreaterThan(0)

    const detail = await adminApi.expectOk(
      adminApi.get(`/audit-logs/${logs[0].id}`),
      'Get audit log detail'
    )
    const serialized = JSON.stringify(detail)
    expect(serialized).not.toContain('passwordHash')
    expect(serialized).not.toContain('TempPassword1234!')

    const ctx = await roleContext('admin')
    const page = await ctx.newPage()
    await page.goto('/nhat-ky-kiem-toan')
    await expect(page.locator('#main-content')).toContainText('Nhật ký kiểm toán')
  })
})
