import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const E2E_ROOT = path.resolve(__dirname, '..')
export const AUTH_DIR = path.join(E2E_ROOT, '.auth')

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return
  const content = fs.readFileSync(filePath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    if (key && !(key in process.env)) {
      process.env[key] = value
    }
  }
}

loadEnvFile(path.join(E2E_ROOT, '.env.e2e'))

const baseURL = (process.env.E2E_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')
const apiURL = (process.env.E2E_API_URL || `${baseURL}/api`).replace(/\/+$/, '')

// Matches V8__generate_data.sql deterministic rows documented in docs/testing/06-test-data.md
export const SEED_V8 = Object.freeze({
  buildingB1Id: '10000000-0000-0000-0000-000000000001',
  buildingB2Id: '10000000-0000-0000-0000-000000000002',
  vacantApartmentCode: 'B1-0101',
  vacantApartmentId: '20000000-0000-0000-0000-000000000001',
  resident1ApartmentCode: 'B1-0102',
  resident1ApartmentId: '20000000-0000-0000-0000-000000000002',
  resident1HouseholdCode: 'HK-B1-0102',
  resident1HouseholdId: '30000000-0000-0000-0000-000000000001',
  resident1OccupancyId: '40000000-0000-0000-0000-000000000001',
  resident1Id: '50000000-0000-0000-0000-000000000001',
  resident1IdentityNo: '001083014582',
  resident1FullName: 'Trần Minh Đức',
  resident1Phone: '0912348765',
  resident2HouseholdCode: 'HK-B1-0104',
  resident2HouseholdId: '30000000-0000-0000-0000-000000000002',
  resident2Id: '50000000-0000-0000-0000-000000000005',
  resident2IdentityNo: '040079259359',
  resident2Phone: '0969991362',
  // Used by /dang-ky test (no pre-seeded user)
  registerCandidateId: '50000000-0000-0000-0000-000000000007',
  registerCandidateIdentityNo: '092075384524',
  registerCandidatePhone: '0917987252',
})

export const E2E_ENV = Object.freeze({
  baseURL,
  apiURL,
  adminUsername: process.env.E2E_ADMIN_USERNAME || 'admin',
  adminPassword: process.env.E2E_ADMIN_PASSWORD || '',
  staffPassword: process.env.E2E_STAFF_PASSWORD || '',
  residentPassword: process.env.E2E_RESIDENT_PASSWORD || '',
  gatewayWebhookSecret: process.env.E2E_GATEWAY_WEBHOOK_SECRET || '',
  sepayWebhookApiKey: process.env.E2E_SEPAY_WEBHOOK_API_KEY || '',
})

export const E2E_ACCOUNTS = Object.freeze({
  admin: {
    role: 'ADMIN',
    username: E2E_ENV.adminUsername,
    password: E2E_ENV.adminPassword,
    displayName: 'Administrator',
  },
  manager: {
    role: 'MANAGER',
    username: 'e2e_manager',
    password: E2E_ENV.staffPassword,
    displayName: 'E2E Ban quản trị',
  },
  accountant: {
    role: 'ACCOUNTANT',
    username: 'e2e_accountant',
    password: E2E_ENV.staffPassword,
    displayName: 'E2E Kế toán',
  },
  authority: {
    role: 'AUTHORITY',
    username: 'e2e_authority',
    password: E2E_ENV.staffPassword,
    displayName: 'E2E Cơ quan chức năng',
  },
  resident1: {
    role: 'RESIDENT',
    username: SEED_V8.resident1IdentityNo,
    password: E2E_ENV.residentPassword,
    displayName: SEED_V8.resident1FullName,
    residentId: SEED_V8.resident1Id,
    householdId: SEED_V8.resident1HouseholdId,
  },
  resident2: {
    role: 'RESIDENT',
    username: SEED_V8.resident2IdentityNo,
    password: E2E_ENV.residentPassword,
    displayName: 'Lê Minh Khôi',
    residentId: SEED_V8.resident2Id,
    householdId: SEED_V8.resident2HouseholdId,
  },
  locked: {
    role: 'AUTHORITY',
    username: 'e2e_locked',
    password: E2E_ENV.staffPassword,
    displayName: 'E2E Tài khoản bị khóa',
    locked: true,
  },
})

export function assertCredentialsConfigured() {
  const missing = []
  if (!E2E_ENV.adminPassword) missing.push('E2E_ADMIN_PASSWORD')
  if (!E2E_ENV.staffPassword) missing.push('E2E_STAFF_PASSWORD')
  if (!E2E_ENV.residentPassword) missing.push('E2E_RESIDENT_PASSWORD')
  if (missing.length > 0) {
    throw new Error(
      `Thiếu biến môi trường E2E: ${missing.join(', ')}. Sao chép e2e/.env.example thành e2e/.env.e2e và điền mật khẩu test (>= 12 ký tự).`
    )
  }
}

export function authStatePath(accountKey) {
  return path.join(AUTH_DIR, `${accountKey}.json`)
}

export function makeRunId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase()
}

export function isoToday(offsetDays = 0) {
  const now = new Date()
  now.setDate(now.getDate() + offsetDays)
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
