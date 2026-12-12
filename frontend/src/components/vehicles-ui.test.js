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
const { default: VehicleManagement } = await server.ssrLoadModule('/src/components/vehicles/VehicleManagement.jsx')
const { default: HouseholdVehicles } = await server.ssrLoadModule('/src/components/vehicles/HouseholdVehicles.jsx')
const { todayInVietnam } = await server.ssrLoadModule('/src/residents/validation.js')
const { api } = await server.ssrLoadModule('/src/api/client.js')

const today = todayInVietnam()
const VEHICLES = [
  { id: 'v1', householdId: 'hh-1', plateNo: '29A-123.45', vehicleType: 'MOTORBIKE', registeredFrom: '2024-01-01', registeredTo: null },
  { id: 'v2', householdId: 'hh-2', plateNo: '30H-678.90', vehicleType: 'CAR', registeredFrom: '2024-01-01', registeredTo: null },
  { id: 'v3', householdId: 'hh-1', plateNo: '29E-111.22', vehicleType: 'MOTORBIKE', registeredFrom: '2024-01-01', registeredTo: '2025-01-01' },
]
const HOUSEHOLDS = [
  { id: 'hh-1', code: 'HK-01', closedAt: null },
  { id: 'hh-2', code: 'HK-02', closedAt: null },
  { id: 'hh-3', code: 'HK-03', closedAt: null },
]
const OCCUPANCIES = [
  { id: 'o1', householdId: 'hh-1', apartmentId: 'a1', validFrom: '2024-01-01', validTo: null },
  { id: 'o2', householdId: 'hh-2', apartmentId: 'a2', validFrom: '2024-01-01', validTo: null },
]
const APARTMENTS = [{ id: 'a1', code: 'B1-0101' }, { id: 'a2', code: 'B1-0102' }]

let root, requests
const page = (content) => ({ content, page: 0, size: 100, totalElements: content.length, totalPages: 1 })

function respond(config, data, status = 200) {
  const result = { config, data, status, statusText: String(status), headers: {} }
  if (status >= 400) throw new AxiosError('Test error', undefined, config, null, result)
  return result
}

function mockApi(overrides = {}) {
  api.defaults.adapter = async (config) => {
    requests.push(config)
    const key = `${config.method.toUpperCase()} ${config.url}`
    if (overrides[key]) return overrides[key](config)
    if (key === 'GET /vehicles') return respond(config, page(config.params?.householdId ? VEHICLES.filter((v) => v.householdId === config.params.householdId) : VEHICLES))
    if (key === 'GET /households') return respond(config, page(HOUSEHOLDS))
    if (key === 'GET /occupancies') return respond(config, page(OCCUPANCIES))
    if (key === 'GET /apartments') return respond(config, page(APARTMENTS))
    return respond(config, {}, 404)
  }
}

function makeAuth(role = 'MANAGER', permissions = ['vehicle.read', 'vehicle.write', 'household.read', 'occupancy.read', 'apartment.read']) {
  return {
    user: { id: 'u1', username: 'test' }, roles: [{ code: role }], permissions, householdIds: role === 'RESIDENT' ? ['hh-1'] : [],
    isAuthenticated: true, isLoading: false, logout() {},
    hasPermission: (permission, scope) => permissions.includes(permission) && (role !== 'RESIDENT' || scope?.householdId === 'hh-1'),
    hasRole: (code) => code === role,
  }
}

beforeEach(() => { requests = []; document.body.innerHTML = '' })
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = null
  document.body.innerHTML = ''
})

async function mount(element, auth = makeAuth()) {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(h(MemoryRouter, { initialEntries: ['/phuong-tien'] }, h(AuthContext.Provider, { value: auth }, element))))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  return container
}

