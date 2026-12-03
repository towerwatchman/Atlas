'use strict'

// Media side of the games+ gate.
//
// Games+ (non-Free LewdCorner) content is open only to a signed-in, verified
// Plus account with "Show Games+ content" on (accountStore.hasGamesPlusAccess).
// Browse and the LC link fetcher gate on that directly. Media needs more than
// per-query filtering, because LewdCorner art reaches the client by several
// roads: the renderer streams it straight from lewdcorner.com, the main
// process downloads it with axios, and earlier downloads sit on disk behind
// the atlas-media:// protocol. A filter missed on any one road would still put
// a games+ image on screen, so every road asks the same question here.
//
// The question is answered from an ALLOWLIST, not a blocklist: without games+
// access a LewdCorner-hosted URL is allowed only if the catalog lists it as
// art of an exactly-Free thread. A URL Atlas cannot place (stale catalog, new
// attachment, tier not scraped yet) is refused. Over-blocking a Free image is
// a missing picture; under-blocking is the thing users asked us never to do.
//
// Only LewdCorner-hosted media is gated. Art from F95, Steam, GOG or Atlas
// hosts for the same title is not games+ content and loads as usual.

const dbModule = require('./index')
const getDb = () => dbModule.db
// Called through the module, not destructured, so tests can swap the answer.
const accountStore = require('../accounts/accountStore')
const { getLewdCornerIDbyRecord } = require('./lewdcorner')

// Host check rather than a source label: a catalog row can carry LewdCorner
// art under another source (atlas_data copied an LC URL), and a redirect
// target on an LC subdomain is still LC.
const isLcMediaUrl = (url) => {
  const text = String(url || '').trim()
  if (!/^https?:\/\//i.test(text)) return false
  try {
    const host = new URL(text).hostname.toLowerCase()
    return host === 'lewdcorner.com' || host.endsWith('.lewdcorner.com')
  } catch {
    return /lewdcorner/i.test(text)
  }
}

// Same rule as the Browse SQL gate: only an exact 'Free' tier is open. A
// missing tier on a mapped thread is unknown, and unknown stays closed.
const isGamesPlusTier = (tier) => tier !== 'Free'

const hasAccess = () => accountStore.hasGamesPlusAccess()

// Same tolerant parse as db/media.js parsePreviewList: JSON array or CSV.
const parseUrlList = (value) => {
  const raw = String(value || '').trim()
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.map((item) => (typeof item === 'string' ? item : item?.url)).filter(Boolean)
    }
  } catch {}
  return raw.split(',').map((item) => item.trim()).filter(Boolean)
}

// Stored and requested forms of one URL differ only by trimming and percent
// encoding in practice; every form goes in the set and every form is looked up.
const urlKeys = (url) => {
  const text = String(url || '').trim()
  if (!text) return []
  const keys = new Set([text])
  try { keys.add(decodeURI(text)) } catch {}
  try { keys.add(encodeURI(decodeURI(text))) } catch {}
  return [...keys]
}

const dbAll = (sql, params = []) => new Promise((resolve, reject) => {
  getDb().all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])))
})

// ── Free allowlist ─────────────────────────────────────────────────────────────

// Rebuilt after a catalog update (invalidateLcMediaAllowlist) and at most
// every ALLOWLIST_MAX_AGE_MS otherwise, so a thread that moved to games+ is not
// served from a stale list for long.
const ALLOWLIST_MAX_AGE_MS = 10 * 60 * 1000
let freeLcUrls = null
let freeLcUrlsBuiltAt = 0
let freeLcUrlsBuilding = null

