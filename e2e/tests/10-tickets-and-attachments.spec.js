import { test, expect } from '../fixtures/test-fixtures.js'
import { ensureSampleFiles } from '../fixtures/seed-data.js'
import { SEED_V8 } from '../fixtures/env.js'
import { ShellPage } from '../pages/shell.page.js'

test.describe('10 - Tickets & Attachments (TKT)', () => {
  test('FTC-TKT-01 / FTC-TKT-05 / FTC-TKT-08 @smoke resident submits ticket -> MANAGER handles -> resident closes', async ({
    resident1Api,
    managerApi,
    roleContext,
    runId,
  }) => {
    ensureSampleFiles()
    const title = `[E2E] Hỏng đèn hành lang ${runId.slice(-4)}`
    const ticket = await resident1Api.expectOk(
      resident1Api.post('/tickets', {
        householdId: SEED_V8.resident1HouseholdId,
        category: 'INCIDENT',
        title,
        description: 'Đèn hành lang tầng 1 không sáng từ tối qua.',
      }),
      'Create resident ticket'
    )
    expect(ticket.status).toBe('OPEN')

    // MANAGER sees it in UI
    const mgrCtx = await roleContext('manager')
    const mgrPage = await mgrCtx.newPage()
    await mgrPage.goto('/phan-anh')
    await expect(mgrPage.locator('#main-content')).toContainText(title)

    // Assign & move OPEN -> IN_PROGRESS -> RESOLVED
    const mgrMe = await managerApi.expectOk(managerApi.get('/auth/me'), 'GET manager /auth/me')
    await managerApi.expectOk(
      managerApi.put(`/tickets/${ticket.id}/assignee`, { assigneeId: mgrMe.id }),
      'Assign ticket to manager'
    )
    await managerApi.expectOk(
      managerApi.post(`/tickets/${ticket.id}/updates`, {
        newStatus: 'IN_PROGRESS',
        comment: '[E2E] Đã tiếp nhận và cử kỹ thuật kiểm tra.',
      }),
      'Move ticket to IN_PROGRESS'
    )
    await managerApi.expectOk(
      managerApi.post(`/tickets/${ticket.id}/updates`, {
        newStatus: 'RESOLVED',
        comment: '[E2E] Đã thay bóng đèn mới.',
      }),
      'Resolve ticket'
    )

    // Resident confirms closed
    const closed = await resident1Api.expectOk(
      resident1Api.post(`/tickets/${ticket.id}/updates`, {
        newStatus: 'CLOSED',
        comment: '[E2E] Đã sáng, cảm ơn Ban quản trị.',
      }),
      'Close resolved ticket'
    )
    expect(closed.newStatus || closed.status).toBe('CLOSED')
  })

  test('FTC-TKT-04 / UTC-TKT-02 resident opens Báo sai sót modal from sidebar', async ({ roleContext }) => {
    const ctx = await roleContext('resident1')
    const page = await ctx.newPage()
    const shell = new ShellPage(page)
    await page.goto('/tong-quan')

    const isMobile = (page.viewportSize()?.width || 1440) < 1024
    if (isMobile) {
      await shell.menuOpenButton.click()
    }
    await shell.reportIssueButton.click()
    // Modal renders outside <aside> so it stays visible even after mobile drawer closes.
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('FTC-TKT-06 MANAGER rejects ticket with mandatory reason', async ({
    resident1Api,
    managerApi,
    runId,
  }) => {
    const ticket = await resident1Api.expectOk(
      resident1Api.post('/tickets', {
        householdId: SEED_V8.resident1HouseholdId,
        category: 'OTHER',
        title: `[E2E] Reject test ${runId.slice(-4)}`,
        description: 'Ticket để kiểm thử từ chối.',
      }),
      'Create ticket for rejection'
    )
    const missingReason = await managerApi.post(`/tickets/${ticket.id}/updates`, {
      newStatus: 'REJECTED',
      comment: '   ',
    })
    expect(missingReason.ok).toBe(false)

    const rejected = await managerApi.expectOk(
      managerApi.post(`/tickets/${ticket.id}/updates`, {
        newStatus: 'REJECTED',
        comment: '[E2E] Nội dung không thuộc phạm vi Ban quản trị.',
      }),
      'Reject ticket with reason'
    )
    expect(rejected.newStatus || rejected.status).toBe('REJECTED')
  })
})
