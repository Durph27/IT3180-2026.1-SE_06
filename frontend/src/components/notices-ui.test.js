import test, { after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { canAccess, ROLE_PERMISSIONS } from '../auth/rbac.js'

const window = new Window({ url: 'http://localhost:5173' })
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLDialogElement', 'Event', 'MouseEvent', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : window[key] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createElement: h, act } = await import('react')
const { MemoryRouter } = await import('react-router')
const { createRoot } = await import('react-dom/client')
const server = await createServer({
  configFile: false, plugins: [react()],
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
})
after(() => server.close())
const { AuthContext } = await server.ssrLoadModule('/src/context/AuthContext.js')
const { default: NoticesPage } = await server.ssrLoadModule('/src/pages/NoticesPage.jsx')
const { default: Topbar } = await server.ssrLoadModule('/src/components/Topbar.jsx')
const { useNoticeSummary } = await server.ssrLoadModule('/src/hooks/useNoticeSummary.js')
const { api } = await server.ssrLoadModule('/src/api/client.js')
const inbox = '/me/notice-recipients'
const notice = { id: 'r1', version: 1, noticeType: 'URGENT', title: 'Sự cố thang máy', body: 'Dùng thang B', sentAt: '2026-12-12T04:00:00Z' }
let root

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
})

async function settle() {
  await act(async () => new Promise(resolve => setTimeout(resolve, 15)))
}

async function mount(role, element, handler) {
  const profile = { user: { id: 'user' }, householdIds: [], roles: [role], permissions: ROLE_PERMISSIONS[role] }
  profile.hasRole = code => role === code
  profile.hasPermission = permission => canAccess(profile, permission)
  api.defaults.adapter = async config => ({ config, status: 200, headers: {}, data: await handler(config) })
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(h(MemoryRouter, null, h(AuthContext.Provider, { value: profile }, element))))
  await settle()
}

const button = label => [...document.querySelectorAll('button')].find(item => item.textContent.includes(label))
async function click(element) {
  await act(async () => element.click())
  await settle()
}

test('manager sends from the header without supplying recipient IDs', async () => {
  const requests = []
  await mount('MANAGER', h(Topbar, { title: 'Tổng quan' }), config => {
    requests.push(config)
    return config.method === 'post' ? { recipientCount: 12 } : { content: [], totalPages: 0 }
  })
  await click(document.querySelector('header button[aria-label="Gửi thông báo"]'))
  assert.equal(button('Gửi đến tất cả').disabled, true)
  for (const [selector, value] of [['#notice-subject', '  Tin mới  '], ['#notice-body', ' Nội dung ']]) {
    await act(async () => {
      const el = document.querySelector(selector)
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await click(button('Gửi đến tất cả'))
  const post = requests.find(request => request.method === 'post')
  assert.equal(post.url, '/notices')
  assert.ok(post.headers.get('Idempotency-Key'))
  assert.deepEqual(JSON.parse(post.data), { noticeType: 'GENERAL', title: 'Tin mới', body: 'Nội dung' })
  assert.match(document.body.textContent, /12 tài khoản/)
})

test('sent history only edits an existing notice and sends its original version', async () => {
  const requests = []
  await mount('MANAGER', h(NoticesPage, { history: true }), config => {
    requests.push(config)
    if (config.method === 'put') return { ...notice, version: 2, recipientCount: 10 }
    return { content: [notice], totalPages: 1 }
  })
  assert.equal(button('Gửi thông báo'), undefined)
  await click(button('Sửa'))
  const submit = button('Cập nhật và gửi lại')
  assert.equal(submit.disabled, true)
  assert.equal(document.querySelector('#notice-subject').value, notice.title)
  assert.equal(document.querySelector('#notice-category').value, notice.noticeType)
  await act(async () => {
    const el = document.querySelector('#notice-body')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(el, 'Dùng thang C')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(submit)
  const put = requests.find(r => r.method === 'put')
  assert.equal(put.url, '/notices/r1')
  assert.ok(put.headers.get('Idempotency-Key'))
  assert.deepEqual(JSON.parse(put.data), { title: notice.title, noticeType: 'URGENT', body: 'Dùng thang C', version: 1 })
  assert.match(document.body.textContent, /báo lại cho 10 tài khoản/)
  assert.equal(requests.some(r => r.method === 'post'), false)
})

for (const role of ['RESIDENT', 'ADMIN', 'ACCOUNTANT', 'AUTHORITY']) {
  test(`${role} cannot open sent history or send`, async () => {
    let requests = 0
    await mount(role, h('div', null, h(Topbar), h(NoticesPage, { history: true })), () => { requests++ })
    assert.match(document.body.textContent, /không có quyền/)
    assert.equal(button('Gửi thông báo'), undefined)
    assert.equal(requests, 0)
  })
}

test('a resident with no household can read the inbox, filter unread and mark all', async () => {
  const requests = []
  await mount('RESIDENT', h(NoticesPage, { summary: { total: 2, unread: 2 } }), config => {
    requests.push(config)
    return { content: [notice], totalPages: 1 }
  })
  assert.equal(button('Gửi thông báo'), undefined)
  await click(button('Chưa đọc (2)'))
  assert.equal(requests.at(-1).params.unread, true)
  await click(button(notice.title))
  assert.match(document.querySelector('dialog').textContent, /Dùng thang B/)
  assert.ok(requests.some(r => r.method === 'post' && r.url === '/notice-recipients/r1/read' && r.params.version === 1))
  await click(button('Đóng'))
  await click(button('Đánh dấu tất cả'))
  assert.ok(requests.some(r => r.method === 'post' && r.url === inbox + '/read-all'))
})

test('the bell updates in place when a new notice arrives', async () => {
  let wake
  const requests = []
  function Header() {
    return h(Topbar, { notices: useNoticeSummary(true) })
  }
  await mount('RESIDENT', h(Header), config => {
    assert.equal(config.url, inbox + '/summary')
    requests.push(config)
    if (requests.length === 1) return { total: 0, unread: 0 }
    return new Promise(resolve => { wake = resolve })
  })
  // A wakeup carries no private data. The next authenticated GET fetches the new counts.
  await act(async () => wake(null))
  assert.deepEqual(requests[2].params, { total: 0, unread: 0 })
  await act(async () => wake({ total: 1, unread: 1, revision: 1 }))
  assert.equal(document.querySelector('a[href="/thong-bao"]').getAttribute('aria-label'), 'Thông báo, 1 chưa đọc')
  assert.match(document.body.textContent, /Có thông báo mới/)
  await act(async () => wake({ total: 1, unread: 0, revision: 1 }))
  assert.equal(document.querySelector('a[href="/thong-bao"]').getAttribute('aria-label'), 'Thông báo, 0 chưa đọc')
  await act(async () => wake({ total: 1, unread: 1, revision: 2 }))
  assert.match(document.body.textContent, /vừa được cập nhật/)
  assert.equal(document.querySelector('a[href="/thong-bao"]').getAttribute('aria-label'), 'Thông báo, 1 chưa đọc')
  assert.equal(requests.at(-1).params.revision, 2)
})