// Every LewdCorner-hosted URL the catalog ties to an exactly-Free thread:
// that thread's banner and screens, plus Atlas-side art of an atlas title whose
// LC threads are all Free. An atlas title with any non-Free LC thread
// contributes nothing, because its Atlas art may be that thread's art.
const buildFreeLcUrlSet = async () => {
  const set = new Set()
  const add = (url) => {
    if (!isLcMediaUrl(url)) return
    for (const key of urlKeys(url)) set.add(key)
  }
  const lcRows = await dbAll(
    `SELECT banner_url, screens FROM lewdcorner_data WHERE tier = 'Free'`,
  )
  for (const row of lcRows) {
    add(row.banner_url)
    parseUrlList(row.screens).forEach(add)
  }
  const freeAtlasIds = `
    SELECT atlas_id FROM lewdcorner_data
    WHERE atlas_id IS NOT NULL
    GROUP BY atlas_id
    HAVING SUM(CASE WHEN tier = 'Free' THEN 0 ELSE 1 END) = 0`
  const atlasRows = await dbAll(
    `SELECT banner, banner_wide, previews FROM atlas_data WHERE atlas_id IN (${freeAtlasIds})`,
  ).catch(() => [])
  for (const row of atlasRows) {
    add(row.banner)
    add(row.banner_wide)
    parseUrlList(row.previews).forEach(add)
  }
  const previewRows = await dbAll(
    `SELECT preview_url FROM atlas_previews WHERE atlas_id IN (${freeAtlasIds})`,
  ).catch(() => [])
  for (const row of previewRows) add(row.preview_url)
  return set
}

const getFreeLcUrlSet = async () => {
  const fresh = freeLcUrls && Date.now() - freeLcUrlsBuiltAt < ALLOWLIST_MAX_AGE_MS
  if (fresh) return freeLcUrls
  if (!freeLcUrlsBuilding) {
    freeLcUrlsBuilding = buildFreeLcUrlSet()
      .then((set) => {
        freeLcUrls = set
        freeLcUrlsBuiltAt = Date.now()
        return set
      })
      .finally(() => { freeLcUrlsBuilding = null })
  }
  return freeLcUrlsBuilding
}

// Catalog updates change tiers and URLs; the next check rebuilds the list.
const invalidateLcMediaAllowlist = () => {
  freeLcUrls = null
  freeLcUrlsBuiltAt = 0
}

// THE check for a remote URL, used by the network hook and every downloader.
// Never throws: a failure to build the allowlist refuses LC media.
const isLcMediaAllowed = async (url) => {
  if (!isLcMediaUrl(url)) return true
  if (hasAccess()) return true
  try {
    const set = await getFreeLcUrlSet()
    return urlKeys(url).some((key) => set.has(key))
  } catch (err) {
    console.warn('games+ gate: allowlist unavailable, refusing LewdCorner media:', err?.message)
    return false
  }
}

// For the axios downloaders: one line at the call site, and the refusal
// carries a code so per-asset loops can tell it from a network error.
const assertLcMediaAllowed = async (url) => {
  if (await isLcMediaAllowed(url)) return
  const error = new Error('Games+ media is not loaded without games+ access.')
  error.code = 'GAMES_PLUS_BLOCKED'
  throw error
}

// ── Per-title checks used by the media resolvers ───────────────────────────────

// For game rows that already carry lewdcornerTier (versions.js select fields),
// so the banner candidate chain can be filtered without another query.
const shouldWithholdLcMediaForRow = (game) => {
  if (!game || hasAccess()) return false
  const lcId = game.lc_id || game.lcId || game.lewdCornerId
  if (!lcId) return false
  return isGamesPlusTier(game.lewdcornerTier ?? null)
}

// Thread-tier lookup for the resolvers that only have an id. A failed lookup
// withholds: an error must not open what the gate keeps closed.
const lcThreadTier = (lcId) => new Promise((resolve, reject) => {
  getDb().get(`SELECT tier FROM lewdcorner_data WHERE lc_id = ?`, [lcId], (err, row) => {
    if (err) reject(err)
    else resolve(row ? row.tier ?? null : null)
  })
})

const shouldWithholdLcMediaForLcId = async (lcId) => {
  if (lcId == null || hasAccess()) return false
  try {
    return isGamesPlusTier(await lcThreadTier(lcId))
  } catch {
    return true
  }
}

const shouldWithholdLcMediaForRecord = async (recordId) => {
  if (hasAccess()) return false
  try {
    const lcId = await getLewdCornerIDbyRecord(recordId)
    if (lcId == null) return false
    return isGamesPlusTier(await lcThreadTier(lcId))
  } catch {
    return true
  }
}

