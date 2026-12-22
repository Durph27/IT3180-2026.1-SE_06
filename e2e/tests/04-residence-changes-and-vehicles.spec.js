import { test, expect } from '../fixtures/test-fixtures.js'
import { SEED_V8, isoToday } from '../fixtures/env.js'

test.describe('04 - Residence Changes & Vehicles (CHG, VEH)', () => {
  test('FTC-CHG-01 / FTC-CHG-02 resident submits temporary absence and MANAGER approves', async ({
    resident1Api,
    managerApi,
    roleContext,
  }) => {
    const created = await resident1Api.expectOk(
      resident1Api.post('/residence-changes', {
        householdId: SEED_V8.resident1HouseholdId,
        residentId: SEED_V8.resident1Id,
        type: 'TEMPORARY_ABSENCE',
        fromDate: isoToday(1),
        toDate: isoToday(10),
        reason: '[E2E] Công tác ngắn ngày',
      }),
      'Create temporary absence'
    )
    expect(created.status).toBe('PENDING')

    const approved = await managerApi.expectOk(
      managerApi.post(`/residence-changes/${created.id}/approve`),
      'Approve temporary absence'
    )
    expect(approved.status).toBe('APPROVED')

    const ctx = await roleContext('manager')
    const page = await ctx.newPage()
    await page.goto('/tam-tru-tam-vang')
    await expect(page.locator('#main-content')).toContainText('Tạm trú, tạm vắng')
  })

  test('FTC-CHG-03 / FTC-CHG-04 reject with reason and resident cancel flow', async ({
    resident1Api,
    managerApi,
  }) => {
    const toReject = await resident1Api.expectOk(
      resident1Api.post('/residence-changes', {
        householdId: SEED_V8.resident1HouseholdId,
        residentId: SEED_V8.resident1Id,
        type: 'TEMPORARY_ABSENCE',
        fromDate: isoToday(15),
        toDate: isoToday(20),
        reason: '[E2E] Test reject',
      }),
      'Create request to reject'
    )
    const rejected = await managerApi.expectOk(
      managerApi.post(`/residence-changes/${toReject.id}/reject`, {
        reason: '[E2E] Thiếu giấy tờ xác nhận tạm vắng.',
      }),
      'Reject request'
    )
    expect(rejected.status).toBe('REJECTED')

    const toCancel = await resident1Api.expectOk(
      resident1Api.post('/residence-changes', {
        householdId: SEED_V8.resident1HouseholdId,
        residentId: SEED_V8.resident1Id,
        type: 'TEMPORARY_ABSENCE',
        fromDate: isoToday(25),
        toDate: isoToday(30),
        reason: '[E2E] Test cancel',
      }),
      'Create request to cancel'
    )
    const cancelled = await resident1Api.expectOk(
      resident1Api.post(`/residence-changes/${toCancel.id}/cancel`),
      'Cancel request'
    )
    expect(cancelled.status).toBe('CANCELLED')
  })

  test('FTC-VEH-01 / FTC-VEH-02 / FTC-VEH-03 plate normalization, search & duplicate prevention', async ({
    managerApi,
    roleContext,
  }) => {
    // Duplicate active plate must fail (seeded 30A-123.45 in seed-data.js)
    const dup = await managerApi.post('/vehicles', {
      householdId: SEED_V8.resident1HouseholdId,
      plateNo: '30a12345',
      vehicleType: 'MOTORBIKE',
      registeredFrom: '2026-01-01',
    })
    expect(dup.ok).toBe(false)

    // Normalized search matches 30A-123.45
    const found = await managerApi.fetchAllItems('/vehicles', { plateNo: '30a12345' })
    expect(found.length).toBeGreaterThanOrEqual(1)

    const ctx = await roleContext('manager')
    const page = await ctx.newPage()
    await page.goto('/phuong-tien')
    await expect(page.locator('#main-content')).toContainText('30A-123.45')
  })
})
