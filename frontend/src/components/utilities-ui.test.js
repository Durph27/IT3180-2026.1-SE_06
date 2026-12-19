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
const { default: UtilityPage } = await server.ssrLoadModule('/src/pages/UtilityPage.jsx')
const { default: BillingPage } = await server.ssrLoadModule('/src/pages/BillingPage.jsx')
const { api } = await server.ssrLoadModule('/src/api/client.js')

const PROVIDERS = [{ id: 'evn', code: 'EVNHN', name: 'Điện lực Hà Nội', serviceType: 'ELECTRICITY', contact: null }]
const PERIODS = [
  { id: 'p-dec', code: 'KY-2026-12', startDate: '2026-12-01', endDate: '2026-12-31', snapshotDate: '2026-12-25', dueDate: '2027-01-10', status: 'DRAFT' },
  { id: 'p-nov', code: 'KY-2026-11', startDate: '2026-11-01', endDate: '2026-11-30', snapshotDate: '2026-11-25', dueDate: '2026-12-10', status: 'ISSUED' },
]
const SUBSCRIPTIONS = [
  { id: 's1', occupancyId: 'o1', providerId: 'evn', customerCode: 'PD0100', validFrom: '2024-01-01', validTo: null },
  { id: 's2', occupancyId: 'o2', providerId: 'evn', customerCode: 'PD0200', validFrom: '2024-01-01', validTo: null },
]
const OCCUPANCIES = [
  { id: 'o1', householdId: 'hh-1', apartmentId: 'a1', validFrom: '2024-01-01', validTo: null },
  { id: 'o2', householdId: 'hh-2', apartmentId: 'a2', validFrom: '2024-01-01', validTo: null },
  { id: 'o3', householdId: 'hh-3', apartmentId: 'a3', validFrom: '2024-01-01', validTo: null },
]
const APARTMENTS = [{ id: 'a1', code: 'B1-0101' }, { id: 'a2', code: 'B1-0102' }, { id: 'a3', code: 'B1-0103' }]
const HOUSEHOLDS = [{ id: 'hh-1', code: 'HK-01', closedAt: null }, { id: 'hh-2', code: 'HK-02', closedAt: null }, { id: 'hh-3', code: 'HK-03', closedAt: null }]
const NOV_BILLS = [
  { id: 'b1', subscriptionId: 's1', periodId: 'p-nov', providerBillNo: 'HD-1', amount: '452300.00', importedAt: '2026-11-20T03:00:00Z', sourceHash: 'x' },
  { id: 'b2', subscriptionId: 's2', periodId: 'p-nov', providerBillNo: 'HD-2', amount: '100000.00', importedAt: '2026-11-20T03:00:00Z', sourceHash: 'y' },
]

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
    const lists = {
      'GET /providers': PROVIDERS, 'GET /billing-periods': PERIODS, 'GET /service-subscriptions': SUBSCRIPTIONS,
      'GET /occupancies': OCCUPANCIES, 'GET /apartments': APARTMENTS, 'GET /households': HOUSEHOLDS,
      'GET /utility-bills': config.params?.periodId === 'p-nov' ? NOV_BILLS : [], 'GET /invoices': [], 'GET /reconciliations': [],
    }
    if (lists[key]) return respond(config, page(lists[key]))
    return respond(config, {}, 404)
  }
}

const ACCOUNTANT = ['provider.read', 'provider.write', 'subscription.read', 'subscription.write', 'utility-bill.read', 'utility-bill.write',
  'reconciliation.read', 'reconciliation.write', 'reconciliation.confirm', 'billing-period.read', 'invoice.read']
function makeAuth(role = 'ACCOUNTANT', permissions = ACCOUNTANT) {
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

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

// Bills are imported in step 3 of "Thu phí"; reconciliation and customer codes stay on "Thu hộ".
const STEP_3 = '/khoan-thu?ky=KY-2026-12&buoc=3'

async function mount(path, auth = makeAuth()) {
  const Page = path.startsWith('/khoan-thu') ? BillingPage : UtilityPage
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [path] }, h(AuthContext.Provider, { value: auth }, h(Page, { onBack() {} })))))
  await settle()
  await settle()
  return container
}

