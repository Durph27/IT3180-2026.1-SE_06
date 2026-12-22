import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ApiClient, waitForHealth } from './api-client.js'
import {
  E2E_ACCOUNTS,
  E2E_ROOT,
  SEED_V8,
  assertCredentialsConfigured,
} from './env.js'

const FILES_DIR = path.join(E2E_ROOT, 'fixtures', 'files')

export function ensureSampleFiles() {
  fs.mkdirSync(FILES_DIR, { recursive: true })
  // Minimal valid 1x1 PNG
  const pngPath = path.join(FILES_DIR, 'valid-evidence.png')
  if (!fs.existsSync(pngPath)) {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    fs.writeFileSync(pngPath, Buffer.from(pngBase64, 'base64'))
  }
  // Minimal valid PDF document
  const pdfPath = path.join(FILES_DIR, 'valid-bill.pdf')
  if (!fs.existsSync(pdfPath)) {
    const minimalPdf = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'
    fs.writeFileSync(pdfPath, minimalPdf, 'utf8')
  }
  // Disallowed file type for negative test
  const txtPath = path.join(FILES_DIR, 'invalid.txt')
  if (!fs.existsSync(txtPath)) {
    fs.writeFileSync(txtPath, 'invalid attachment type for e2e test\n', 'utf8')
  }
  return { pngPath, pdfPath, txtPath }
}

async function ensureUser(adminApi, roleIdByCode, account) {
  const existing = await adminApi.fetchAllItems('/users', { username: account.username })
  let user = existing.find((u) => (u.username || '').toLowerCase() === account.username.toLowerCase())

  if (!user) {
    const payload = {
      username: account.username,
      displayName: account.displayName,
      password: account.password,
      ...(account.residentId ? { residentId: account.residentId } : {}),
    }
    user = await adminApi.expectOk(
      adminApi.post('/users', payload),
      `Create user ${account.username}`
    )
    console.log(`[seed] Created user ${account.username} (${account.role})`)
  } else {
    console.log(`[seed] User exists: ${account.username}`)
  }

  const targetRoleId = roleIdByCode.get(account.role)
  if (targetRoleId) {
    const currentRoles = await adminApi.expectOk(
      adminApi.get(`/users/${user.id}/roles`),
      `GET roles for ${account.username}`
    )
    const hasOnlyTarget = Array.isArray(currentRoles)
      && currentRoles.length === 1
      && (currentRoles[0].id === targetRoleId || currentRoles[0].code === account.role)
    if (!hasOnlyTarget) {
      await adminApi.expectOk(
        adminApi.put(`/users/${user.id}/roles`, { roleIds: [targetRoleId] }),
        `Assign role ${account.role} to ${account.username}`
      )
      console.log(`[seed] Assigned role ${account.role} -> ${account.username}`)
    }
  }

  const desiredStatus = account.locked ? 'LOCKED' : 'ACTIVE'
  if (user.status && user.status !== desiredStatus) {
    await adminApi.expectOk(
      adminApi.put(`/users/${user.id}/status`, { status: desiredStatus }),
      `Set status ${desiredStatus} for ${account.username}`
    )
    console.log(`[seed] Set status ${desiredStatus} -> ${account.username}`)
  }
  return user
}

async function ensureFeeCatalog(accountantApi) {
  const feeTypes = await accountantApi.fetchAllItems('/fee-types')
  const ensureFeeType = async (code, body, rates) => {
    let ft = feeTypes.find((f) => f.code === code)
    if (!ft) {
      ft = await accountantApi.expectOk(
        accountantApi.post('/fee-types', { code, ...body }),
        `Create fee type ${code}`
      )
      console.log(`[seed] Created fee type ${code}`)
    }
    const existingRates = await accountantApi.fetchAllItems(`/fee-types/${ft.id}/rates`)
    for (const rate of rates) {
      const matched = existingRates.some(
        (r) => (r.vehicleType || null) === (rate.vehicleType || null) && r.effectiveTo == null
      )
      if (!matched) {
        await accountantApi.expectOk(
          accountantApi.post(`/fee-types/${ft.id}/rates`, rate),
          `Create rate for ${code}`
        )
        console.log(`[seed] Created rate for ${code} (${rate.vehicleType || 'default'})`)
      }
    }
    return ft
  }

  await ensureFeeType(
    'E2E_MGMT',
    { name: '[E2E] Phí quản lý', basis: 'PER_M2', mandatory: true, active: true },
    [{ unitPrice: '10000.00', effectiveFrom: '2026-01-01' }]
  )
  await ensureFeeType(
    'E2E_PARK',
    { name: '[E2E] Phí gửi xe', basis: 'PER_VEHICLE', mandatory: true, active: true },
    [
      { vehicleType: 'MOTORBIKE', unitPrice: '100000.00', effectiveFrom: '2026-01-01' },
      { vehicleType: 'CAR', unitPrice: '1200000.00', effectiveFrom: '2026-01-01' },
    ]
  )
}

