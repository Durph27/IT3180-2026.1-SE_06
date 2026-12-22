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
      'GET /maintenance-funds': [], 'GET /maintenance-rounds': [], 'GET /buildings': [],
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

// Bills are imported in step 4 of "Thu phí"; reconciliation and customer codes stay on "Thu hộ".
const STEP_4 = '/khoan-thu?ky=KY-2026-12&buoc=4'

async function mount(path, auth = makeAuth()) {
  const Page = BillingPage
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

test('a file is checked row by row; a new code takes the apartment picked for it', async () => {
  mockApi({
    'POST /service-subscriptions': (config) => respond(config, { id: 's9', ...JSON.parse(config.data) }, 201),
    'POST /utility-bills/import': (config) => respond(config, { createdCount: 3, duplicateCount: 0, bills: [] }),
  })
  const container = await mount(STEP_4)
  assert.match(container.textContent, /Bước 4\/5/)
  assert.match(container.textContent, /Nhập hóa đơn Điện lực Hà Nội · tháng 12\/2026/)

  await upload('ma_khach_hang,so_hoa_don,so_tien\nPD0100,HD-9,452.300\nPD9999,HD-10,1000\nPD0200,HD-11,"12,5"\n')
  const preview = () => container.querySelector('[aria-label="Kết quả kiểm tra file"]')
  assert.match(container.textContent, /3 dòng/)
  assert.match(container.textContent, /1 dòng lỗi/)
  assert.match(container.textContent, /1 mã mới cần chọn căn/)
  // Only the rows that need something are listed at first, each with its line number in the file.
  assert.equal(preview().querySelectorAll('tbody tr').length, 2)
  assert.match(preview().textContent, /3PD9999.*Chọn căn/)
  assert.match(preview().textContent, /4PD0200.*không hợp lệ/)
  assert.ok(button('Nhập 1 hóa đơn').disabled)

  await upload('ma_khach_hang;so_hoa_don;so_tien\nPD0100;HD-9;452.300\npd 0200;HD-10;1.000.000\nPD9999;HD-11;5000\n')
  assert.doesNotMatch(container.textContent, /\d dòng lỗi/)
  assert.ok(button('Nhập 2 hóa đơn').disabled)
  const picker = container.querySelector('select[aria-label="Căn của mã khách hàng PD9999"]')
  assert.deepEqual([...picker.options].map((o) => o.textContent), ['Chọn căn…', 'Căn B1-0101 · HK-01', 'Căn B1-0102 · HK-02', 'Căn B1-0103 · HK-03'])
  await setValue(picker, 'o3')
  await settle()
  assert.match(container.textContent, /B1-0102 · HK-02/)
  await click(button('Nhập 3 hóa đơn'))

  const posts = requests.filter((r) => r.method === 'post')
  assert.deepEqual(posts.map((r) => r.url), ['/service-subscriptions', '/utility-bills/import'])
  assert.deepEqual(JSON.parse(posts[0].data), { occupancyId: 'o3', providerId: 'evn', customerCode: 'PD9999', validFrom: '2024-01-01', validTo: null })
  assert.deepEqual(JSON.parse(posts[1].data), { bills: [
    { subscriptionId: 's1', periodId: 'p-dec', providerBillNo: 'HD-9', amount: '452300.00' },
    { subscriptionId: 's2', periodId: 'p-dec', providerBillNo: 'HD-10', amount: '1000000.00' },
    { subscriptionId: 's9', periodId: 'p-dec', providerBillNo: 'HD-11', amount: '5000.00' },
  ] })
  assert.ok(posts[1].headers['Idempotency-Key'])
  assert.match(container.textContent, /Đã nhập 3 hóa đơn/)
  assert.equal(preview(), null)
})

test('rows the server rejects are marked on the file lines that were sent', async () => {
  mockApi({
    'POST /utility-bills/import': (config) => respond(config, {
      code: 'DUPLICATE_RESOURCE', message: 'Có 1 lỗi trong lô; chưa hóa đơn nào được nhập.',
      details: [{ field: 'bills[1].amount', message: 'Hóa đơn số HD-10 đã được nhập với số tiền 5.000 đ.' }],
    }, 409),
  })
  const container = await mount(STEP_4)
  await upload('ma_khach_hang,so_hoa_don,so_tien\nPD0100,HD-9,1000\nPD0200,HD-10,2000\n')
  await click(button('Nhập 2 hóa đơn'))
  const preview = container.querySelector('[aria-label="Kết quả kiểm tra file"]')
  assert.match(container.querySelector('[role="alert"]').textContent, /chưa hóa đơn nào được nhập/)
  assert.equal(preview.querySelectorAll('tbody tr').length, 1)
  assert.match(preview.textContent, /^.*3PD0200.*đã được nhập với số tiền 5\.000/)
})

test('after sending, one action records what residents paid as passed on to the provider', async () => {
  let reconciliation = null
  const items = (remitted) => [
    { id: 'i1', reconciliationId: 'r1', utilityBillId: 'b1', billedAmount: '452300.00', collectedAmount: '200000.00', remittedAmount: remitted, note: null },
    { id: 'i2', reconciliationId: 'r1', utilityBillId: 'b2', billedAmount: '100000.00', collectedAmount: '100000.00', remittedAmount: '100000.00', note: null },
  ]
  mockApi({
    'GET /reconciliations': (config) => respond(config, page(reconciliation ? [reconciliation] : [])),
    'POST /reconciliations': (config) => {
      reconciliation = { id: 'r1', providerId: 'evn', periodId: 'p-nov', status: 'DRAFT', createdBy: 'u1', createdAt: '2026-12-01T00:00:00Z', items: items('0.00') }
      return respond(config, reconciliation, 201)
    },
    'POST /reconciliations/r1/remit-collected': (config) => {
      reconciliation = { ...reconciliation, items: items('200000.00') }
      return respond(config, reconciliation)
    },
  })
  const container = await mount('/khoan-thu?ky=KY-2026-11&buoc=5')
  const table = () => container.querySelector('section[aria-labelledby="remittance-title"]')
  assert.match(table().textContent, /Điện lực Hà Nội.*552\.300/)
  await click(button('Ghi đã chuyển tiền'))
  assert.deepEqual(JSON.parse(requests.find((r) => r.method === 'post' && r.url === '/reconciliations').data), { providerId: 'evn', periodId: 'p-nov' })
  const dialog = document.querySelector('dialog[aria-labelledby="remit-title"]')
  assert.match(dialog.textContent, /200\.000 ₫/)
  assert.match(dialog.textContent, /Cư dân còn nợ 252\.300 ₫/)
  await click([...dialog.querySelectorAll('button')].find((el) => el.textContent.trim() === 'Ghi đã chuyển'))
  assert.ok(requests.find((r) => r.url === '/reconciliations/r1/remit-collected').headers['Idempotency-Key'])
  assert.match(container.textContent, /Đã ghi chuyển 200\.000 ₫ cho Điện lực Hà Nội/)
  assert.match(table().textContent, /Đã chuyển đủ/)
  assert.equal(button('Ghi đã chuyển tiền'), undefined)
})

test('the board only reads the bills, the customer codes and the transfers', async () => {
  mockApi()
  const boardAuth = makeAuth('MANAGER', ['provider.read', 'subscription.read', 'utility-bill.read', 'reconciliation.read', 'billing-period.read', 'invoice.read'])
  const bills = await mount('/khoan-thu?ky=KY-2026-11&buoc=4&ma-kh=1', boardAuth)
  assert.equal(bills.querySelector('input[type="file"]'), null)
  assert.match(bills.textContent, /HD-1/)
  assert.match(bills.textContent, /Nhà cung cấp và mã khách hàng/)
  assert.match(bills.textContent, /PD0100/)
  assert.equal(button('Thêm nhà cung cấp'), undefined)
  await act(async () => root.unmount())
  const sent = await mount('/khoan-thu?ky=KY-2026-11&buoc=5', boardAuth)
  assert.match(sent.textContent, /Tiền điện nước thu hộ/)
  assert.equal(button('Ghi đã chuyển tiền'), undefined)
})
