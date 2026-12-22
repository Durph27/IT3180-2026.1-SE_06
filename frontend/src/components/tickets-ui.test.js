import test, { after, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'

const window = new Window({ url: 'http://localhost:5173' })
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLDialogElement', 'Event', 'MouseEvent', 'localStorage', 'FileReader']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : window[key] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { createElement: h, act } = await import('react')
const { MemoryRouter } = await import('react-router')
const { createRoot } = await import('react-dom/client')
const { AxiosError } = await import('axios')

const server = await createServer({
  configFile: false,
  plugins: [react()],
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
})
after(() => server.close())

const { AuthContext } = await server.ssrLoadModule('/src/context/AuthContext.js')
const { default: TicketFormModal } = await server.ssrLoadModule('/src/components/tickets/TicketFormModal.jsx')
const { default: TicketDetailModal } = await server.ssrLoadModule('/src/components/tickets/TicketDetailModal.jsx')
const { default: ResidentTickets } = await server.ssrLoadModule('/src/components/tickets/ResidentTickets.jsx')
const { default: FamilyPage } = await server.ssrLoadModule('/src/pages/FamilyPage.jsx')
const { default: TicketsPage } = await server.ssrLoadModule('/src/pages/TicketsPage.jsx')
const { default: Navbar } = await server.ssrLoadModule('/src/components/Navbar.jsx')
const { default: TicketHandleModal } = await server.ssrLoadModule('/src/components/tickets/TicketHandleModal.jsx')
const { api } = await server.ssrLoadModule('/src/api/client.js')

const RESIDENT_PERMISSIONS = ['household.read', 'household.family.write', 'occupancy.read', 'apartment.read', 'building.read',
  'resident.read', 'ticket.read', 'ticket.write', 'ticket.update', 'residence-change.read']

let root, requests

function makeResponse(config, data, status = 200) {
  const result = { config, data, status, statusText: String(status), headers: {} }
  if (status >= 400) throw new AxiosError('Test error', undefined, config, null, result)
  return result
}

function mockApi(handler) {
  api.defaults.adapter = async (config) => {
    requests.push(config)
    return handler(config)
  }
}

const page = (content) => ({ content, page: 0, size: 100, totalElements: content.length, totalPages: 1 })
const body = (config) => (typeof config.data === 'string' ? JSON.parse(config.data) : config.data)

function makeAuth({ role = 'RESIDENT', permissions = RESIDENT_PERMISSIONS, householdIds = ['hh-1'] } = {}) {
  const value = {
    user: { id: 'user-1', username: 'cudan', residentId: 'r-head' },
    roles: [{ code: role }],
    permissions,
    householdIds,
    isAuthenticated: true,
    isLoading: false,
    logout() {},
  }
  value.hasPermission = (permission, scope) => permissions.includes(permission)
    && !(role === 'RESIDENT' && scope?.householdId && !householdIds.includes(scope.householdId))
  value.hasRole = (code) => role === code
  return value
}

beforeEach(() => {
  requests = []
  document.body.innerHTML = ''
})

afterEach(async () => {
  if (root) {
    await act(async () => root.unmount())
    root = null
  }
})

async function mount(element, auth = makeAuth()) {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(h(MemoryRouter, null, h(AuthContext.Provider, { value: auth }, element))))
  await settle()
  return container
}

