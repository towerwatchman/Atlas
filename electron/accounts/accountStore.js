'use strict'

// Persistent, encrypted store for site accounts (F95zone, LewdCorner). One
// account per site. Username is stored in the clear (for display); the password
// and the harvested session cookies are encrypted at rest with Electron's
// safeStorage (OS-backed keychain / DPAPI), so accounts.json never contains a
// readable password or live session token.
//
// A decrypted cookie *header* per site is also kept in memory so the
// webRequest.onBeforeSendHeaders hook (which must run synchronously) can attach
// it to streamed <img> requests without touching disk or decrypting per call.

const fs = require('fs')
const path = require('path')
const { safeStorage } = require('electron')
const {
  SITES,
  login,
  checkCookiesLive,
  cookieHeaderFromArray,
  scrapeLcUserTier,
} = require('./xenforoAuth')
const { loginWithBrowser } = require('./browserLogin')
const lcApi = require('./lcApi')

let storePath = null
// On-disk shape: { [site]: { username, secretEnc (base64), updatedAt } }
// where secretEnc decrypts to JSON { password, cookies: [{name,value,domain,path}] }
let store = {}
// LewdCorner tier-detection config (shop/probe URLs + selectors), passed at
// init from appConfig.LewdCorner. Held module-level so verifyLcTier()
// can feed it to xenforoAuth without threading it through every call site.
let lcConfig = null
// In-memory decrypted cookie header per site, for the synchronous webRequest path.
const cookieHeaderCache = Object.create(null)
// In-memory LewdCorner user tier ('Free' | 'VIP' | null). The stored vocabulary
// matches the content-tier column; Accounts.jsx maps Free→Standard, VIP→Plus
// for display. Populated from the encrypted blob on init; updated by
// verifyLcTier().
let lcTierCache = null
// LewdCorner API key (Settings > Accounts), stored beside the accounts as
// store.lewdcornerApi = { keyEnc, username, rank, canViewPlus, checkedAt, error }.
// The key is held decrypted only for the synchronous header hook, like the
// cookie headers above. lcApiPlus is the last v1/me answer, or null with no
// key or no answer yet; a known answer outranks the scraped tier.
let lcApiKeyCache = ''
let lcApiPlus = null

// Successful-but-not-yet-saved logins, keyed by site. The Verify / browser-login
// steps populate this; commitAccount() persists it without logging in again.
// { username, password (nullable), cookies, method: 'password' | 'browser' }
const pending = new Map()

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch (err) {
    return false
  }
}

function encrypt(plainString) {
  return safeStorage.encryptString(plainString).toString('base64')
}

function decrypt(b64) {
  try {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'))
  } catch (err) {
    return null
  }
}

function readSecret(entry) {
  if (!entry || !entry.secretEnc) return null
  const raw = decrypt(entry.secretEnc)
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch (err) {
    return null
  }
}

function load() {
  store = {}
  try {
    if (fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf-8'))
      if (parsed && typeof parsed === 'object') store = parsed
    }
  } catch (err) {
    console.warn('accountStore: could not read accounts.json:', err.message)
    store = {}
  }
}

function persist() {
  try {
    const tmp = storePath + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8')
    fs.renameSync(tmp, storePath)
  } catch (err) {
    console.error('accountStore: failed to persist accounts.json:', err.message)
  }
}

// `reason` travels to the games+ access listeners (see
// emitGamesPlusAccessIfChanged): a rebuild after a re-login only clears the
// tier until it is re-verified, which must not be treated like a logout.
function rebuildCookieCache(reason = 'session') {
  for (const site of Object.keys(SITES)) {
    cookieHeaderCache[site] = ''
  }
  lcTierCache = null
  for (const [site, entry] of Object.entries(store)) {
    if (!SITES[site]) continue
    const secret = readSecret(entry)
    if (secret && Array.isArray(secret.cookies)) {
      cookieHeaderCache[site] = cookieHeaderFromArray(secret.cookies)
    }
  }
  const lcEntry = store.lewdcorner
  if (lcEntry) {
    const secret = readSecret(lcEntry)
    if (secret && secret.tier) lcTierCache = secret.tier
  }
  emitGamesPlusAccessIfChanged(reason)
}

