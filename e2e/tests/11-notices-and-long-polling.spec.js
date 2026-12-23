import { test, expect } from '../fixtures/test-fixtures.js'
import { ApiClient } from '../fixtures/api-client.js'

test.describe('11 - Notices & Long Polling (NTC)', () => {
  test('FTC-NTC-01..04 / ITC-NTC-01 @smoke MANAGER broadcasts notice -> RESIDENT receives & marks read', async ({
    managerApi,
    resident1Api,
    roleContext,
    runId,
  }) => {
    const title = `[E2E] Thông báo cắt nước ${runId.slice(-4)}`
    const idemKey = ApiClient.newIdempotencyKey('notice-e2e')
    const notice = await managerApi.expectOk(
      managerApi.post(
        '/notices',
        {
          title,
          body: 'Tạm ngừng cấp nước tòa B1 từ 08:00 đến 10:00 để bảo trì.',
          noticeType: 'WATER',
        },
        { headers: { 'Idempotency-Key': idemKey } }
      ),
      'Broadcast notice'
    )

    // Replay same Idempotency-Key must not create duplicate notice
    const replay = await managerApi.post(
      '/notices',
      {
        title,
        body: 'Tạm ngừng cấp nước tòa B1 từ 08:00 đến 10:00 để bảo trì.',
        noticeType: 'WATER',
      },
      { headers: { 'Idempotency-Key': idemKey } }
    )
    expect(replay.ok).toBe(true)
    expect(replay.data.id).toBe(notice.id)

    // MANAGER sees sent history
    const managerCtx = await roleContext('manager')
    const managerPage = await managerCtx.newPage()
    await managerPage.goto('/thong-bao/da-gui')
    await expect(managerPage.locator('#main-content')).toContainText(title)

    // RESIDENT inbox receives notice
    const resCtx = await roleContext('resident1')
    const resPage = await resCtx.newPage()
    await resPage.goto('/thong-bao')
    await expect(resPage.locator('#main-content')).toContainText(title)

    // Mark all read via API and verify unread count becomes 0
    const summary = await resident1Api.expectOk(
      resident1Api.get('/me/notice-recipients/summary'),
      'GET notice summary'
    )
    if (summary?.revision !== undefined) {
      await resident1Api.expectOk(
        resident1Api.post('/me/notice-recipients/read-all', undefined, {
          query: { revision: summary.revision },
        }),
        'Mark all notices read'
      )
      const after = await resident1Api.expectOk(
        resident1Api.get('/me/notice-recipients/summary'),
        'GET notice summary after read-all'
      )
      expect(after.unread).toBe(0)
    }
  })

  test('ITC-SYS-04 unimplemented notice endpoints return 404', async ({ adminApi }) => {
    const res = await adminApi.post('/notices/fee-reminders', {})
    expect(res.status).toBe(404)
  })
})