async function settle() {
  for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

async function setValue(selector, value) {
  await act(async () => {
    const el = document.querySelector(selector)
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(element) {
  await act(async () => element.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  await settle()
}

const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text)
const submit = async () => {
  await act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  await settle()
}

test('TicketFormModal blocks an empty ticket and sends a trimmed one for the household', async () => {
  let created = null
  let closed = 0
  mockApi((config) => makeResponse(config, { id: 't-1', title: body(config).title, status: 'OPEN', attachments: [] }, 201))
  await mount(h(TicketFormModal, {
    households: [{ id: 'hh-1', label: 'Căn A-1203' }],
    onClose: () => { closed += 1 },
    onCreated: (ticket) => { created = ticket },
  }))

  assert.equal(document.querySelector('input[name="category"][value="INCIDENT"]').checked, true)
  await submit()
  assert.equal(requests.length, 0)
  assert.match(document.body.textContent, /Vui lòng nhập tiêu đề/)
  assert.match(document.body.textContent, /Vui lòng mô tả/)

  await setValue('input[name="title"]', '  Thang máy B kêu to  ')
  await setValue('textarea[name="description"]', 'Kêu to khi lên tầng 12.')
  await submit()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/tickets')
  assert.equal(requests[0].timeout, 120000)
  assert.deepEqual(body(requests[0]), {
    householdId: 'hh-1', category: 'INCIDENT', title: 'Thang máy B kêu to', description: 'Kêu to khi lên tầng 12.', attachments: [],
  })
  assert.equal(created.id, 't-1')
  assert.equal(closed, 1)
  assert.match(document.body.textContent, /Ban quản trị · Căn A-1203/)
})

test('TicketFormModal keeps the input when the server refuses the ticket', async () => {
  mockApi((config) => makeResponse(config, { message: 'Trạng thái không cho phép thao tác.' }, 409))
  await mount(h(TicketFormModal, { households: [{ id: 'hh-1', label: 'Căn A-1203' }], initialCategory: 'DATA_CORRECTION', initialTitle: 'Sai sót thông tin: An', onClose() {} }))
  assert.equal(document.querySelector('input[name="category"][value="DATA_CORRECTION"]').checked, true)
  assert.match(document.querySelector('h2').textContent, /Báo sai sót thông tin/)
  await setValue('textarea[name="description"]', 'Ngày sinh đúng là 15/07/1998.')
  await submit()
  assert.match(document.body.textContent, /đã được cập nhật hoặc đã kết thúc/)
  assert.equal(document.querySelector('input[name="title"]').value, 'Sai sót thông tin: An')
})

test('TicketDetailModal lets a resident confirm a resolved ticket and shows why one was rejected', async () => {
  let status = 'RESOLVED'
  const changes = []
  mockApi((config) => {
    if (config.method === 'post') {
      changes.push(body(config))
      status = body(config).newStatus
      return makeResponse(config, { id: 'u-3', newStatus: status }, 201)
    }
    if (config.url === '/tickets/t-1') return makeResponse(config, { id: 't-1', title: 'Đèn hành lang hỏng', description: 'Tầng 12', category: 'INCIDENT', status, createdAt: '2026-12-01T02:00:00Z', attachments: [] })
    return makeResponse(config, page([
      { id: 'u-1', newStatus: 'OPEN', comment: 'Đã tiếp nhận phản ánh.', updatedBy: 'user-1', createdAt: '2026-12-01T02:00:00Z' },
      { id: 'u-2', newStatus: 'RESOLVED', comment: 'Đã thay bóng đèn.', updatedBy: 'manager', createdAt: '2026-12-02T02:00:00Z' },
    ]))
  })
  const messages = []
  await mount(h(TicketDetailModal, { ticketId: 't-1', onClose() {}, onChanged: (message) => messages.push(message) }))
  assert.match(document.body.textContent, /Đã thay bóng đèn/)
  assert.match(document.body.textContent, /Bạn/)
  await click(button('Xác nhận đã xong'))
  assert.deepEqual(changes, [{ newStatus: 'CLOSED', comment: 'Cư dân xác nhận phản ánh đã được giải quyết.' }])
  assert.deepEqual(messages, ['Đã xác nhận phản ánh được giải quyết.'])
  assert.equal(document.querySelector('textarea[name="comment"]'), null, 'A closed ticket takes no more comments')

  await act(async () => root.unmount())
  mockApi((config) => {
    if (config.url === '/tickets/t-2') return makeResponse(config, { id: 't-2', title: 'Wifi', description: 'Yếu', category: 'SERVICE', status: 'REJECTED', createdAt: '2026-12-01T02:00:00Z', attachments: [] })
    return makeResponse(config, page([{ id: 'u-9', newStatus: 'REJECTED', comment: 'Wifi do nhà mạng quản lý.', updatedBy: 'manager', createdAt: '2026-12-02T02:00:00Z' }]))
  })
  await mount(h(TicketDetailModal, { ticketId: 't-2', onClose() {} }))
  assert.match(document.body.textContent, /Lý do từ chối/)
  assert.match(document.body.textContent, /Wifi do nhà mạng quản lý/)
  assert.equal(button('Gửi bình luận'), undefined)
})

test('ResidentTickets lists the household tickets with counts, filters and an empty state', async () => {
  mockApi((config) => {
    if (config.url === '/tickets') return makeResponse(config, page([
      { id: 't-1', householdId: 'hh-1', title: 'Thang máy kêu', category: 'INCIDENT', status: 'OPEN', createdAt: '2026-12-12T02:00:00Z', attachments: [{ id: 'a-1' }] },
      { id: 't-2', householdId: 'hh-1', title: 'Sai sót thông tin: An', category: 'DATA_CORRECTION', status: 'RESOLVED', createdAt: '2026-12-10T02:00:00Z', attachments: [] },
    ]))
    return makeResponse(config, page([]))
  })
  await mount(h(ResidentTickets))
  const ticketRequest = requests.find((config) => config.url === '/tickets')
  assert.equal(ticketRequest.params.sort, 'createdAt,desc')
  assert.match(document.body.textContent, /Thang máy kêu/)
  assert.match(document.body.textContent, /có 1 file minh chứng/)
  assert.match(document.body.textContent, /Có 1 phản ánh đã được giải quyết/)

  await act(async () => {
    const select = document.querySelector('#ticket-filter-status')
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, 'OPEN')
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  assert.doesNotMatch(document.querySelector('tbody').textContent, /Sai sót thông tin: An/)

  await act(async () => root.unmount())
  mockApi((config) => makeResponse(config, page([])))
  await mount(h(ResidentTickets))
  assert.match(document.body.textContent, /Hộ chưa gửi phản ánh nào/)
})

test('TicketsPage is a resident page', async () => {
  mockApi((config) => makeResponse(config, page([])))
  await mount(h(TicketsPage, { onBack() {} }), makeAuth({ role: 'ACCOUNTANT', permissions: ['household.read'], householdIds: [] }))
  assert.equal(requests.filter((config) => config.url === '/tickets').length, 0)
  assert.doesNotMatch(document.body.textContent, /Phản ánh của tôi/)
})

function familyApi(config) {
  switch (config.url) {
    case '/households/hh-1/members': return makeResponse(config, page([
      { id: 'm-1', householdId: 'hh-1', residentId: 'r-head', relationship: 'CHỦ HỘ', isHead: true, validFrom: '2024-03-01', validTo: null },
      { id: 'm-2', householdId: 'hh-1', residentId: 'r-guest', relationship: 'TẠM TRÚ', isHead: false, validFrom: '2026-11-01', validTo: '2099-06-30' },
    ]))
    case '/residents/r-head': return makeResponse(config, { id: 'r-head', fullName: 'Nguyễn Văn An', birthDate: '1980-05-12' })
    case '/residents/r-guest': return makeResponse(config, { id: 'r-guest', fullName: 'Lê Văn Cường', birthDate: '1999-07-15' })
    case '/households/hh-1': return makeResponse(config, { id: 'hh-1', code: 'HK-00231' })
    case '/occupancies': return makeResponse(config, page([{ id: 'o-1', householdId: 'hh-1', apartmentId: 'ap-1', validFrom: '2024-03-01', validTo: null }]))
    case '/apartments': return makeResponse(config, page([{ id: 'ap-1', code: 'A-1203' }]))
    case '/apartments/ap-1': return makeResponse(config, { id: 'ap-1', code: 'A-1203', buildingId: 'b-1', floorNo: 12, areaM2: '78.50' })
    case '/buildings/b-1': return makeResponse(config, { id: 'b-1', code: 'A', name: 'BlueMoon A' })
    case '/tickets': return makeResponse(config, { id: 't-9', title: body(config).title }, 201)
    default: return makeResponse(config, {}, 404)
  }
}

test('FamilyPage shows the apartment and members without a report button per person', async () => {
  mockApi(familyApi)
  await mount(h(FamilyPage, { onBack() {} }))
  const text = document.body.textContent
  assert.match(text, /Thông tin căn hộ/)
  assert.match(text, /BlueMoon A/)
  assert.match(text, /78,50 m²/)
  assert.match(text, /HK-00231/)
  assert.match(text, /12\/05\/1980/)
  assert.match(text, /Thường trú/)
  assert.match(text, /Tạm trú đến 30\/06\/2099/)
  assert.match(text, /Từ 01\/03\/2024/)
  assert.match(text, /••••••••••••/)
  assert.equal(document.querySelector('[aria-label="Chọn hộ gia đình"]'), null)
  await click(button('Lịch sử cư trú'))
  assert.match(document.body.textContent, /Lịch sử cư trú: Nguyễn Văn An/)
  assert.equal(button('Báo sai'), undefined)
  assert.match(text, /Bấm Báo sai sót ở cuối thanh điều hướng/)
})

test('switching household clears previous members and head actions', async () => {
  mockApi((config) => {
    if (config.url === '/households/hh-2') return makeResponse(config, { id: 'hh-2', code: 'HK-2' })
    if (config.url === '/households/hh-2/members') return makeResponse(config, page([]))
    return familyApi(config)
  })
  await mount(h(FamilyPage), makeAuth({ householdIds: ['hh-1', 'hh-2'] }))
  assert.ok(button('Thêm nhân khẩu'))
  const select = document.querySelector('[aria-label="Chọn hộ gia đình"]')
  await act(async () => {
    select.value = 'hh-2'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
  assert.match(document.body.textContent, /Chưa có nhân khẩu đang cư trú/)
  assert.doesNotMatch(document.body.textContent, /Nguyễn Văn An|HK-00231/)
  assert.equal(button('Thêm nhân khẩu'), undefined)
})

test('the sidebar "Báo sai sót" opens a data-correction form for residents only', async () => {
  mockApi(familyApi)
  const navProps = { onNavigate() {}, onClose() {} }
  await mount(h(Navbar, navProps), makeAuth({ role: 'ACCOUNTANT', permissions: ['ticket.write'], householdIds: [] }))
  assert.equal(button('Báo sai sót'), undefined)
  await act(async () => root.unmount())
  document.body.innerHTML = ''

  let navigated = 0
  await mount(h(Navbar, { ...navProps, onNavigate() { navigated += 1 } }))
  assert.equal(requests.length, 0, 'no apartment lookups before the form opens')
  await click(button('Báo sai sót'))
  assert.equal(navigated, 1, 'closes the mobile drawer')
  assert.match(document.querySelector('dialog h2').textContent, /Báo sai sót thông tin/)
  assert.equal(document.querySelector('input[name="category"][value="DATA_CORRECTION"]').checked, true)
  assert.equal(document.querySelector('input[name="title"]').value, 'Sai sót thông tin nhân khẩu')
  assert.match(document.body.textContent, /Căn A-1203/)

  await setValue('textarea[name="description"]', 'Lê Văn Cường: ngày sinh đúng là 15/07/1998.')
  await submit()
  const sent = body(requests.find((config) => config.url === '/tickets' && config.method === 'post'))
  assert.equal(sent.householdId, 'hh-1')
  assert.equal(sent.category, 'DATA_CORRECTION')
  assert.equal(document.querySelector('dialog'), null)
})

const MANAGER_PERMISSIONS = ['ticket.read', 'ticket.write', 'ticket.update', 'ticket.assign', 'ticket.handle', 'user.read',
  'household.read', 'occupancy.read', 'apartment.read']
const managerAuth = () => makeAuth({ role: 'MANAGER', permissions: MANAGER_PERMISSIONS, householdIds: [] })
const STAFF_USERS = [
  { id: 'user-1', username: 'bql', displayName: 'Trần Quản Lý', status: 'ACTIVE', residentId: null },
  { id: 'user-2', username: 'bql2', displayName: 'Lê Điều Phối', status: 'ACTIVE', residentId: null },
  { id: 'user-acc', username: 'ketoan', displayName: 'Kế Toán', status: 'ACTIVE', residentId: null },
  { id: 'user-res', username: 'cudan', displayName: 'Nguyễn Văn An', status: 'ACTIVE', residentId: 'r-head' },
]

function boardApi(tickets, extra = () => null) {
  return (config) => {
    const handled = extra(config)
    if (handled) return handled
    const { url, params = {} } = config
    if (url === '/tickets' && config.method === 'get') {
      const matching = tickets.filter((ticket) => (!params.status || ticket.status === params.status)
        && (!params.category || ticket.category === params.category)
        && (!params.assignedTo || ticket.assignedTo === params.assignedTo))
      return makeResponse(config, { ...page(params.size === 1 ? matching.slice(0, 1) : matching), totalElements: matching.length })
    }
    if (url === '/users') return makeResponse(config, page(STAFF_USERS))
    const roles = /^\/users\/(.+)\/roles$/.exec(url)
    if (roles) return makeResponse(config, roles[1] === 'user-acc' ? [{ code: 'ACCOUNTANT' }] : [{ code: 'MANAGER' }])
    if (url === '/occupancies') return makeResponse(config, page([{ id: 'o-1', householdId: 'hh-1', apartmentId: 'ap-1', validFrom: '2024-03-01', validTo: null }]))
    if (url === '/apartments') return makeResponse(config, page([{ id: 'ap-1', code: 'A-1203' }]))
    if (url === '/households/hh-1') return makeResponse(config, { id: 'hh-1', code: 'HK-00231' })
    if (url === '/apartments/ap-1') return makeResponse(config, { id: 'ap-1', code: 'A-1203' })
    return makeResponse(config, {}, 404)
  }
}

const boardTicket = (overrides) => ({
  id: 't-1', householdId: 'hh-1', createdBy: 'user-res', assignedTo: null, category: 'INCIDENT', status: 'OPEN',
  title: 'Thang máy B kêu to', description: 'Kêu to khi qua tầng 10.', createdAt: '2026-12-12T02:14:00Z', attachments: [], ...overrides,
})

test('the board sees building-wide counts, names and apartments, and can filter the list', async () => {
  const tickets = [
    boardTicket({}),
    boardTicket({ id: 't-2', category: 'DATA_CORRECTION', title: 'Sai sót thông tin: Lê Văn Cường' }),
    boardTicket({ id: 't-3', status: 'IN_PROGRESS', assignedTo: 'user-2', title: 'Nước rò tầng hầm' }),
    boardTicket({ id: 't-4', status: 'CLOSED', title: 'Wifi sảnh yếu' }),
  ]
  mockApi(boardApi(tickets))
  await mount(h(TicketsPage, { onBack() {} }), managerAuth())
  const text = document.body.textContent
  assert.match(text, /Quản lý phản ánh/)
  assert.doesNotMatch(text, /Phản ánh của tôi/)
  const stat = (label) => [...document.querySelectorAll('section[aria-label="Thống kê phản ánh toàn tòa nhà"] > div')]
    .find((card) => card.textContent.startsWith(label))?.textContent.slice(label.length)
  assert.equal(stat('Chờ duyệt'), '2')
  assert.equal(stat('Đang xử lý'), '1')
  assert.equal(stat('Sai sót TT chờ duyệt'), '1')
  assert.match(text, /A-1203/)
  assert.match(text, /Lê Điều Phối/)
  assert.match(text, /Chưa phân công/)
  assert.match(text, /Xuất Excel \(4\)/)
  const assignees = [...document.querySelectorAll('#ticket-filter-assignee option')].map((option) => option.textContent)
  assert.deepEqual(assignees, ['Tất cả', 'Lê Điều Phối', 'Trần Quản Lý (bạn)'])

  await setValue('#ticket-search', 'thang máy')
  assert.equal(document.querySelectorAll('tbody tr').length, 1)
  await setValue('#ticket-search', '')

  await act(async () => {
    const select = document.querySelector('#ticket-filter-status')
    select.value = 'OPEN'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
  const listCall = requests.filter((config) => config.url === '/tickets' && config.params.size === 100).at(-1)
  assert.equal(listCall.params.status, 'OPEN')
  assert.equal(document.querySelectorAll('tbody tr').length, 2)
})

test('the board sidebar shows Phản ánh without the resident report button', async () => {
  mockApi(boardApi([]))
  await mount(h(Navbar, { onNavigate() {}, onClose() {} }), managerAuth())
  assert.ok([...document.querySelectorAll('a')].some((link) => link.textContent === 'Phản ánh'))
  assert.equal(button('Báo sai sót'), undefined)
})

async function mountHandle(ticket, updates = []) {
  const state = { ticket: { ...ticket }, updates: [...updates] }
  mockApi(boardApi([], (config) => {
    if (config.url === `/tickets/${ticket.id}` ) return makeResponse(config, state.ticket)
    if (config.url === `/tickets/${ticket.id}/updates` && config.method === 'get') return makeResponse(config, page(state.updates))
    if (config.url === `/tickets/${ticket.id}/updates` && config.method === 'post') {
      const sent = body(config)
      state.ticket = { ...state.ticket, status: sent.newStatus }
      state.updates.push({ id: `u-${state.updates.length}`, updatedBy: 'user-1', newStatus: sent.newStatus, comment: sent.comment, createdAt: '2026-12-12T03:00:00Z' })
      return makeResponse(config, state.updates.at(-1), 201)
    }
    if (config.url === `/tickets/${ticket.id}/assignee`) {
      state.ticket = { ...state.ticket, assignedTo: body(config).assignedTo, status: state.ticket.status === 'OPEN' ? 'IN_PROGRESS' : state.ticket.status }
      return makeResponse(config, state.ticket)
    }
    return null
  }))
  const messages = []
  const staff = { names: new Map(STAFF_USERS.map((user) => [user.id, user.displayName])), handlers: STAFF_USERS.slice(0, 2), error: '' }
  await mount(h(TicketHandleModal, { ticketId: ticket.id, placeLabel: 'Căn A-1203', staff, onClose() {}, onChanged: (message) => messages.push(message) }), managerAuth())
  return { state, messages }
}

const posted = () => requests.filter((config) => config.method === 'post').map(body)

test('handling a data correction: open the household, accept it, then reject only with a reason', async () => {
  const { state, messages } = await mountHandle(boardTicket({ category: 'DATA_CORRECTION', title: 'Sai sót thông tin: Lê Văn Cường' }), [
    { id: 'u-0', updatedBy: 'user-res', newStatus: 'OPEN', comment: 'Đã tiếp nhận phản ánh.', createdAt: '2026-12-12T02:14:00Z' },
  ])
  const text = document.body.textContent
  assert.match(text, /HK-00231/)
  assert.match(text, /Cư dân · Nguyễn Văn An/)
  assert.equal([...document.querySelectorAll('a')].find((link) => link.textContent.includes('Mở hồ sơ nhân khẩu')).getAttribute('href'), '/nhan-khau?ho=hh-1')

  await click(button('Duyệt & nhận xử lý'))
  assert.deepEqual(posted()[0], { newStatus: 'IN_PROGRESS', comment: 'Ban quản trị đã tiếp nhận và đang xử lý.' })
  assert.equal(state.ticket.status, 'IN_PROGRESS')
  assert.match(messages[0], /duyệt/)
  assert.ok(button('Đã giải quyết'))

  await click(button('Từ chối'))
  assert.match(document.body.textContent, /cư dân sẽ thấy lý do này/)
  const rejectForm = [...document.querySelectorAll('form')].find((form) => form.querySelector('[name="reason"]'))
  await act(async () => rejectForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  assert.match(document.body.textContent, /Vui lòng nhập lý do từ chối/)
  assert.equal(posted().length, 1)
  await setValue('textarea[name="reason"]', 'Giấy tờ không khớp CCCD đã đăng ký.')
  await act(async () => rejectForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  assert.deepEqual(posted()[1], { newStatus: 'REJECTED', comment: 'Giấy tờ không khớp CCCD đã đăng ký.' })
  assert.match(document.body.textContent, /Lý do từ chối.*Giấy tờ không khớp/)
  assert.equal(button('Gửi ghi chú'), undefined, 'a rejected ticket is final')
})

test('handling: take the ticket yourself, and reopening a resolved ticket needs a note', async () => {
  const { state } = await mountHandle(boardTicket({}))
  await click(button('Giao cho tôi'))
  const assign = requests.find((config) => config.method === 'put')
  assert.deepEqual(body(assign), { assignedTo: 'user-1' })
  assert.equal(state.ticket.status, 'IN_PROGRESS')
  assert.equal(button('Giao cho tôi'), undefined)

  await act(async () => root.unmount()); root = null; requests = []
  document.body.innerHTML = ''
  await mountHandle(boardTicket({ status: 'RESOLVED', assignedTo: 'user-1' }))
  await click(button('Mở lại'))
  assert.match(document.body.textContent, /ghi lý do/)
  assert.equal(posted().length, 0)
  await setValue('textarea[name="comment"]', 'Cư dân báo đèn lại hỏng.')
  await click(button('Mở lại'))
  assert.deepEqual(posted()[0], { newStatus: 'IN_PROGRESS', comment: 'Cư dân báo đèn lại hỏng.' })
})