// A stored answer is trusted for the same window as a scraped tier, so an
// offline start keeps the access it had; a startup check refreshes it hourly.
function loadLcApiState() {
  const entry = store.lewdcornerApi
  lcApiKeyCache = entry ? (decrypt(entry.keyEnc || '') || '') : ''
  lcApiPlus = null
  if (lcApiKeyCache && typeof entry.canViewPlus === 'boolean' && entry.checkedAt
    && Date.now() - entry.checkedAt < lcTierRecheckMs()) {
    lcApiPlus = entry.canViewPlus
  }
}

function init(dataDir, lewdcornerConfig) {
  storePath = path.join(dataDir, 'accounts.json')
  lcConfig = lewdcornerConfig || null
  load()
  loadLcApiState()
  rebuildCookieCache()
}

// Map a request URL to a configured site key (covers subdomains, e.g.
// attachments.f95zone.to), or null when it isn't an authenticated site.
function siteForUrl(url) {
  let host
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch (err) {
    return null
  }
  for (const [site, cfg] of Object.entries(SITES)) {
    if (host === cfg.domain || host.endsWith('.' + cfg.domain)) return site
  }
  return null
}

// Synchronous cookie-header lookup for the webRequest / axios paths. Returns ''
// when there's no account or no cached session for the URL's site.
function getCookieHeaderForUrl(url) {
  const site = siteForUrl(url)
  if (!site) return ''
  return cookieHeaderCache[site] || ''
}

// Canonical apex referer for a site's media requests (e.g. LewdCorner's
// hotlink protection expects https://lewdcorner.com/, not a CDN subdomain
// origin). Returns null when the URL isn't a known auth site.
function refererForUrl(url) {
  const site = siteForUrl(url)
  return site ? SITES[site].base + '/' : null
}

// Synchronous tier lookup from the in-memory cache. Returns 'Free' | 'VIP' |
// null (unknown / not checked yet). Used by the Browse SQL gate and UI.
// The API's can_view_plus wins over the scraped tier: it is lewdcorner.com's
// own answer, and it counts Plus bought with forum points, which no rank shows.
function getLcUserTier() {
  if (lcApiPlus !== null) return lcApiPlus ? 'VIP' : 'Free'
  return lcTierCache || null
}

// Settings > Accounts "Show Games+ content". Held here beside the tier so the
// synchronous SQL builders and the link gate read one answer. On by default:
// a verified Plus account sees games+ unless the user opts out, the same way
// lewdcorner.com shows the Games+ section to members who go looking for it.
let gamesPlusEnabled = true

// Fed from config at startup and after every settings save (main.js), since
// accountStore cannot read appConfig itself. ini round-trips booleans, but a
// hand-edited 'false' string must still switch it off.
function setGamesPlusEnabled(enabled) {
  gamesPlusEnabled = enabled !== false && enabled !== 'false'
  emitGamesPlusAccessIfChanged('setting')
}

// The one gate for games+ (non-Free LewdCorner) content: a signed-in LC
// session or an API key LewdCorner has confirmed, a verified Plus tier, and
// the setting on. The login is required on its own because the scraped tier
// outlives it in the store: a stored 'VIP' with no cookie is not a login. A
// key's yes is: it is dropped the moment LewdCorner rejects the key.
// Everyone else gets the Free-thread view, which also means Atlas never
// requests a games+ thread's media or links.
function hasGamesPlusAccess() {
  return gamesPlusEnabled
    && getLcUserTier() === 'VIP'
    && (Boolean(cookieHeaderCache.lewdcorner) || lcApiPlus === true)
}

// Access flips on login, logout, a tier check or the setting. Listeners (the
// main process's network gate) need the off edge to clear images already shown
// in open windows, so every place that can change one input reports, with why:
//   'setting'         the user switched "Show Games+ content"
//   'account-removed' the LewdCorner account was removed
//   'tier-check'      a tier scrape finished
//   'session'         cookies were (re)loaded; after a re-login the tier is
//                     null until the next tier check, so this off edge is
//                     usually transient
const gamesPlusListeners = new Set()
let lastGamesPlusAccess = false

