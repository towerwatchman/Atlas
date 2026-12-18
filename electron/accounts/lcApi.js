'use strict'

// LewdCorner's member API (lewdcorner.com/lu-api). Atlas uses it for one thing
// today: asking `v1/me` whether the key's account can see Plus content. That
// single call replaces the shop-page / rank-card scrape (xenforoAuth
// scrapeLcUserTier), which costs several page loads and guesses from the rank
// name. The rank name cannot answer the question anyway: Plus can be bought
// with forum points, so a "Lewd Member" can have it.
//
// Every key is rate limited per account (60/h for Registered up to 10,000/h), so
// callers cache the answer; nothing here retries on its own.

const axios = require('axios')
// Carries the project URL so a site operator seeing this traffic can find out
// what it is. Derived from package.json's publish config (see config/appRepo.js)
// rather than written out, so it follows the repo when the project changes hands.
const { userAgent: ATLAS_USER_AGENT } = require('../config/appRepo')

const API_BASE = 'https://lewdcorner.com/lu-api/v1'
// Where a member creates a key. The settings page links here when none is saved.
const API_KEYS_PAGE = 'https://lewdcorner.com/latest-updates/api-keys'
// LewdCorner's best practices ask for a descriptive User-Agent so staff can
// tell tools apart. Same string as Atlas's other requests (imageUtils.js).
const USER_AGENT = ATLAS_USER_AGENT

// Loose on purpose: keys look like `lu6.10.<hex>` today, but rejecting a key
// LewdCorner would accept because its format changed is worse than one wasted
// call. This only stops pasted whitespace, URLs and other obvious mistakes
// before they are sent anywhere.
const looksLikeLcApiKey = (key) => /^[A-Za-z0-9._-]{16,200}$/.test(String(key || ''))

// Retry-After is seconds (or an HTTP date). Clamped so a bad header cannot
// lock the check out for days or retry in a tight loop.
const retryAfterMs = (value) => {
  const seconds = Number(value)
  let ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
  if (!Number.isFinite(ms) || ms <= 0) ms = 60 * 1000
  return Math.min(Math.max(ms, 1000), 60 * 60 * 1000)
}

// Returns { ok: true, me } or { ok: false, code, error, retryAfterMs? }.
// The codes let the caller tell "this key is dead" (forget the answer it gave)
// from "LewdCorner is busy or unreachable" (keep the last answer).
async function fetchLcMe(apiKey, { http = axios } = {}) {
  const key = String(apiKey || '').trim()
  if (!looksLikeLcApiKey(key)) {
    return { ok: false, code: 'invalid_key', error: 'That does not look like a LewdCorner API key.' }
  }
  let response
  try {
    response = await http.get(`${API_BASE}/me`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': USER_AGENT },
      timeout: 15000,
      // Status handling is ours: a 401 is an answer, not an exception.
      validateStatus: () => true,
    })
  } catch (err) {
    return { ok: false, code: 'network', error: `Could not reach LewdCorner: ${err.message || err}` }
  }
  const status = Number(response?.status)
  // Both mean this key gets no answers; the docs split them like this.
  if (status === 401) {
    return { ok: false, code: 'invalid_key', error: 'LewdCorner rejected this API key. It may have been revoked.' }
  }
  if (status === 403) {
    return {
      ok: false,
      code: 'invalid_key',
      error: 'LewdCorner refused API access for this account: its rank has no API access, or access was suspended.',
    }
  }
  if (status === 429) {
    const header = response?.headers?.['retry-after']
    return {
      ok: false,
      code: 'rate_limited',
      error: 'LewdCorner API rate limit reached. Atlas will try again later.',
      retryAfterMs: retryAfterMs(header),
    }
  }
  const me = response?.data
  if (status !== 200 || !me || typeof me !== 'object' || typeof me.can_view_plus !== 'boolean') {
    // A Cloudflare challenge page also lands here (HTML, not JSON).
    return { ok: false, code: 'bad_response', error: `Unexpected answer from the LewdCorner API (HTTP ${status || '?'}).` }
  }
  return {
    ok: true,
    me: {
      username: typeof me.username === 'string' ? me.username : null,
      rank: typeof me.tier?.label === 'string' ? me.tier.label : null,
      canViewPlus: me.can_view_plus,
    },
  }
}

module.exports = { API_KEYS_PAGE, fetchLcMe, looksLikeLcApiKey }
