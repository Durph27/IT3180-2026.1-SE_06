import crypto from 'node:crypto'
import { E2E_ENV } from './env.js'

export class ApiClient {
  constructor(token = '', baseUrl = E2E_ENV.apiURL) {
    this.token = token
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  static newIdempotencyKey(prefix = 'e2e') {
    return `${prefix}-${crypto.randomUUID()}`
  }

  async request(method, path, { body, headers = {}, query } = {}) {
    const url = new URL(`${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`)
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
      }
    }

    const reqHeaders = { ...headers }
    if (this.token) reqHeaders.Authorization = `Bearer ${this.token}`
    const init = { method, headers: reqHeaders }
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json'
      init.body = JSON.stringify(body)
    }

    const response = await fetch(url, init)
    const contentType = response.headers.get('content-type') || ''
    let data = null
    if (response.status !== 204) {
      if (contentType.includes('application/json')) {
        data = await response.json()
      } else {
        data = await response.text()
      }
    }
    return { status: response.status, ok: response.ok, headers: response.headers, data }
  }

  get(path, opts) { return this.request('GET', path, opts) }
  post(path, body, opts = {}) { return this.request('POST', path, { ...opts, body }) }
  put(path, body, opts = {}) { return this.request('PUT', path, { ...opts, body }) }
  patch(path, body, opts = {}) { return this.request('PATCH', path, { ...opts, body }) }
  del(path, opts) { return this.request('DELETE', path, opts) }

  async expectOk(promise, label) {
    const res = await promise
    if (!res.ok) {
      throw new Error(`${label} failed (${res.status}): ${JSON.stringify(res.data)}`)
    }
    return res.data
  }

  async login(username, password) {
    const data = await this.expectOk(
      this.post('/auth/login', { username, password }),
      `POST /auth/login (${username})`
    )
    const token = data.accessToken || data.token
    if (!token) throw new Error(`Login response missing token for ${username}`)
    return { token, data }
  }

  async fetchAllItems(path, query = {}) {
    const items = []
    let page = 0
    while (page < 20) {
      const data = await this.expectOk(
        this.get(path, { query: { ...query, page, size: 100 } }),
        `GET ${path}?page=${page}`
      )
      const list = Array.isArray(data) ? data : (data?.items || data?.content || [])
      items.push(...list)
      const total = data?.total ?? data?.totalElements
      if (list.length === 0 || (typeof total === 'number' && items.length >= total)) break
      if (Array.isArray(data)) break
      page += 1
    }
    return items
  }
}

export async function waitForHealth(timeoutMs = 30_000) {
  const client = new ApiClient()
  const deadline = Date.now() + timeoutMs
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const res = await client.get('/health')
      if (res.ok && res.data?.status === 'UP' && res.data?.database === 'UP') return res.data
      lastError = `status=${res.status} body=${JSON.stringify(res.data)}`
    } catch (err) {
      lastError = err.message
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Backend /api/health not ready after ${timeoutMs}ms: ${lastError}`)
}