function onGamesPlusAccessChange(listener) {
  gamesPlusListeners.add(listener)
  return () => gamesPlusListeners.delete(listener)
}

function emitGamesPlusAccessIfChanged(reason = 'session') {
  const now = hasGamesPlusAccess()
  if (now === lastGamesPlusAccess) return
  lastGamesPlusAccess = now
  for (const listener of gamesPlusListeners) {
    try {
      listener(now, reason)
    } catch (err) {
      console.warn('accountStore: games+ access listener failed:', err.message)
    }
  }
}

function listAccounts() {
  return Object.keys(SITES).map((site) => {
    const entry = store[site]
    return {
      site,
      label: SITES[site].label,
      username: entry ? entry.username : null,
      connected: Boolean(entry),
      updatedAt: entry ? entry.updatedAt : null,
    }
  })
}

// Attempt a headless login WITHOUT saving. On success the verified session is
// held in `pending` so commitAccount() can persist it without a second login.
// Used by the Verify button.
async function verifyAccount(site, username, password) {
  if (!SITES[site]) return { ok: false, error: `Unsupported site: ${site}` }
  if (!encryptionAvailable()) {
    return {
      ok: false,
      error:
        'Secure credential storage is unavailable on this system, so accounts ' +
        'cannot be stored safely. (On Linux this usually means no keyring is set up.)',
    }
  }
  try {
    const cookies = await login(site, username, password)
    pending.set(site, { username, password, cookies, method: 'password' })
    return { ok: true }
  } catch (err) {
    pending.delete(site)
    return { ok: false, error: err.message }
  }
}

// Open the embedded browser login (handles captcha / 2FA). On success the
// session is held in `pending`; no password is captured this way. Returns the
// site-reported username when it could be read.
async function verifyAccountBrowser(site) {
  if (!SITES[site]) return { ok: false, error: `Unsupported site: ${site}` }
  if (!encryptionAvailable()) {
    return {
      ok: false,
      error:
        'Secure credential storage is unavailable on this system, so the ' +
        'account cannot be saved safely.',
    }
  }
  const result = await loginWithBrowser(site)
  if (!result.ok) {
    pending.delete(site)
    return { ok: false, error: result.error }
  }
  pending.set(site, {
    username: result.username || null,
    password: null,
    cookies: result.cookies,
    method: 'browser',
  })
  return { ok: true, username: result.username || null }
}

// Persist a previously-verified login (from `pending`) WITHOUT re-authenticating.
// One account per site; overwrites any existing account for the site. After
// saving, kicks off a background tier check for the newly-saved account.
function commitAccount(site) {
  if (!SITES[site]) return { ok: false, error: `Unsupported site: ${site}` }
  const p = pending.get(site)
  if (!p) {
    return { ok: false, error: 'No verified login to save — please verify first.' }
  }
  if (!encryptionAvailable()) {
    return {
      ok: false,
      error:
        'Secure credential storage is unavailable on this system, so the ' +
        'account cannot be saved safely.',
    }
  }
  // Reset tier on lewdcorner save: the old tier was computed against the
  // expired session. A fresh scrape with the new cookies runs below.
  const existingSecret = readSecret(store[site])
  const prevTier = site === 'lewdcorner' ? null : (existingSecret && existingSecret.tier ? existingSecret.tier : null)
  const prevCheckedAt = site === 'lewdcorner' ? null : (existingSecret && existingSecret.tierCheckedAt ? existingSecret.tierCheckedAt : null)

  store[site] = {
    username: p.username,
    method: p.method,
    secretEnc: encrypt(JSON.stringify({
      password: p.password,
      cookies: p.cookies,
      tier: prevTier,
      tierCheckedAt: prevCheckedAt,
    })),
    updatedAt: Date.now(),
  }
  persist()
  rebuildCookieCache()
  pending.delete(site)

  // Background tier check — don't block the caller. Force it: the user just
  // (re-)connected, so a cached tier would be stale and they expect the gate to
  // reflect the account right now.
  if (site === 'lewdcorner') {
    verifyLcTier({ force: true }).catch((err) =>
      console.warn(`accountStore: post-commit tier check failed for ${site}:`, err.message),
    )
  }

  return { ok: true }
}