async function upload(text, name = 'hoa-don.csv') {
  const input = document.querySelector('input[type="file"]')
  const file = new window.File([text], name, { type: 'text/csv' })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
  await settle()
}

async function click(element) {
  await act(async () => { element.click() })
  await settle()
  await settle()
}

async function setValue(element, value) {
  await act(async () => {
    const proto = element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

const button = (text) => [...document.querySelectorAll('button')].find((el) => el.textContent.trim().startsWith(text))

test('a file with bad rows shows each problem and imports nothing until it is fixed', async () => {
  mockApi({ 'POST /utility-bills/import': (config) => respond(config, { createdCount: 2, duplicateCount: 0, bills: [] }) })
  const container = await mount(STEP_3)
  assert.match(container.textContent, /Bước 3\/4/)
  assert.match(container.textContent, /Nhập hóa đơn Điện lực Hà Nội · tháng 12\/2026/)

  await upload('ma_khach_hang,so_hoa_don,so_tien\nPD0100,HD-9,452.300\nPD9999,HD-10,1000\nPD0200,HD-11,"12,5"\n')
  const preview = container.querySelector('[aria-label="Kết quả kiểm tra file"]')
  assert.match(container.textContent, /3 dòng/)
  assert.match(container.textContent, /2 dòng lỗi/)
  // Only the failing rows are listed at first, each with its line number in the file.
  assert.equal(preview.querySelectorAll('tbody tr').length, 2)
  assert.match(preview.textContent, /3PD9999.*chưa được gắn với căn hộ/)
  assert.ok(button('Nhập 1 hóa đơn').disabled)
  assert.ok(button('Tải danh sách lỗi'))

  await upload('ma_khach_hang;so_hoa_don;so_tien\nPD0100;HD-9;452.300\npd 0200;HD-10;1.000.000\n')
  assert.doesNotMatch(container.textContent, /\d dòng lỗi/)
  assert.match(container.textContent, /B1-0102 · HK-02/)
  await click(button('Nhập 2 hóa đơn'))
  const post = requests.find((r) => r.method === 'post')
  assert.deepEqual(JSON.parse(post.data), { bills: [
    { subscriptionId: 's1', periodId: 'p-dec', providerBillNo: 'HD-9', amount: '452300.00' },
    { subscriptionId: 's2', periodId: 'p-dec', providerBillNo: 'HD-10', amount: '1000000.00' },
  ] })
  assert.ok(post.headers['Idempotency-Key'])
  assert.match(container.textContent, /Đã nhập 2 hóa đơn/)
  assert.equal(container.querySelector('[aria-label="Kết quả kiểm tra file"]'), null)
})

test('rows the server rejects are marked on the file lines that were sent', async () => {
  mockApi({
    'POST /utility-bills/import': (config) => respond(config, {
      code: 'DUPLICATE_RESOURCE', message: 'Có 1 lỗi trong lô; chưa hóa đơn nào được nhập.',
      details: [{ field: 'bills[1].amount', message: 'Hóa đơn số HD-10 đã được nhập với số tiền 5.000 đ.' }],
    }, 409),
  })
  const container = await mount(STEP_3)
  await upload('ma_khach_hang,so_hoa_don,so_tien\nPD0100,HD-9,1000\nPD0200,HD-10,2000\n')
  await click(button('Nhập 2 hóa đơn'))
  const preview = container.querySelector('[aria-label="Kết quả kiểm tra file"]')
  assert.match(container.querySelector('[role="alert"]').textContent, /chưa hóa đơn nào được nhập/)
  assert.equal(preview.querySelectorAll('tbody tr').length, 1)
  assert.match(preview.textContent, /^.*3PD0200.*đã được nhập với số tiền 5\.000/)
})

test('reconciling: start, record what was passed on, then confirm', async () => {
  let reconciliation = null
  mockApi({
    'GET /reconciliations': (config) => respond(config, page(reconciliation ? [reconciliation] : [])),
    'POST /reconciliations': (config) => {
      reconciliation = { id: 'r1', providerId: 'evn', periodId: 'p-nov', status: 'DRAFT', createdBy: 'u1', createdAt: '2026-12-01T00:00:00Z', items: [
        { id: 'i1', reconciliationId: 'r1', utilityBillId: 'b1', billedAmount: '452300.00', collectedAmount: '200000.00', remittedAmount: '0.00', note: null },
        { id: 'i2', reconciliationId: 'r1', utilityBillId: 'b2', billedAmount: '100000.00', collectedAmount: '100000.00', remittedAmount: '100000.00', note: null },
      ] }
      return respond(config, reconciliation, 201)
    },
    'PATCH /reconciliations/r1/items/i1': (config) => respond(config, { ...reconciliation.items[0], ...JSON.parse(config.data) }),
    'POST /reconciliations/r1/confirm': (config) => respond(config, { ...reconciliation, status: 'CONFIRMED', items: [
      { ...reconciliation.items[0], remittedAmount: '200000.00' }, reconciliation.items[1],
    ] }),
  })
  const container = await mount('/thu-ho?tab=doi-soat')
  // Only periods already sent to residents can be reconciled.
  assert.deepEqual([...container.querySelectorAll('#utility-period option')].map((o) => o.value), ['p-nov'])
  assert.match(container.textContent, /2 hóa đơn đã nhập/)
  await click(button('Bắt đầu đối soát'))
  assert.deepEqual(JSON.parse(requests.find((r) => r.method === 'post').data), { providerId: 'evn', periodId: 'p-nov' })
  assert.match(container.textContent, /Còn phải chuyển200\.000/)
  const rows = [...container.querySelectorAll('tbody tr')].map((row) => row.textContent)
  assert.match(rows[0], /B1-0101 · HK-01.*PD0100.*HĐ HD-1.*Chưa chuyển đủ/)
  assert.match(rows[1], /B1-0102 · HK-02.*Khớp/)

  const input = container.querySelector('input[id="remit-i1"]')
  await setValue(input, '250000')
  await click(button('Lưu'))
  assert.match(container.textContent, /Không vượt số đã thu \(200\.000 ₫\)/)
  assert.equal(requests.filter((r) => r.method === 'patch').length, 0)
  await setValue(input, '200.000')
  await click(button('Lưu'))
  assert.deepEqual(JSON.parse(requests.find((r) => r.method === 'patch').data), { remittedAmount: '200000.00', note: null })
  assert.match(container.textContent, /Còn phải chuyển0/)

  await click(button('Chốt đối soát'))
  const dialog = document.querySelector('dialog')
  assert.match(dialog.textContent, /không sửa được/)
  await click(dialog.querySelector('button[type="submit"]'))
  assert.ok(requests.find((r) => r.url === '/reconciliations/r1/confirm').headers['Idempotency-Key'])
  assert.match(container.textContent, /Đã chốt đối soát/)
  assert.equal(container.querySelector('input[id="remit-i1"]'), null)
})

test('the board only reads; residents and admins cannot open the page', async () => {
  mockApi()
  const boardAuth = makeAuth('MANAGER', ['provider.read', 'subscription.read', 'utility-bill.read', 'reconciliation.read', 'billing-period.read', 'invoice.read'])
  const board = await mount('/thu-ho', boardAuth)
  assert.equal(button('Thêm nhà cung cấp'), undefined)
  assert.equal(button('Bắt đầu đối soát'), undefined)
  await act(async () => root.unmount())
  const bills = await mount('/khoan-thu?ky=KY-2026-11&buoc=3', boardAuth)
  assert.equal(bills.querySelector('input[type="file"]'), null)
  assert.match(bills.textContent, /HD-1/)
  assert.equal(board.querySelector('input[type="file"]'), null)
  await act(async () => root.unmount())
  root = null
  requests = []
  for (const auth of [makeAuth('RESIDENT', ['utility-bill.read', 'subscription.read']), makeAuth('ADMIN', ['user.read'])]) {
    const container = await mount('/thu-ho', auth)
    assert.match(container.textContent, /không có quyền/i)
    assert.equal(requests.filter((r) => r.url === '/providers').length, 0)
    await act(async () => root.unmount())
    root = null
  }
})
