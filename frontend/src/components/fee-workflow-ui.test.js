import test, { after, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'

const window = new Window({ url: 'http://localhost:5173' })
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLDialogElement', 'Event', 'MouseEvent', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : window[key] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { createElement: h, act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { MemoryRouter } = await import('react-router')
const { AxiosError } = await import('axios')

const server = await createServer({
  configFile: false,
  plugins: [react()],
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
})
after(() => server.close())

const { AuthContext } = await server.ssrLoadModule('/src/context/AuthContext.js')
const { default: BillingPage } = await server.ssrLoadModule('/src/pages/BillingPage.jsx')
const { api } = await server.ssrLoadModule('/src/api/client.js')
const { canAccess, hasRole, ROLE_PERMISSIONS } = await server.ssrLoadModule('/src/auth/rbac.js')

const NOV = { id: 'p-nov', code: 'KY-2026-11', startDate: '2026-11-01', endDate: '2026-11-30', snapshotDate: '2026-11-25', dueDate: '2026-12-10', status: 'ISSUED' }
const DEC = { id: 'p-dec', code: 'KY-2026-12', startDate: '2026-12-01', endDate: '2026-12-31', snapshotDate: '2026-12-20', dueDate: '2027-01-10', status: 'DRAFT' }
const FEE_TYPES = [{ id: 'area', code: 'QL', name: 'Phí quản lý', basis: 'PER_M2', mandatory: true, active: true }]
const AREA_RATE = { id: 'r-area', feeTypeId: 'area', vehicleType: null, unitPrice: '7000.00', effectiveFrom: '2026-01-01', effectiveTo: null }
const OCCUPANCIES = [{ id: 'o1', householdId: 'hh-1', apartmentId: 'a1', validFrom: '2024-01-01', validTo: null }]
const APARTMENTS = [{ id: 'a1', code: 'B1-0101', buildingId: 'b1', areaM2: '50.00' }]
const HOUSEHOLDS = [{ id: 'hh-1', code: 'HK-01', closedAt: null }]
const invoice = (fields = {}) => ({
  id: 'i-dec', occupancyId: 'o1', periodId: 'p-dec', invoiceNo: 'INV1', status: 'DRAFT', version: 0,
  totalAmount: '350000.00', paidAmount: '0.00', outstandingAmount: '350000.00',
  lines: [{ id: 'l1', invoiceId: 'i-dec', feeTypeId: 'area', rateId: 'r-area', vehicleId: null, utilityBillId: null, description: 'Phí quản lý', quantity: '50.000', unitPrice: '7000.00', amount: '350000.00' }],
  ...fields,
})

let root, requests, state
const page = (content) => ({ content, page: 0, size: 100, totalElements: content.length, totalPages: 1 })

function respond(config, data, status = 200) {
  const result = { config, data, status, statusText: String(status), headers: {} }
  if (status >= 400) throw new AxiosError('Test error', undefined, config, null, result)
  return result
}

function mockApi() {
  api.defaults.adapter = async (config) => {
    requests.push(config)
    const key = `${config.method.toUpperCase()} ${config.url}`
    if (key === 'POST /billing-periods') {
      const created = { id: 'p-jan', ...JSON.parse(config.data), status: 'DRAFT' }
      state.periods = [...state.periods, created]
      return respond(config, created, 201)
    }
    if (key === 'POST /billing-periods/p-dec/generate-invoices') {
      // Like the backend: the line takes the price that applies on the snapshot date.
      const rate = state.rates.find((row) => row.effectiveFrom <= DEC.snapshotDate && (!row.effectiveTo || row.effectiveTo > DEC.snapshotDate))
      state.invoices = [invoice({ lines: [{ ...invoice().lines[0], rateId: rate.id, unitPrice: rate.unitPrice }] })]
      return respond(config, { invoices: state.invoices, createdCount: 0, existingCount: 1 })
    }
    if (/^GET \/fee-types\/[^/]+\/rates$/.test(key)) return respond(config, page(state.rates))
    const lists = {
      'GET /billing-periods': state.periods, 'GET /invoices': state.invoices, 'GET /fee-types': FEE_TYPES,
      'GET /occupancies': OCCUPANCIES, 'GET /apartments': APARTMENTS, 'GET /households': HOUSEHOLDS, 'GET /buildings': [],
      'GET /maintenance-funds': [], 'GET /maintenance-rounds': [], 'GET /utility-bills': [], 'GET /providers': [],
      'GET /service-subscriptions': [],
    }
    if (lists[key]) return respond(config, page(lists[key]))
    return respond(config, {}, 404)
  }
}

function auth(role) {
  const value = { user: { id: 'u1', username: 'test' }, roles: [{ code: role }], permissions: ROLE_PERMISSIONS[role], householdIds: [], isAuthenticated: true, isLoading: false, logout() {} }
  value.hasPermission = (permission, scope) => canAccess(value, permission, scope)
  value.hasRole = (code) => hasRole(value.roles, code)
  return value
}

beforeEach(() => {
  requests = []
  state = { periods: [NOV], invoices: [], rates: [AREA_RATE] }
  document.body.innerHTML = ''
  mockApi()
})
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = null
})

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