function removeAccount(site) {
  if (store[site]) {
    delete store[site]
    persist()
    rebuildCookieCache('account-removed')
  }
  cookieHeaderCache[site] = ''
  emitGamesPlusAccessIfChanged('account-removed')
  return { ok: true }
}

// Seamless refresh: verify the stored cookies are still live and, if not,
// re-login with the stored password and update the cache/disk. Safe to call
// before scans or on startup. Returns true if a usable session exists after.
async function ensureFreshCookies(site) {
  const entry = store[site]
  if (!entry) return false
  const secret = readSecret(entry)
  if (!secret) return false

  if (Array.isArray(secret.cookies) && (await checkCookiesLive(site, secret.cookies))) {
    return true
  }
  // Cookie expired. Browser-added accounts have no stored password, so they
  // can't be refreshed headlessly — the user must re-authenticate via the
  // browser login. Signal "not fresh" so the UI can prompt.
  if (!secret.password) {
    console.warn(`accountStore: ${site} session expired and has no stored password to refresh.`)
    return false
  }
  // Password account — re-login with the stored credentials.
  try {
    const cookies = await login(site, entry.username, secret.password)
    // Re-read the live entry: a concurrent verifyLcTier may have updated it
    // while we were re-logging in.
    const liveEntry = store[site]
    if (!liveEntry) return false
    const liveSecret = readSecret(liveEntry)
    if (!liveSecret) return false
    // Reset the tier on lewdcorner re-login: it was computed against the
    // expired cookies that just failed. Other sites keep their stored tier.
    const resetTier = site === 'lewdcorner'
    store[site] = {
      username: liveEntry.username,
      secretEnc: encrypt(JSON.stringify({
        password: liveSecret.password || null,
        cookies,
        tier: resetTier ? null : (liveSecret.tier || null),
        tierCheckedAt: resetTier ? null : (liveSecret.tierCheckedAt || null),
      })),
      updatedAt: Date.now(),
    }
    persist()
    rebuildCookieCache()
    return true
  } catch (err) {
    // Temporary comment this out since it will be now the norm
    // console.warn(`accountStore: ${site} re-login failed (${err.message || err}); continuing on stored cookies.`)
    return false
  }
}

async function refreshAllAccounts() {
  for (const site of Object.keys(store)) {
    if (SITES[site]) await ensureFreshCookies(site)
  }
}

function lcTierRecheckMs() {
  const recheckDays = Number(lcConfig?.lcTierRecheckDays)
  return (Number.isFinite(recheckDays) ? recheckDays : 30) * 24 * 60 * 60 * 1000
}

// ── LewdCorner API key ────────────────────────────────────────────────────────

// v1/me at most hourly outside a forced check (verifyLcApiAccess), and never
// before LewdCorner's Retry-After has run out.
const LC_API_RECHECK_MS = 60 * 60 * 1000
let lcApiRetryAt = 0
let lcApiCheckInFlight = null

// What the settings card shows. Never includes the key itself.
function lcApiStatus() {
  const entry = store.lewdcornerApi
  if (!entry || !lcApiKeyCache) return { hasKey: false, keysPage: lcApi.API_KEYS_PAGE }
  return {
    hasKey: true,
    keysPage: lcApi.API_KEYS_PAGE,
    username: entry.username || null,
    rank: entry.rank || null,
    canViewPlus: lcApiPlus,
    checkedAt: entry.checkedAt || null,
    error: entry.error || null,
  }
}

function persistLcApiEntry(fields) {
  store.lewdcornerApi = { ...(store.lewdcornerApi || {}), ...fields, updatedAt: Date.now() }
  persist()
}

