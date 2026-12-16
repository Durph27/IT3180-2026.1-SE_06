import test, { after, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h, act } from 'react'
import { MemoryRouter } from 'react-router'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'

const window = new Window({ url: 'http://localhost:5173' })
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'MouseEvent', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : window[key] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { createRoot } = await import('react-dom/client')
const { AxiosError } = await import('axios')
const server = await createServer({
  configFile: false,
  plugins: [react()],
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
})

const { AuthContext } = await server.ssrLoadModule('/src/context/AuthContext.js')
const { default: VietQrPaymentModal } = await server.ssrLoadModule('/src/components/VietQrPaymentModal.jsx')
const { default: ReportsPage } = await server.ssrLoadModule('/src/pages/ReportsPage.jsx')
const { api } = await server.ssrLoadModule('/src/api/client.js')
const { canAccess, hasRole, ROLE_PERMISSIONS } = await server.ssrLoadModule('/src/auth/rbac.js')

let root

function response(config, data, status = 200) {
  const result = { config, data, status, statusText: String(status), headers: {} }
  if (status >= 400) throw new AxiosError('Test error', undefined, config, null, result)
  return result
}

function auth(role, overrides = {}) {
  const value = {
    user: { id: 'user-1', username: `${role.toLowerCase()}_user`, displayName: `Tài khoản ${role}` },
    roles: [{ code: role }],
    permissions: ROLE_PERMISSIONS[role] || [],
    householdIds: role === 'RESIDENT' ? ['hh-1'] : [],
    isAuthenticated: true,
    isLoading: false,
    logout() {},
    ...overrides,
  }
  value.hasPermission = (p, scope) => canAccess(value, p, scope)
  value.hasRole = (code) => hasRole(value.roles, code)
  return value
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(async () => {
  if (root) {
    await act(async () => {
      root.unmount()
    })
    root = null
  }
  api.defaults.adapter = undefined
})

after(async () => {
  await server.close()
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 25))

test('VietQrPaymentModal creates EMVCo QR, respects simulationEnabled, and transitions to success', async () => {
  let simFlag = true
  let settled = false
  let onSuccessCalls = 0
  const intentBase = {
    id: 'intent-1',
    householdId: 'hh-1',
    providerCode: 'SEPAY',
    merchantOrderId: 'BM261212ABCD1234',
    expectedAmount: '250000.00',
    currency: 'VND',
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    version: 0,
    paymentId: null,
    qrContent: '00020101021238540010A00000072701240006970422011009876543210208QRIBFTTA530370454062500005802VN62300826BM P101 BM261212ABCD12346304BEEF',
    items: [{ id: 'item-1', invoiceLineId: 'line-1', amount: '250000.00' }],
  }

  api.defaults.adapter = async (config) => {
    if (config.url === '/vietqr/config') {
      return response(config, {
        bankBin: '970422',
        bankName: 'MB Bank',
        accountNo: '0987654321',
        accountName: 'BAN QUAN TRI BLUEMOON',
        simulationEnabled: simFlag,
        intentTtlMinutes: 15,
      })
    }
    if (config.url === '/payment-intents' && config.method === 'post') {
      return response(config, intentBase, 201)
    }
    if (config.url === '/payment-intents/intent-1/simulate-sepay') {
      settled = true
      return response(config, { ...intentBase, status: 'SUCCEEDED', paymentId: 'pay-qr-1', version: 1 })
    }
    if (config.url === '/payment-intents/intent-1') {
      return response(config, settled
        ? { ...intentBase, status: 'SUCCEEDED', paymentId: 'pay-qr-1', version: 1 }
        : intentBase)
    }
    if (config.url === '/payments/pay-qr-1/receipt') {
      return response(config, {
        id: 'rec-qr-1',
        receiptNo: 'REC-261216-QR000001',
        issuedAt: '2026-12-16T01:30:05Z',
        snapshot: {
          paymentNo: 'PAY-261216-QR000001',
          receiptNo: 'REC-261216-QR000001',
          amount: '250000.00',
          channel: 'QR',
          paidAt: '2026-12-16T01:30:00Z',
          householdCode: 'HH-101',
          apartmentCodes: ['P101'],
          payerDisplayName: 'Nguyễn Văn A',
          recordedByDisplayName: 'Hệ thống (VietQR - SEPAY)',
          allocations: [{ description: 'Phí quản lý T12', amount: '250000.00' }],
        },
      })
    }
    return response(config, {})
  }

  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root.render(
      h(
        AuthContext.Provider,
        { value: auth('RESIDENT') },
        h(VietQrPaymentModal, {
          isOpen: true,
          onClose() {},
          householdId: 'hh-1',
          title: 'Thanh toán Tháng 12/2026',
          mode: 'invoice',
          selectableLines: [
            {
              invoiceLineId: 'line-1',
              description: 'Phí quản lý T12',
              amountCents: 25000000n,
              paidCents: 0n,
              remainingCents: 25000000n,
              invoiceNo: 'INV-01',
            },
          ],
          onSuccess() {
            onSuccessCalls += 1
          },
        })
      )
    )
    await flush()
  })

  const text = document.body.textContent
  assert.match(text, /MB Bank/)
  assert.match(text, /0987654321/)
  assert.match(text, /BM P101 BM261212ABCD1234/)
  assert.ok(document.querySelector('img[alt="Mã VietQR thanh toán"]'))
  const simButton = [...document.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Giả lập đã chuyển khoản')
  )
  assert.ok(simButton, 'Simulation button should appear when simulationEnabled is true')

  await act(async () => {
    simButton.click()
    await flush()
  })

  assert.match(document.body.textContent, /Thanh toán thành công!/)
  assert.match(document.body.textContent, /REC-261216-QR000001/)
  assert.match(document.body.textContent, /PAY-261216-QR000001/)
  assert.ok(
    [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Xem biên lai')),
    'Receipt preview button should render after settlement'
  )
  assert.equal(onSuccessCalls, 1)

  // Verify simulation button stays hidden when simulationEnabled is false
  simFlag = false
  settled = false
  await act(async () => {
    root.unmount()
  })
  root = createRoot(container)
  await act(async () => {
    root.render(
      h(
        AuthContext.Provider,
        { value: auth('RESIDENT') },
        h(VietQrPaymentModal, {
          isOpen: true,
          onClose() {},
          householdId: 'hh-1',
          title: 'Thanh toán Tháng 12/2026',
          mode: 'invoice',
          selectableLines: [
            {
              invoiceLineId: 'line-1',
              description: 'Phí quản lý T12',
              amountCents: 25000000n,
              paidCents: 0n,
              remainingCents: 25000000n,
              invoiceNo: 'INV-01',
            },
          ],
        })
      )
    )
    await flush()
  })
  const hiddenSimButton = [...document.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Giả lập đã chuyển khoản')
  )
  assert.equal(hiddenSimButton, undefined)
})