async function setValue(selector, value) {
  await act(async () => {
    const el = document.querySelector(selector)
    const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

async function click(element) {
  await act(async () => { element.click() })
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

const button = (text) => [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === text)

test('board sees parked vehicles with their household and apartment, stopped ones hidden by default', async () => {
  mockApi()
  const container = await mount(h(VehicleManagement))
  const rows = [...container.querySelectorAll('tbody tr')].map((row) => row.textContent)
  assert.equal(rows.length, 2)
  assert.match(rows[0], /29A-123\.45.*Xe máy.*HK-01 · Căn B1-0101.*Đang gửi/)
  assert.match(rows[1], /30H-678\.90.*Ô tô.*HK-02 · Căn B1-0102/)
  assert.doesNotMatch(container.textContent, /29E-111\.22/)
  assert.match(container.textContent, /Đang gửi2/)

  await setValue('#vehicle-status', 'ended')
  assert.match(container.querySelector('tbody').textContent, /29E-111\.22.*Đã ngừng gửi/)
  assert.ok(button('Gửi lại'))
})

test('registering a vehicle normalizes the plate and posts the full registration', async () => {
  mockApi({ 'POST /vehicles': (config) => respond(config, { id: 'v9', ...JSON.parse(config.data) }, 201) })
  const container = await mount(h(VehicleManagement))
  await click(button('Đăng ký xe'))
  const dialog = document.querySelector('dialog')
  assert.match(dialog.textContent, /Đăng ký xe/)
  // Households already closed are never offered.
  assert.equal(dialog.querySelectorAll('select[name="householdId"] option').length, 4)

  await click(button('Đăng ký'))
  assert.match(dialog.textContent, /Chọn hộ gửi xe\./)
  assert.match(dialog.textContent, /Nhập biển số/)
  assert.equal(requests.filter((r) => r.method === 'post').length, 0)

  await setValue('select[name="householdId"]', 'hh-3')
  assert.match(dialog.textContent, /chưa ở căn hộ nào/)
  await setValue('input[name="plateNo"]', ' 29a 12345 ')
  await click(button('Đăng ký'))
  assert.match(dialog.textContent, /29A-123\.45 đang được đăng ký/)

  await setValue('input[name="plateNo"]', '30k-555.66')
  await act(async () => { dialog.querySelector('input[value="CAR"]').click() })
  await click(button('Đăng ký'))
  const post = requests.find((r) => r.method === 'post')
  assert.deepEqual(JSON.parse(post.data), { householdId: 'hh-3', plateNo: '30K-555.66', vehicleType: 'CAR', registeredFrom: today, registeredTo: null })
  assert.match(container.textContent, /Đã đăng ký xe 30K-555\.66\./)
})

test('stopping a vehicle sends only the end date and shows the server rule on failure', async () => {
  mockApi({
    'PATCH /vehicles/v1': (config) => respond(config, { code: 'BUSINESS_RULE_VIOLATION', message: 'Xe đã được tính phí ở đợt thu chốt ngày 2026-11-25; ngày ngừng gửi phải sau ngày đó.' }, 422),
  })
  await mount(h(VehicleManagement))
  await click(document.querySelector('button[aria-label="Ngừng gửi xe 29A-123.45"]'))
  await setValue('input[name="registeredTo"]', '2026-11-20')
  await click(document.querySelector('dialog button[type="submit"]'))
  const patch = requests.find((r) => r.method === 'patch')
  assert.deepEqual(JSON.parse(patch.data), { registeredTo: '2026-11-20' })
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /ngày ngừng gửi phải sau ngày đó/)
})

test('residents and accountants cannot open the board page', async () => {
  mockApi()
  for (const auth of [makeAuth('RESIDENT', ['vehicle.read']), makeAuth('ACCOUNTANT', ['household.read'])]) {
    const container = await mount(h(VehicleManagement), auth)
    assert.match(container.textContent, /không có quyền/i)
    assert.equal(requests.filter((r) => r.url === '/vehicles').length, 0)
    await act(async () => root.unmount())
    root = null
  }
})

test('a household sees its own parked vehicles, read only', async () => {
  mockApi()
  const container = await mount(h(HouseholdVehicles, { householdId: 'hh-1' }), makeAuth('RESIDENT', ['vehicle.read']))
  assert.equal(requests[0].params.householdId, 'hh-1')
  assert.match(container.textContent, /29A-123\.45/)
  assert.doesNotMatch(container.textContent, /29E-111\.22|30H-678\.90/)
  assert.equal(container.querySelectorAll('button').length, 0)
  assert.match(container.textContent, /liên hệ Ban quản trị/)
})
