import test, { after, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { canAccess } from '../auth/rbac.js'

const window = new Window({ url: 'http://localhost:5173' })
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLDialogElement', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : window[key] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createElement: h, act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { AxiosError } = await import('axios')
const server = await createServer({
  configFile: false, plugins: [react()],
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
})
after(() => server.close())
const { AuthContext } = await server.ssrLoadModule('/src/context/AuthContext.js')
const { default: AuditLogsPage } = await server.ssrLoadModule('/src/pages/AuditLogsPage.jsx')
const { api } = await server.ssrLoadModule('/src/api/client.js')

const event = {
  id: '10000000-0000-0000-0000-000000000001', actorId: null, action: 'UPDATE',
  entityType: 'Invoice', entityId: '20000000-0000-0000-0000-000000000001',
  occurredAt: '2026-12-13T17:02:30Z', requestId: 'request-1',
  beforeData: { status: 'ISSUED' }, afterData: { status: 'CANCELLED', auditReason: 'Nhập sai' },
}
const page = { content: [event], page: 0, size: 20, totalPages: 2, totalElements: 21 }
const auth = { user: { id: 'admin' }, permissions: ['audit.read'], roles: ['ADMIN'] }
const find = (selector) => document.querySelector(selector)
const click = (selector) => act(async () => find(selector).click())
const submit = () => act(async () => find('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
const input = (name, value) => act(async () => {
  const field = find('input[name=' + name + ']')
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
})

let root, requests, respond
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(find('#root'))
  requests = []
  respond = (config) => config.url === '/audit-logs' ? page : event
  api.defaults.adapter = async (config) => {
    requests.push(config)
    const data = await respond(config)
    if (typeof data === 'number') {
      throw new AxiosError('HTTP error', undefined, config, null, { config, status: data, data: {} })
    }
    return { config, data, status: 200, headers: {} }
  }
})
afterEach(() => act(async () => root.unmount()))

function render(overrides) {
  const value = { ...auth, ...overrides }
  value.hasPermission = (code) => canAccess(value, code)
  return act(async () => root.render(h(AuthContext.Provider, { value }, h(AuditLogsPage))))
}

test('permission and role must both allow access before the first read', async () => {
  for (const overrides of [{ permissions: [] }, { roles: ['MANAGER'] }, { roles: ['RESIDENT'] }]) {
    await render(overrides)
    assert.match(document.body.textContent, /403/)
  }
  assert.equal(requests.length, 0)
  await render()
  assert.equal(requests.length, 1)
  await render({ permissions: [] })
  assert.equal(find('.audit-table'), null)
})

test('detail reads the selected event, compares values, groups by request and restores the old page', async () => {
  await render()
  assert.deepEqual(requests[0].params, { page: 0, size: 20, sort: 'occurredAt,desc' })
  assert.match(document.body.textContent, /Hệ thống/)
  assert.match(document.body.textContent, /14\/12\/2026/)
  await click('nav button:last-child')
  assert.equal(requests.at(-1).params.page, 1)
  await click('button[aria-label^="Chi tiết"]')
  assert.equal(requests.at(-1).url, '/audit-logs/' + event.id)
  assert.ok(find('dialog').open)
  assert.match(find('dialog').textContent, /ISSUED.*CANCELLED.*Nhập sai/)
  await click('dialog footer .btn-primary')
  assert.equal(find('dialog'), null)
  assert.deepEqual(requests.at(-1).params, { page: 0, size: 20, sort: 'occurredAt,desc', requestId: event.requestId })
  await click('.audit-group button')
  assert.equal(requests.at(-1).params.page, 1)
  assert.equal(requests.at(-1).params.requestId, undefined)
  assert.ok(requests.every((request) => request.method === 'get'))
})

test('legacy detail explains that request and result are not a before/after comparison', async () => {
  await render()
  respond = () => ({
    ...event, action: 'PUT', entityType: 'users', beforeData: null,
    afterData: { request: { password: 'private' }, result: { status: 'ACTIVE' } },
  })
  await click('button[aria-label^="Chi tiết"]')
  const detail = find('dialog').textContent
  assert.match(detail, /Yêu cầu và kết quả/)
  assert.match(detail, /Đang hoạt động/)
  assert.match(detail, /không lưu trạng thái trước/)
  assert.doesNotMatch(detail, /private|Dữ liệu trước và sau/)
})

test('invalid filters do not trigger reads, empty results can be reset', async () => {
  await render()
  await input('actorId', 'bad')
  await submit()
  assert.match(find('[role=alert]').textContent, /UUID/)
  assert.equal(requests.length, 1)
  await input('actorId', '')
  await input('requestId', 'missing')
  respond = () => ({ ...page, content: [], totalElements: 0, totalPages: 0 })
  await submit()
  assert.equal(requests.at(-1).params.requestId, 'missing')
  assert.match(document.body.textContent, /Không tìm thấy/)
  respond = () => page
  await click('.audit-state button')
  assert.equal(requests.at(-1).params.requestId, undefined)
  assert.ok(find('.audit-table'))
})

test('retry recovers from an outage and forbidden reads hide the old results', async () => {
  respond = () => 503
  await render()
  assert.match(document.body.textContent, /Không thể tải nhật ký/)
  respond = () => page
  await click('.audit-state button')
  assert.ok(find('.audit-table'))
  respond = () => 403
  await submit()
  assert.match(document.body.textContent, /403/)
  assert.equal(find('.audit-table'), null)
})

test('a slow first request cannot overwrite a new filter result', async () => {
  let finish
  respond = () => new Promise((resolve) => { finish = resolve })
  await render()
  assert.match(document.body.textContent, /Đang tải nhật ký/)
  respond = () => page
  await input('requestId', 'request-1')
  await submit()
  assert.ok(requests[0].signal.aborted)
  await act(async () => finish({ ...page, content: [] }))
  assert.ok(find('.audit-table'))
})
