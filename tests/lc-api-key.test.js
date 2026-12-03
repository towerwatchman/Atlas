import { test, expect, vi, describe, beforeEach, afterEach } from 'vitest'

// ── LewdCorner API key ───────────────────────────────────────────────────────
//
// v1/me's can_view_plus decides Games+ access when a key is saved, with or
// without a forum login, and replaces the tier scrape. These tests pin:
//   * fetchLcMe's reading of LewdCorner's answers (200 / 401 / 429 / HTML);
//   * the store: a key gives access on its own, a rejected key is never saved,
//     clearing it reports like a sign-out, a key skips the scrape, a revoked
//     key falls back to it, a 429 keeps the last answer and backs off;
//   * the key goes to lu-api only, never onto image requests (the API's
//     covers are public; AtlasDB's attachment art needs the login's session).
//
// accountStore is loaded with electron / xenforoAuth / browserLogin / lcApi
// stubbed through Module._load, as in accounts-lc-tier-reset.test.js.

const fs = require('fs')
const os = require('os')
const path = require('path')
const Module = require('module')

const { fetchLcMe } = require('../electron/accounts/lcApi.js')

const KEY = 'lu6.10.0123456789abcdef0123456789abcdef'
const IMG = 'https://lewdcorner.com/data/lc_luv6/thumbs/902/902275-x-w720.webp'