test('ReportsPage renders stats for ACCOUNTANT with exports, and read-only view for MANAGER without exports', async () => {
  api.defaults.adapter = async (config) => {
    if (config.url === '/reports/revenue') {
      return response(config, {
        from: '2026-12-01',
        to: '2026-12-12',
        currency: 'VND',
        totalCollected: '750000.00',
        byChannel: [
          { channel: 'QR', amount: '500000.00' },
          { channel: 'CASH', amount: '250000.00' },
          { channel: 'BANK_TRANSFER', amount: '0.00' },
          { channel: 'EWALLET', amount: '0.00' },
        ],
      })
    }
    if (config.url === '/reports/debts') {
      return response(config, {
        content: [
          {
            householdId: 'hh-1',
            periodId: 'per-1',
            billedAmount: '400000.00',
            paidAmount: '100000.00',
            outstandingAmount: '300000.00',
          },
        ],
        totalPages: 1,
      })
    }
    if (config.url === '/reports/contributions') {
      return response(config, {
        content: [{ campaignId: 'camp-1', householdId: 'hh-1', pledgedAmount: null, paidAmount: '100000.00' }],
        totalPages: 1,
      })
    }
    if (config.url === '/payments') {
      return response(config, {
        content: [
          { id: 'pay-1', paymentNo: 'PAY-1', householdId: 'hh-1', channel: 'QR', amount: '500000.00', status: 'POSTED', paidAt: '2026-12-10T03:00:00Z' },
        ],
        totalPages: 1,
      })
    }
    if (config.url === '/billing-periods') {
      return response(config, {
        content: [{ id: 'per-1', code: '2026-12', startDate: '2026-12-01', endDate: '2026-12-31', dueDate: '2026-12-20', status: 'ISSUED' }],
        totalPages: 1,
      })
    }
    if (config.url === '/contribution-campaigns') {
      return response(config, { content: [{ id: 'camp-1', name: 'Quỹ từ thiện' }], totalPages: 1 })
    }
    if (config.url === '/apartments') {
      return response(config, { content: [{ id: 'apt-1', code: 'P101' }], totalPages: 1 })
    }
    if (config.url === '/households') {
      return response(config, { content: [{ id: 'hh-1', code: 'HO-101' }], totalPages: 1 })
    }
    if (config.url === '/occupancies') {
      return response(config, { content: [{ id: 'occ-1', householdId: 'hh-1', apartmentId: 'apt-1' }], totalPages: 1 })
    }
    return response(config, { content: [], totalPages: 1 })
  }

  const renderRole = async (role) => {
    if (root) {
      await act(async () => {
        root.unmount()
      })
      root = null
    }
    const container = document.createElement('div')
    document.body.innerHTML = ''
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root.render(
        h(
          MemoryRouter,
          null,
          h(AuthContext.Provider, { value: auth(role) }, h(ReportsPage, { onBack() {} }))
        )
      )
      await flush()
    })
  }

  await renderRole('ACCOUNTANT')
  assert.match(document.body.textContent, /Báo cáo tài chính/)
  assert.match(document.body.textContent, /750\.000/)
  assert.match(document.body.textContent, /300\.000/)
  assert.match(document.body.textContent, /Xuất Excel/)
  assert.match(document.body.textContent, /Xuất CSV/)

  await renderRole('MANAGER')
  assert.match(document.body.textContent, /750\.000/)
  assert.doesNotMatch(document.body.textContent, /Xuất Excel/)
  assert.doesNotMatch(document.body.textContent, /Xuất CSV/)
})