// Checked against v1/me before it is stored, so a typo is reported at once
// instead of surfacing later as missing Games+ content.
async function setLcApiKey(apiKey) {
  if (!encryptionAvailable()) {
    return {
      ok: false,
      error:
        'Secure credential storage is unavailable on this system, so the API ' +
        'key cannot be saved safely. (On Linux this usually means no keyring is set up.)',
    }
  }
  const key = String(apiKey || '').trim()
  const result = await lcApi.fetchLcMe(key)
  if (!result.ok) return { ok: false, error: result.error }
  store.lewdcornerApi = {}
  persistLcApiEntry({
    keyEnc: encrypt(key),
    username: result.me.username,
    rank: result.me.rank,
    canViewPlus: result.me.canViewPlus,
    checkedAt: Date.now(),
    error: null,
  })
  lcApiKeyCache = key
  lcApiPlus = result.me.canViewPlus
  lcApiRetryAt = 0
  emitGamesPlusAccessIfChanged('tier-check')
  return { ok: true, status: lcApiStatus() }
}

// Clearing the key is a sign-out for whatever access it gave, so it reports
// like removing the account: open windows drop games+ art straight away.
function clearLcApiKey() {
  if (store.lewdcornerApi) {
    delete store.lewdcornerApi
    persist()
  }
  lcApiKeyCache = ''
  lcApiPlus = null
  lcApiRetryAt = 0
  emitGamesPlusAccessIfChanged('account-removed')
  return { ok: true, status: lcApiStatus() }
}

// A busy or unreachable API keeps the last answer; only a rejected key drops
// it, which hands the decision back to the logged-in tier check. Calls join
// one in flight, forced or not: two v1/me answers a second apart are the same.
function verifyLcApiAccess({ force = false } = {}) {
  if (lcApiCheckInFlight) return lcApiCheckInFlight
  const run = verifyLcApiAccessNow({ force })
    .finally(() => { if (lcApiCheckInFlight === run) lcApiCheckInFlight = null })
  lcApiCheckInFlight = run
  return run
}

async function verifyLcApiAccessNow({ force }) {
  const entry = store.lewdcornerApi
  if (!entry || !lcApiKeyCache) return { ok: false, error: 'No API key saved.' }
  if (Date.now() < lcApiRetryAt) return { ok: lcApiPlus !== null, fromCache: true }
  if (!force && lcApiPlus !== null && entry.checkedAt && Date.now() - entry.checkedAt < LC_API_RECHECK_MS) {
    return { ok: true, fromCache: true }
  }
  const keyAtStart = lcApiKeyCache
  const result = await lcApi.fetchLcMe(keyAtStart)
  // The key was cleared or replaced while the call ran; its answer is stale.
  if (!store.lewdcornerApi || lcApiKeyCache !== keyAtStart) return { ok: false, error: 'API key changed.' }
  if (result.ok) {
    lcApiPlus = result.me.canViewPlus
    persistLcApiEntry({
      username: result.me.username,
      rank: result.me.rank,
      canViewPlus: result.me.canViewPlus,
      checkedAt: Date.now(),
      error: null,
    })
  } else if (result.code === 'invalid_key') {
    lcApiPlus = null
    persistLcApiEntry({ canViewPlus: null, error: result.error })
  } else {
    if (result.code === 'rate_limited') lcApiRetryAt = Date.now() + result.retryAfterMs
    persistLcApiEntry({ error: result.error })
  }
  emitGamesPlusAccessIfChanged('tier-check')
  return result.ok ? { ok: true } : { ok: false, error: result.error }
}

// Sent on LewdCorner media requests only when there is no logged-in session:
// the cookie already authorizes them, and whether LewdCorner counts a keyed
// image request against the key's hourly API limit is unknown. A key-only
// setup has nothing else to offer the image host.
function getLcApiAuthHeaderForUrl(url) {
  if (!lcApiKeyCache || lcApiPlus === null) return ''
  if (siteForUrl(url) !== 'lewdcorner' || !/^https:/i.test(String(url))) return ''
  if (cookieHeaderCache.lewdcorner) return ''
  return `Bearer ${lcApiKeyCache}`
}

