import { test, expect } from '../fixtures/test-fixtures.js'
import { SEED_V8, isoToday } from '../fixtures/env.js'

test.describe('03 - Apartments, Households & Residents (RES)', () => {
  test('FTC-RES-01 @smoke MANAGER views and searches seeded V8 apartment B1-0101', async ({ roleContext }) => {
    const ctx = await roleContext('manager')
    const page = await ctx.newPage()
    await page.goto('/can-ho')
    await expect(page.locator('#main-content')).toContainText('Căn hộ')
    const search = page.locator('input[type="search"], input[placeholder*="Tìm"]').first()
    await search.fill(SEED_V8.vacantApartmentCode)
    await expect(page.locator('table')).toContainText(SEED_V8.vacantApartmentCode)
    await expect(page.locator('table')).toContainText('105')
  })

  test('FTC-RES-02 / FTC-RES-03 / FTC-RES-05 / FTC-RES-07 API lifecycle for apartment, household and resident', async ({
    managerApi,
    runId,
  }) => {
    const aptCode = `E2E-${runId.slice(-8)}`
    // Boundary: invalid code > 20 chars rejected
    const badApt = await managerApi.post('/apartments', {
      buildingId: SEED_V8.buildingB1Id,
      code: 'A'.repeat(25),
      floorNo: 21,
      areaM2: '80.00',
    })
    expect(badApt.ok).toBe(false)

    const apt = await managerApi.expectOk(
      managerApi.post('/apartments', {
        buildingId: SEED_V8.buildingB1Id,
        code: aptCode,
        floorNo: 21,
        areaM2: '88.25',
      }),
      'Create E2E apartment'
    )
    expect(apt.status).toBe('VACANT')

    const updatedApt = await managerApi.expectOk(
      managerApi.patch(`/apartments/${apt.id}`, { areaM2: '90.50' }),
      'Update E2E apartment area'
    )
    expect(updatedApt.areaM2).toBe('90.50')

    const hh = await managerApi.expectOk(
      managerApi.post('/households', { code: `HK-${aptCode}` }),
      'Create E2E household'
    )
    const occ = await managerApi.expectOk(
      managerApi.post('/occupancies', {
        householdId: hh.id,
        apartmentId: apt.id,
        validFrom: isoToday(),
      }),
      'Create occupancy'
    )
    expect(occ.id).toBeTruthy()

    const aptAfter = await managerApi.expectOk(
      managerApi.get(`/apartments/${apt.id}`),
      'Refetch apartment status'
    )
    expect(aptAfter.status).toBe('OCCUPIED')

    const resident = await managerApi.expectOk(
      managerApi.post('/residents', {
        fullName: `Nguyễn E2E ${runId.slice(-4)}`,
        birthDate: '1995-05-10',
        gender: 'MALE',
      }),
      'Create E2E resident'
    )
    const member = await managerApi.expectOk(
      managerApi.post(`/households/${hh.id}/members`, {
        residentId: resident.id,
        relationship: 'CHỦ HỘ',
        isHead: true,
        validFrom: isoToday(),
      }),
      'Add member to household'
    )
    expect(member.id).toBeTruthy()

    // Cleanup lifecycle: end member -> end occupancy -> close household
    await managerApi.expectOk(
      managerApi.post(`/households/${hh.id}/members/${member.id}/end`, { validTo: isoToday() }),
      'End member'
    )
    await managerApi.expectOk(
      managerApi.post(`/occupancies/${occ.id}/end`, { validTo: isoToday() }),
      'End occupancy'
    )
    const closed = await managerApi.expectOk(
      managerApi.post(`/households/${hh.id}/close`, { closedAt: new Date().toISOString() }),
      'Close household'
    )
    expect(closed.closedAt).toBeTruthy()
  })

  test('FTC-RES-04 AUTHORITY sees read-only apartment list', async ({ roleContext }) => {
    const ctx = await roleContext('authority')
    const page = await ctx.newPage()
    await page.goto('/can-ho')
    await expect(page.locator('#main-content')).toContainText('Căn hộ')
    await expect(page.getByRole('button', { name: /thêm căn hộ/i })).toHaveCount(0)
  })

  test('FTC-RES-10 MANAGER opens /nhan-khau?ho=<id> deep link', async ({ roleContext }) => {
    const ctx = await roleContext('manager')
    const page = await ctx.newPage()
    await page.goto(`/nhan-khau?ho=${SEED_V8.resident1HouseholdId}`)
    await expect(page.locator('#main-content')).toContainText(SEED_V8.resident1HouseholdCode)
  })

  test('FTC-RES-11 RESIDENT sees apartment card, members and vehicles on /ho-gia-dinh', async ({ roleContext }) => {
    const ctx = await roleContext('resident1')
    const page = await ctx.newPage()
    await page.goto('/ho-gia-dinh')
    await expect(page.locator('#main-content')).toContainText(SEED_V8.resident1ApartmentCode)
    await expect(page.locator('#main-content')).toContainText(SEED_V8.resident1FullName)
  })
})