async function mount(path, role = 'ACCOUNTANT') {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [path] }, h(AuthContext.Provider, { value: auth(role) }, h(BillingPage, { onBack() {} })))))
  await settle()
  return container
}

async function click(element) {
  await act(async () => { element.click() })
  await settle()
}

const button = (text) => [...document.querySelectorAll('button')].find((el) => el.textContent.trim().startsWith(text))
const stepper = () => document.querySelector('nav[aria-label="Các bước lập đợt thu"]')
const currentStep = () => stepper().querySelector('[aria-current="step"]').textContent

test('a new month starts at step 1 and goes on to the price list at its snapshot date', async () => {
  const container = await mount('/khoan-thu')
  assert.match(container.textContent, /Không có đợt thu nào đang soạn/)
  assert.match(container.textContent, /Đợt thu đã gửi cư dân/)
  assert.match(container.textContent, /11\/2026/)

  await click(button('Tạo đợt thu mới'))
  assert.match(currentStep(), /Bước 1: .*Đợt thu.*đang ở bước này/)
  // Nothing after step 1 can be opened before the period exists.
  const later = [...stepper().querySelectorAll('button')].slice(1)
  assert.ok(later.every((el) => el.disabled))
  assert.match(container.textContent, /Ngày chốt số liệu/)
  assert.match(container.textContent, /Hạn nộp/)

  await click(button('Tạo đợt thu và tiếp tục'))
  const post = requests.find((r) => r.method === 'post' && r.url === '/billing-periods')
  const body = JSON.parse(post.data)
  assert.match(body.code, /^KY-\d{4}-\d{2}$/)
  assert.ok(body.snapshotDate >= body.startDate && body.snapshotDate <= body.endDate)
  assert.ok(body.dueDate >= body.endDate)
  assert.match(currentStep(), /Bước 2: .*Phí định kỳ/)
  assert.match(container.textContent, /Giá tại ngày chốt/)
  assert.match(container.textContent, /Giá đã đúng, tiếp tục/)
})

test('draft bills that no longer match the price list must be generated again before sending', async () => {
  state.periods = [NOV, DEC]
  state.invoices = [invoice()]
  // The price changed after the bills were made.
  state.rates = [{ ...AREA_RATE, effectiveTo: '2026-12-15' }, { id: 'r-area-2', feeTypeId: 'area', vehicleType: null, unitPrice: '8000.00', effectiveFrom: '2026-12-15', effectiveTo: null }]
  const container = await mount('/khoan-thu')
  assert.match(container.textContent, /Tháng 12\/2026/)
  await click(button('Tiếp tục ở bước 4'))

  assert.match(currentStep(), /Bước 4: .*Phiếu báo phí/)
  assert.match(stepper().textContent, /cần xem lại/)
  assert.match(container.textContent, /Giá của Phí quản lý đã thay đổi sau khi lập phiếu/)
  assert.ok(button('Gửi cho cư dân').disabled)

  await click(button('Lập lại phiếu'))
  assert.ok(requests.some((r) => r.method === 'post' && r.url === '/billing-periods/p-dec/generate-invoices'))
  assert.match(container.textContent, /Đã lập lại 1 phiếu báo phí/)
  assert.doesNotMatch(container.textContent, /đã thay đổi sau khi lập phiếu/)
  assert.equal(button('Gửi cho cư dân').disabled, false)
})

test('the board follows every step but changes nothing', async () => {
  state.periods = [NOV, DEC]
  const container = await mount('/khoan-thu', 'MANAGER')
  assert.equal(button('Tạo đợt thu mới'), undefined)
  await click(button('Xem'))
  assert.match(currentStep(), /Bước 2/)
  assert.equal(button('Thêm phí'), undefined)
  await click(stepper().querySelectorAll('button')[3])
  assert.match(container.textContent, /Kế toán chưa lập phiếu\./)
  assert.equal(button('Lập phiếu báo phí'), undefined)
  assert.equal(requests.filter((r) => r.method !== 'get').length, 0)
})