describe('fetchLcMe', () => {
  const answer = (status, data, headers = {}) => ({ get: vi.fn(async () => ({ status, data, headers })) })

  test('reads can_view_plus, username and rank from a 200, sending the key as Bearer', async () => {
    const http = answer(200, {
      username: 'CuddleBear',
      tier: { key: 'lewd', label: 'Lewd Member' },
      can_view_plus: true,
    })
    const result = await fetchLcMe(KEY, { http })
    expect(result).toEqual({ ok: true, me: { username: 'CuddleBear', rank: 'Lewd Member', canViewPlus: true } })
    const [url, options] = http.get.mock.calls[0]
    expect(url).toBe('https://lewdcorner.com/lu-api/v1/me')
    expect(options.headers.Authorization).toBe(`Bearer ${KEY}`)
    // LewdCorner asks API clients to name themselves; axios's default does not.
    expect(options.headers['User-Agent']).toMatch(/^Atlas\//)
  })

  test('a 401 or 403 is a rejected key', async () => {
    expect((await fetchLcMe(KEY, { http: answer(401, {}) })).code).toBe('invalid_key')
    expect((await fetchLcMe(KEY, { http: answer(403, {}) })).code).toBe('invalid_key')
  })

  test('a 429 is rate limiting, with Retry-After in ms', async () => {
    const result = await fetchLcMe(KEY, { http: answer(429, {}, { 'retry-after': '120' }) })
    expect(result.code).toBe('rate_limited')
    expect(result.retryAfterMs).toBe(120000)
  })

  test('a Cloudflare challenge page is not an answer', async () => {
    const result = await fetchLcMe(KEY, { http: answer(200, '<title>Just a moment...</title>') })
    expect(result.ok).toBe(false)
    expect(result.code).toBe('bad_response')
  })

  test('an obviously wrong key is refused without a request', async () => {
    const http = answer(200, {})
    expect((await fetchLcMe('https://lewdcorner.com/ nope', { http })).code).toBe('invalid_key')
    expect(http.get).not.toHaveBeenCalled()
  })

  test('a network failure is reported as such', async () => {
    const http = { get: vi.fn(async () => { throw new Error('ECONNRESET') }) }
    expect((await fetchLcMe(KEY, { http })).code).toBe('network')
  })
})

const SITES = {
  f95: { base: 'https://f95zone.to', domain: 'f95zone.to', label: 'F95zone' },
  lewdcorner: { base: 'https://lewdcorner.com', domain: 'lewdcorner.com', label: 'LewdCorner' },
}
const COOKIES = [{ name: 'xf_user', value: 'live', domain: 'lewdcorner.com', path: '/' }]

let stubs = {}
let restoreLoad = null

function installStubs() {
  stubs = {
    fetchLcMe: vi.fn(async () => ({ ok: true, me: { username: 'u', rank: 'Lewd Member', canViewPlus: true } })),
    scrapeLcUserTier: vi.fn(async () => ({ tier: 'Free' })),
  }
  const originalLoad = Module._load
  Module._load = function patched(request, parent, isMain) {
    if (request === 'electron') {
      return {
        safeStorage: {
          isEncryptionAvailable: () => true,
          encryptString: (s) => Buffer.from(s, 'utf-8'),
          decryptString: (b) => b.toString('utf-8'),
        },
      }
    }
    if (request === './xenforoAuth') {
      return {
        SITES,
        login: vi.fn(async () => COOKIES),
        checkCookiesLive: vi.fn(async () => true),
        cookieHeaderFromArray: (cookies) => cookies.map((c) => `${c.name}=${c.value}`).join('; '),
        scrapeLcUserTier: stubs.scrapeLcUserTier,
      }
    }
    if (request === './browserLogin') return { loginWithBrowser: vi.fn() }
    if (request === './lcApi') {
      return {
        API_KEYS_PAGE: 'https://lewdcorner.com/latest-updates/api-keys',
        fetchLcMe: stubs.fetchLcMe,
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  restoreLoad = () => { Module._load = originalLoad }
}

function freshStore() {
  delete require.cache[require.resolve('../electron/accounts/accountStore.js')]
  return require('../electron/accounts/accountStore.js')
}

function seedLogin(dataDir) {
  const secret = { password: 'p', cookies: COOKIES, tier: null, tierCheckedAt: null }
  fs.writeFileSync(path.join(dataDir, 'accounts.json'), JSON.stringify({
    lewdcorner: {
      username: 'u',
      method: 'password',
      secretEnc: Buffer.from(JSON.stringify(secret), 'utf-8').toString('base64'),
      updatedAt: Date.now(),
    },
  }))
}

describe('accountStore LewdCorner API key', () => {
  let dataDir

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-lcapi-'))
    installStubs()
  })

  afterEach(() => {
    restoreLoad?.()
    restoreLoad = null
    vi.restoreAllMocks()
    fs.rmSync(dataDir, { recursive: true, force: true })
  })

  test('a Plus key gives games+ access with no login, and the status never carries the key', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    expect(store.hasGamesPlusAccess()).toBe(false)

    const result = await store.setLcApiKey(`  ${KEY}  `)
    expect(result.ok).toBe(true)
    expect(stubs.fetchLcMe).toHaveBeenCalledWith(KEY)
    expect(store.getLcUserTier()).toBe('VIP')
    expect(store.hasGamesPlusAccess()).toBe(true)
    expect(JSON.stringify(store.lcApiStatus())).not.toContain(KEY)
    expect(store.lcApiStatus()).toMatchObject({ hasKey: true, canViewPlus: true, rank: 'Lewd Member' })
  })

  test('a Plus key gives nothing until the user opts in: the setting defaults off', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    await store.setLcApiKey(KEY)
    expect(store.getLcUserTier()).toBe('VIP')
    expect(store.hasGamesPlusAccess()).toBe(false)
  })

  test('the setting still switches a key\'s access off', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    store.setGamesPlusEnabled(false)
    expect(store.hasGamesPlusAccess()).toBe(false)
  })

  test('a key without Plus gives no access, even over a scraped VIP tier', async () => {
    stubs.fetchLcMe.mockResolvedValue({ ok: true, me: { username: 'u', rank: 'Registered', canViewPlus: false } })
    stubs.scrapeLcUserTier.mockResolvedValue({ tier: 'VIP' })
    seedLogin(dataDir)
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    await store.verifyLcTier({ force: true })
    expect(store.getLcUserTier()).toBe('Free')
    expect(store.hasGamesPlusAccess()).toBe(false)
  })

  test('a rejected key is not saved', async () => {
    stubs.fetchLcMe.mockResolvedValue({ ok: false, code: 'invalid_key', error: 'rejected' })
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    expect(await store.setLcApiKey(KEY)).toEqual({ ok: false, error: 'rejected' })
    expect(store.lcApiStatus().hasKey).toBe(false)
    expect(fs.existsSync(path.join(dataDir, 'accounts.json'))).toBe(false)
  })

  test('clearing the key removes access and reports it like a sign-out', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    const listener = vi.fn()
    store.onGamesPlusAccessChange(listener)
    await store.setLcApiKey(KEY)
    listener.mockClear()

    store.clearLcApiKey()
    expect(store.hasGamesPlusAccess()).toBe(false)
    expect(store.lcApiStatus().hasKey).toBe(false)
    expect(listener).toHaveBeenCalledWith(false, 'account-removed')
    const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'accounts.json'), 'utf-8'))
    expect(onDisk.lewdcornerApi).toBeUndefined()
  })

  test('with a key the tier check asks the API and never scrapes', async () => {
    seedLogin(dataDir)
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    const result = await store.verifyLcTier({ force: true })
    expect(result).toMatchObject({ ok: true, tier: 'VIP', fromApi: true })
    expect(stubs.scrapeLcUserTier).not.toHaveBeenCalled()
  })

  test('a non-forced check within the hour reuses the answer', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    await store.verifyLcTier()
    await store.verifyLcTier()
    expect(stubs.fetchLcMe).toHaveBeenCalledTimes(1)
  })

  test('a revoked key drops its answer and the login\'s scrape decides', async () => {
    seedLogin(dataDir)
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    expect(store.hasGamesPlusAccess()).toBe(true)

    stubs.fetchLcMe.mockResolvedValue({ ok: false, code: 'invalid_key', error: 'revoked' })
    await store.verifyLcTier({ force: true })
    expect(stubs.scrapeLcUserTier).toHaveBeenCalledTimes(1)
    expect(store.getLcUserTier()).toBe('Free')
    expect(store.hasGamesPlusAccess()).toBe(false)
    expect(store.lcApiStatus()).toMatchObject({ hasKey: true, canViewPlus: null, error: 'revoked' })
  })

  test('a 429 keeps the last answer and holds off until Retry-After has passed', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    stubs.fetchLcMe.mockResolvedValue({ ok: false, code: 'rate_limited', error: 'slow down', retryAfterMs: 60000 })

    await store.verifyLcApiAccess({ force: true })
    expect(store.hasGamesPlusAccess()).toBe(true)
    await store.verifyLcApiAccess({ force: true })
    expect(stubs.fetchLcMe).toHaveBeenCalledTimes(2)
  })

  test('a saved answer survives a restart without a network call', async () => {
    const first = freshStore()
    first.init(dataDir, {})
    first.setGamesPlusEnabled(true)
    await first.setLcApiKey(KEY)

    const second = freshStore()
    second.init(dataDir, {})
    second.setGamesPlusEnabled(true)
    expect(second.hasGamesPlusAccess()).toBe(true)
    expect(stubs.fetchLcMe).toHaveBeenCalledTimes(1)
  })

  test('the key is not handed to the image hooks: the store exports no way to read it', async () => {
    const store = freshStore()
    store.init(dataDir, {})
    store.setGamesPlusEnabled(true)
    await store.setLcApiKey(KEY)
    // Every zero-argument export, plus the per-URL lookups the image hooks use.
    const answers = Object.entries(store)
      .filter(([, fn]) => typeof fn === 'function' && fn.length === 0)
      .map(([name, fn]) => (/^(clear|refresh|verify)/.test(name) ? null : fn()))
    answers.push(store.getCookieHeaderForUrl(IMG), store.refererForUrl(IMG))
    expect(JSON.stringify(answers)).not.toContain(KEY)
  })
})

describe('API key wiring', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf-8')

  test('neither image path sends an Authorization header', () => {
    expect(read('electron/main.js')).not.toMatch(/'Authorization'|lcApi/)
    expect(read('electron/imageUtils.js')).not.toMatch(/Authorization|lcApi/)
  })

  test('the bridge can set and clear the key but has no call that returns it', () => {
    const preload = read('electron/preload.js')
    expect(preload).toContain('"lewdcorner-api-key-set"')
    expect(preload).toContain('"lewdcorner-api-key-clear"')
    expect(read('electron/ipc/accounts.js')).not.toMatch(/lcApiKeyCache|decrypt/)
  })
})