// Scrape the user's LewdCorner tier (homepage banner → rank-card → thread
// probe pipeline) and persist the result in the encrypted blob. Safe to call
// on startup or on re-link. Only operates on the LewdCorner stored account
// with valid cookies. Returns { ok, tier?, fromCache?, error? }.
//
// Unless `{ force: true }` is passed, the network scrape is skipped when the
// cached tier is still fresh (checked within lcTierRecheckDays). This bounds
// shop-page traffic to at most one scrape per window no matter how often the
// client is opened; re-linking the account passes force so a reconnect always
// re-scrapes immediately.
// Non-forced checks join whatever scrape is already running. Startup chains
// one after the cookie refresh, a new login forces one, and the games+ access
// listener asks for one after a re-login; without this they ran side by side
// and scraped LewdCorner two or three times for one answer. A forced check
// always starts its own scrape and becomes the one others join.
let lcTierCheckInFlight = null
function verifyLcTier({ force = false } = {}) {
  if (lcTierCheckInFlight && !force) return lcTierCheckInFlight
  const run = verifyLcTierNow({ force })
    .finally(() => { if (lcTierCheckInFlight === run) lcTierCheckInFlight = null })
  lcTierCheckInFlight = run
  return run
}

async function verifyLcTierNow({ force = false } = {}) {
  // An API key answers without scraping anything; the scrape below is only
  // for logins without a key, or a key LewdCorner has stopped accepting.
  if (store.lewdcornerApi) {
    await verifyLcApiAccess({ force })
    if (lcApiPlus !== null) return { ok: true, tier: getLcUserTier(), fromApi: true }
  }

  const entry = store.lewdcorner
  if (!entry) return { ok: false, error: 'No account configured.' }

  const secret = readSecret(entry)
  if (!secret || !Array.isArray(secret.cookies) || secret.cookies.length === 0) {
    return { ok: false, error: 'No valid cookies — please re-authenticate.' }
  }

  // A set tier is trusted for lcTierRecheckDays (default 30d) from when it was
  // last checked; once it goes stale the next non-forced check re-scrapes.
  // Re-login still nulls the tier (commitAccount / ensureFreshCookies) so a
  // fresh session is never shown a tier computed against an expired one.
  if (!force && secret.tier && secret.tierCheckedAt && Date.now() - secret.tierCheckedAt < lcTierRecheckMs()) {
    return { ok: true, tier: secret.tier, fromCache: true }
  }

  const { tier: lcTier } = await scrapeLcUserTier(secret.cookies, lcConfig)
  if (lcTier === null) {
    return { ok: false, error: 'Tier check inconclusive.' }
  }

  // Update the in-memory cache.
  lcTierCache = lcTier
  emitGamesPlusAccessIfChanged('tier-check')

  // Re-read the live entry before persisting. verifyLcTier can run concurrently
  // with ensureFreshCookies / removeAccount (main.js launches both at startup
  // unawaited), so the snapshot taken above may be stale. Merge only the tier
  // into the *current* entry; never write back the pre-await cookies (which
  // would log a just-refreshed user out) or resurrect a removed account.
  const liveEntry = store.lewdcorner
  if (!liveEntry) return { ok: false, error: 'Account removed during tier check.' }
  const liveSecret = readSecret(liveEntry)
  if (!liveSecret) return { ok: false, error: 'Credentials lost during tier check.' }

  store.lewdcorner = {
    username: liveEntry.username,
    method: liveEntry.method,
    secretEnc: encrypt(JSON.stringify({
      password: liveSecret.password || null,
      cookies: liveSecret.cookies,
      tier: lcTier,
      tierCheckedAt: Date.now(),
    })),
    updatedAt: liveEntry.updatedAt,
  }
  persist()
  rebuildCookieCache('tier-check')

  return { ok: true, tier: lcTier }
}

module.exports = {
  init,
  listAccounts,
  verifyAccount,
  verifyAccountBrowser,
  commitAccount,
  removeAccount,
  getCookieHeaderForUrl,
  refererForUrl,
  getLcUserTier,
  setGamesPlusEnabled,
  hasGamesPlusAccess,
  onGamesPlusAccessChange,
  ensureFreshCookies,
  refreshAllAccounts,
  verifyLcTier,
  siteForUrl,
  lcApiStatus,
  setLcApiKey,
  clearLcApiKey,
  verifyLcApiAccess,
  getLcApiAuthHeaderForUrl,
}