// Strips LewdCorner URLs from the candidate chains applyMediaSources built, so
// the renderer never even tries them. Kept out of db/mediaSources.js, which
// stays free of electron and account state for the plain-node check scripts.
// Local banners are left to the atlas-media gate, which knows their origin.
const withholdLcMediaCandidates = (game) => {
  if (!shouldWithholdLcMediaForRow(game)) return game
  for (const [listKey, urlKey] of [
    ['banner_candidates', 'banner_url'],
    ['hero_candidates', 'hero_url'],
  ]) {
    if (!Array.isArray(game[listKey])) continue
    game[listKey] = game[listKey].filter((url) => !isLcMediaUrl(url))
    if (isLcMediaUrl(game[urlKey])) game[urlKey] = game[listKey][0] || null
  }
  if (isLcMediaUrl(game.lewdCornerBannerUrl)) game.lewdCornerBannerUrl = null
  return game
}

// Without access a games+ title is listed only when F95, Steam or GOG list it
// too (the Browse gate), and then it is that listing's title, not LewdCorner's:
// the LC thread link, tags, rating and dates go, so the detail page and the
// tag chips show nothing that came from the Plus thread. lc_id stays, because
// the lcLinks refusal and the update check key on it; lcWithheld tells the
// download dialog not to offer a LewdCorner tab it would only refuse.
const LC_DETAIL_FIELDS = [
  'lewdCornerSiteUrl', 'lewdcornerSiteUrl', 'lewdcornerTags', 'lewdcornerPrefixes',
  'lewdcornerRating', 'lewdcornerLikes', 'lewdcornerViews',
  'lewdcornerThreadUpdated', 'lewdcornerRegisterDate',
]
const withholdLcDetails = (game) => {
  if (!shouldWithholdLcMediaForRow(game)) return game
  for (const key of LC_DETAIL_FIELDS) if (key in game) game[key] = null
  for (const key of ['siteUrl', 'site_url']) if (isLcMediaUrl(game[key])) game[key] = null
  game.lcWithheld = true
  return game
}

// ── Local files (atlas-media://) ───────────────────────────────────────────────

// File names carry the source they were downloaded from (imageUtils
// buildBannerBaseName / buildPreviewBaseName / buildMediaAssetBaseName).
const isLcNamedFile = (fileName) =>
  /^(banner_lewdcorner|preview_lewdcorner_|lewdcorner_)/i.test(String(fileName || ''))

const recordIdFromAssetPath = (relPath) => {
  const match = String(relPath || '').replace(/\\/g, '/').match(/(?:^|\/)images\/(\d+)\//)
  return match ? Number(match[1]) : null
}

// A downloaded file is refused when it came from a LewdCorner URL that is not
// allowed now (its stored remote/original URL says so), or, with no stored
// URL, when it is named as LewdCorner art of a games+ record. Custom uploads
// have neither and always load. relPath is relative to the asset base, with
// either separator; both spellings are matched because Windows rows were
// written with backslashes.
const isLocalMediaAllowed = async (relPath) => {
  if (hasAccess()) return true
  const forward = String(relPath || '').replace(/\\/g, '/')
  const backward = forward.replace(/\//g, '\\')
  try {
    const rows = await dbAll(
      `SELECT remote_url AS url FROM banners WHERE path IN (?, ?)
       UNION ALL SELECT remote_url AS url FROM previews WHERE path IN (?, ?)
       UNION ALL SELECT original_url AS url FROM media_assets WHERE path IN (?, ?)`,
      [forward, backward, forward, backward, forward, backward],
    )
    for (const row of rows) {
      if (row.url && !(await isLcMediaAllowed(row.url))) return false
    }
    const fileName = forward.split('/').pop()
    if (isLcNamedFile(fileName)) {
      const recordId = recordIdFromAssetPath(forward)
      if (recordId != null && (await shouldWithholdLcMediaForRecord(recordId))) return false
    }
    return true
  } catch (err) {
    console.warn('games+ gate: local media check failed, refusing:', err?.message)
    return false
  }
}

module.exports = {
  isLcMediaUrl,
  isLcMediaAllowed,
  assertLcMediaAllowed,
  isLocalMediaAllowed,
  invalidateLcMediaAllowlist,
  shouldWithholdLcMediaForRow,
  withholdLcMediaCandidates,
  withholdLcDetails,
  shouldWithholdLcMediaForLcId,
  shouldWithholdLcMediaForRecord,
}