async function ensureUtilitySetup(accountantApi) {
  const providers = await accountantApi.fetchAllItems('/providers')
  let provider = providers.find((p) => p.code === 'E2E_EVN')
  if (!provider) {
    provider = await accountantApi.expectOk(
      accountantApi.post('/providers', {
        code: 'E2E_EVN',
        name: '[E2E] Điện lực BlueMoon',
        serviceType: 'ELECTRICITY',
        contact: '19001000',
      }),
      'Create provider E2E_EVN'
    )
    console.log('[seed] Created provider E2E_EVN')
  }

  const subs = await accountantApi.fetchAllItems('/service-subscriptions', {
    providerId: provider.id,
  })
  const existsSub = subs.some(
    (s) => s.occupancyId === SEED_V8.resident1OccupancyId && s.customerCode === 'EVN-B1-0102'
  )
  if (!existsSub) {
    await accountantApi.expectOk(
      accountantApi.post('/service-subscriptions', {
        occupancyId: SEED_V8.resident1OccupancyId,
        providerId: provider.id,
        customerCode: 'EVN-B1-0102',
        validFrom: '2026-01-01',
      }),
      'Create subscription EVN-B1-0102'
    )
    console.log('[seed] Created subscription EVN-B1-0102')
  }
}

async function ensureSeedVehicle(managerApi) {
  const vehicles = await managerApi.fetchAllItems('/vehicles', {
    householdId: SEED_V8.resident1HouseholdId,
  })
  const hasSeedBike = vehicles.some((v) => (v.plateNo || '').replace(/[^A-Z0-9]/gi, '').toUpperCase() === '30A12345')
  if (!hasSeedBike) {
    await managerApi.expectOk(
      managerApi.post('/vehicles', {
        householdId: SEED_V8.resident1HouseholdId,
        plateNo: '30A-123.45',
        vehicleType: 'MOTORBIKE',
        registeredFrom: '2026-01-01',
      }),
      'Create seed motorbike 30A-123.45'
    )
    console.log('[seed] Created seed motorbike 30A-123.45')
  }
}

export async function runSeed() {
  assertCredentialsConfigured()
  ensureSampleFiles()
  await waitForHealth()

  const anon = new ApiClient()
  const { token: adminToken } = await anon.login(
    E2E_ACCOUNTS.admin.username,
    E2E_ACCOUNTS.admin.password
  )
  const adminApi = new ApiClient(adminToken)

  const roles = await adminApi.fetchAllItems('/roles')
  const roleIdByCode = new Map(roles.map((r) => [r.code, r.id]))

  for (const key of ['manager', 'accountant', 'authority', 'resident1', 'resident2', 'locked']) {
    await ensureUser(adminApi, roleIdByCode, E2E_ACCOUNTS[key])
  }

  const { token: accountantToken } = await anon.login(
    E2E_ACCOUNTS.accountant.username,
    E2E_ACCOUNTS.accountant.password
  )
  const accountantApi = new ApiClient(accountantToken)
  await ensureFeeCatalog(accountantApi)
  await ensureUtilitySetup(accountantApi)

  const { token: managerToken } = await anon.login(
    E2E_ACCOUNTS.manager.username,
    E2E_ACCOUNTS.manager.password
  )
  const managerApi = new ApiClient(managerToken)
  await ensureSeedVehicle(managerApi)

  console.log('[seed] BlueMoon E2E seed completed.')
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
  runSeed().catch((err) => {
    console.error('[seed] Failed:', err)
    process.exit(1)
  })
}
