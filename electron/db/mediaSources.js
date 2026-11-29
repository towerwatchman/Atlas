'use strict'

// Centralized logic for the configurable "metadata sources" feature.
//
// A user can order the metadata sources (f95, steam, …) in Settings → Metadata.
// That order decides which source supplies the streamed banner image, and — for
// steam — which library_hero / logo images decorate the game-details page.
//
// This module is intentionally dependency-free so it can be required from both
// the db layer and the ipc layer without circular-require headaches.

// Initial order used before a user has saved Metadata source settings.
const DEFAULT_SOURCE_ORDER = ['f95', 'lewdcorner', 'steam', 'gog']

// Steam serves the same per-app art from two different systems:
//
//   1. store_item_assets/steam/apps/{appid}/{HASH}/header_2x.jpg?t=...
//      Higher-res, but the {HASH} + ?t cache-buster only come from Steam's
//      store API — they CANNOT be built from the app id alone.
//   2. store_item_assets/steam/apps/{appid}/{file}
//      Stable, unhashed, buildable from just the app id. Slightly lower res.
//
// We build URLs from system (2) since the app id is all we're guaranteed to
// have. When a real Steam scan exists, the API-sourced header/library_hero URLs
// stored on steam_data are preferred because they may include the hashed,
// higher-res variants.
const STEAM_LIBRARY_CDN = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps'

const steamAsset = (appid, file) =>
  appid ? `${STEAM_LIBRARY_CDN}/${appid}/${file}` : null

const isResolvedSteamAssetUrl = (url) => {
  const value = String(url || '')
  return value && !/\$\{?FILENAME\}?|\$\{?filename\}?/i.test(value)
}

const resolvedSteamAsset = (url) => isResolvedSteamAssetUrl(url) ? url : null

// Resolve the three details-page images for an app, preferring any URLs already
// captured from the Steam store API on the game row.
const steamImages = (appid, game = {}) => ({
  // Wide store capsule — used as the library/grid banner. Prefer the API header
  // (steam_data.header) which is the exact image Steam serves, then fall back to
  // the unhashed library-CDN header.
  banner: resolvedSteamAsset(game && game.steam_header) || steamAsset(appid, 'header.jpg'),
  // Tall key-art behind the details-page header. Prefer the exact API URL.
  hero: resolvedSteamAsset(game && game.steam_library_hero) || steamAsset(appid, 'library_hero.jpg'),
  // Transparent title treatment shown bottom-left. steam_data.logo now holds the
  // genuine transparent logo (resolved via the keyless GetItems endpoint); fall
  // back to the buildable convention URL only if it's missing.
  logo: resolvedSteamAsset(game && game.steam_logo) || steamAsset(appid, 'logo.png'),
})

// Longest hex run (>= 16 chars) in a value, lowercased, or ''. Steam, F95 and
// most CDN hosts embed the file's content hash in the name, so this is the
// cheapest cross-host "same picture" test without downloading bytes.
const longestHexToken = (value) => {
  const runs = String(value || '').match(/[0-9a-f]{16,}/gi)
  if (!runs || runs.length === 0) return ''
  return [...runs].sort((a, b) => b.length - a.length)[0].toLowerCase()
}

// Content key for a Steam asset URL: its embedded hash, e.g.
//   .../apps/1091500/ss_0002f18563d313bdd1d82c725d411408ebf762b0.1920x1080.jpg?t=...
//   -> 0002f18563d313bdd1d82c725d411408ebf762b0
const steamImageContentKey = (url) => {
  const s = String(url || '')
  if (!s) return ''
  const path = s.split(/[?#]/)[0]
  return longestHexToken(path) || path.split('/').filter(Boolean).slice(-2).join('/').toLowerCase()
}

// external_ids is stored as a JSON object string, e.g.
//   {"patreon":"DrPinkCake","steam_appid":"1126320","twitter":"DrPinkCake"}
const parseExternalIds = (raw) => {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

// The steam app id can come from a real steam_mapping (game.steam_id) or, when
// no mapping exists yet, from the external_ids blob.
const resolveSteamAppId = (game = {}, externalIds = null) => {
  const ext = externalIds || parseExternalIds(game.external_ids)
  const candidate =
    game.steam_id || game.steam_appid || ext.steam_appid || ext.steam_id || null
  if (candidate === null || candidate === undefined || candidate === '') return null
  return String(candidate)
}

// GOG product id: from a real gog_mapping (game.gog_id) or the external_ids blob.
const resolveGogId = (game = {}, externalIds = null) => {
  const ext = externalIds || parseExternalIds(game.external_ids)
  const candidate =
    game.gog_id || game.gog_appid || ext.gog_id || ext.gog_appid || null
  if (candidate === null || candidate === undefined || candidate === '') return null
  return String(candidate)
}

// Best-fit GOG images. GOG has no hero/logo split like Steam, so we map:
//   library_hero (gog_data.library_hero <- API background) -> hero
//   header       (gog_data.header <- logo|background)      -> banner
//   logo         (gog_data.logo)                           -> logo
// All URLs are already concrete https (resolved at scan time by gogscanner),
// so unlike Steam there is no buildable convention fallback from the id alone.
const gogImages = (game = {}) => ({
  banner: (game && game.gog_header) || null,
  hero: (game && game.gog_library_hero) || (game && game.gog_header) || null,
  logo: (game && game.gog_logo) || null,
})

// Accepts either a comma string ("f95,steam") or an array and returns exactly
// the enabled source order. Only a missing value falls back to the initial
// default; an explicitly empty saved value means "no sources enabled".
const normalizeSourceOrder = (raw) => {
  if (raw === undefined || raw === null) return [...DEFAULT_SOURCE_ORDER]
  let order = []
  if (Array.isArray(raw)) order = raw
  else if (typeof raw === 'string') order = raw.split(',')
  order = order.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)

  const seen = new Set()
  const normalized = []
  for (const source of order) {
    if (!source || seen.has(source)) continue
    seen.add(source)
    normalized.push(source)
  }
  return normalized
}

// De-duplicates a list of urls while preserving order.
const dedupe = (list) => {
  const seen = new Set()
  const out = []
  for (const url of list) {
    if (!url || seen.has(url)) continue
    seen.add(url)
    out.push(url)
  }
  return out
}

// Per-source banner candidates, in fallback order. For steam this is
// [unhashed CDN header, then the API/hashed shared.fastly header].
const bannerCandidatesForSource = (source, game, appid) => {
  if (source === 'steam') {
    // Exact API header (hashed, guaranteed) first; buildable convention second.
    return [resolvedSteamAsset(game.steam_header), steamAsset(appid, 'header.jpg')]
  }
  if (source === 'gog') {
    // Concrete https urls resolved at scan time; header first, then hero.
    return [game.gog_header, game.gog_library_hero]
  }
  if (source === 'f95') {
    return [game.f95_banner]
  }
  if (source === 'lewdcorner') {
    return [game.lewdcorner_banner, game.lewdCornerBannerUrl]
  }
  if (source === 'atlas') {
    return [game.atlas_banner_wide, game.atlas_banner]
  }
  return []
}

// Walks the configured source order, concatenating each source's candidates so
// that if one source's image 404s the renderer can fall through to the next.
const bannerCandidatesForOrder = (game, order, appid) => {
  const out = []
  for (const source of order) out.push(...bannerCandidatesForSource(source, game, appid))
  return out
}

// Steam-only hero candidates: exact API library_hero first, convention second.
const steamHeroCandidates = (game, appid) => [
  resolvedSteamAsset(game.steam_library_hero),
  steamAsset(appid, 'library_hero.jpg'),
]

// Mutates `game` in place, attaching resolved media fields. Safe to call on any
// game row; it only pins custom/user banners. Downloaded source banners still
// participate in source ordering so Steam can beat a cached F95 banner.
//
// Produces ordered *candidate* lists so the renderer can fall back image-by-image:
//   game.banner_candidates / hero_candidates / logo_candidates
// game.banner_url / hero_url / logo_url remain set to the first candidate for
// any consumer that only wants a single url.
const applyMediaSources = (game, options = {}) => {
  if (!game) return game
  const order = normalizeSourceOrder(options.sourceOrder)
  const ext = parseExternalIds(game.external_ids)
  const appid = resolveSteamAppId(game, ext)
  const gogId = resolveGogId(game, ext)
  const steamEnabled = order.includes('steam')
  const gogEnabled = order.includes('gog')

  game.steam_appid = appid
  game.gog_id = game.gog_id || gogId

  // Banner: custom/user banners must win unconditionally. Downloaded source
  // banners pin their file too, but only when the caller confirmed the file is
  // really on disk (bannerFileExists) — rows pointing at a deleted file must
  // fall back to the source order instead of serving a permanent broken image.
  // With a present file, serving the download beats picking a remote source:
  // the user's storage setting already chose to keep that art locally.
  const bannerSource = game.banner_source
  const isCustomBanner = /banner_custom_/i.test(String(game.banner_url || ''))
  const isDownloadedSource = bannerSource === 'download' || bannerSource === 'download-animated'
  const isPinnedBanner = isCustomBanner || (isDownloadedSource && options.bannerFileExists === true)
  let bannerCandidates
  if (!isPinnedBanner) {
    bannerCandidates = bannerCandidatesForOrder(game, order, appid)
    // Keep the SQL-resolved url as a final fallback (covers source banners or
    // local files not represented in the per-source candidate set).
    if (game.banner_url) bannerCandidates.push(game.banner_url)
  } else {
    bannerCandidates = game.banner_url ? [game.banner_url] : []
  }
  bannerCandidates = dedupe(bannerCandidates)
  game.banner_candidates = bannerCandidates
  if (bannerCandidates.length) game.banner_url = bannerCandidates[0]

  // Hero (details page): steam key-art first when enabled, then fall through to
  // the banner chain so it still honours the source order (e.g. ends on f95).
  const gogImgs = gogEnabled && gogId ? gogImages(game) : {}
  const heroCandidates = dedupe([
    ...(steamEnabled && appid ? steamHeroCandidates(game, appid) : []),
    ...(gogImgs.hero ? [gogImgs.hero] : []),
    ...bannerCandidates,
  ])
  game.hero_candidates = heroCandidates
  game.hero_url = heroCandidates[0] || null

  // Logo (bottom-left, steam-only). Exact API transparent logo first, then the
  // buildable convention URL. No cross-source fallback — f95/atlas have no
  // equivalent; the renderer hides it and shows the title if it fails to load.
  //
  // Guard against legacy rows: older enrichment wrongly stored the portrait
  // capsule (library_600x900 / library_capsule) in the logo column. Reject any
  // capsule-shaped URL so a stale value falls through to the real logo.png
  // instead of rendering box art as the logo. Self-heals on next page load;
  // a Refresh Media rewrites the column permanently.
  const isCapsuleLike = (u) => /library_600x900|library_capsule/i.test(String(u || ''))
  const logoCandidates = steamEnabled && appid
    ? dedupe(
        [resolvedSteamAsset(game.steam_logo), steamAsset(appid, 'logo.png')]
          .filter(Boolean)
          .filter((u) => !isCapsuleLike(u)),
      )
    : (gogImgs.logo ? [gogImgs.logo] : [])
  game.logo_candidates = logoCandidates
  game.logo_url = logoCandidates[0] || null

  // Steam logo placement over the hero (pinned corner + size %). Only meaningful
  // when a steam logo is actually shown; parsed from the stored JSON blob.
  if (steamEnabled && game.logo_position) {
    try {
      game.logo_placement = typeof game.logo_position === 'string'
        ? JSON.parse(game.logo_position)
        : game.logo_position
    } catch {
      game.logo_placement = null
    }
  } else {
    game.logo_placement = game.logo_placement || null
  }

  return game
}

// ── External links (for the details page + mappings tab) ──────────────────────

const ensureScheme = (value) => {
  const v = String(value || '').trim()
  if (!v) return null
  if (/^https?:\/\//i.test(v)) return v
  if (v.includes('.')) return `https://${v}`
  return null
}

// Definition table: key in external_ids → display label + url builder. Designed
// to grow toward the ~10 planned sources; unknown keys fall through to a generic
// resolver below.
const EXTERNAL_LINK_DEFS = {
  steam_appid: { label: 'Steam', url: (v) => `https://store.steampowered.com/app/${v}` },
  steam_id: { label: 'Steam', url: (v) => `https://store.steampowered.com/app/${v}` },
  gog_id: { label: 'GOG', url: (v) => `https://www.gog.com/game/${v}` },
  gog_appid: { label: 'GOG', url: (v) => `https://www.gog.com/game/${v}` },
  lc_id: { label: 'LewdCorner', url: (v) => `https://lewdcorner.com/threads/${v}/` },
  lewdcorner_id: { label: 'LewdCorner', url: (v) => `https://lewdcorner.com/threads/${v}/` },
  lewdcorner_url: { label: 'LewdCorner', url: (v) => ensureScheme(v) },
  patreon: { label: 'Patreon', url: (v) => ensureScheme(v) || `https://www.patreon.com/${v}` },
  twitter: { label: 'Twitter / X', url: (v) => ensureScheme(v) || `https://twitter.com/${v}` },
  subscribestar: { label: 'SubscribeStar', url: (v) => ensureScheme(v) || `https://subscribestar.adult/${v}` },
  itch_url: { label: 'itch.io', url: (v) => ensureScheme(v) },
  itch: { label: 'itch.io', url: (v) => ensureScheme(v) },
  discord: { label: 'Discord', url: (v) => ensureScheme(v) || `https://discord.gg/${v}` },
  website: { label: 'Website', url: (v) => ensureScheme(v) },
  url: { label: 'Website', url: (v) => ensureScheme(v) },
}

const prettifyKey = (key) =>
  String(key || '')
    .replace(/_(url|id|appid)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || key

// Turns an external_ids object into an ordered list of
//   { key, label, value, url }
// entries. `url` is null when no sensible link can be built (the caller can
// still show the raw value as text).
const buildExternalLinks = (rawExternalIds) => {
  const ext = parseExternalIds(rawExternalIds)
  const links = []
  for (const [key, rawValue] of Object.entries(ext)) {
    const value = String(rawValue ?? '').trim()
    if (!value) continue
    const def = EXTERNAL_LINK_DEFS[key.toLowerCase()]
    const label = def ? def.label : prettifyKey(key)
    const url = def ? def.url(value) : ensureScheme(value)
    links.push({ key, label, value, url })
  }
  return links
}

// ── Preview ordering ──────────────────────────────────────────────────────────

// Canonical remote-URL → source label. Used by both the preview badge (via
// db/media, which re-exports it) and orderPreviewsBySource below, so the two
// never drift. Keep them pointing at this single helper.
const sourceFromRemoteUrl = (url) => {
  const u = String(url || '').toLowerCase()
  if (!/^https?:\/\//.test(u)) return null // local file path — leave in place
  if (u.includes('f95zone')) return 'f95'
  if (u.includes('lewdcorner')) return 'lewdcorner'
  if (u.includes('steamstatic') || u.includes('steamcdn') || u.includes('akamaihd') || u.includes('/steam/'))
    return 'steam'
  // YouTube embeds are GOG trailers (stored that way upstream), so bucket them as gog.
  if (u.includes('gog-statics') || u.includes('gog.com') || u.includes('youtube.com') || u.includes('youtu.be') || u.includes('ytimg.com'))
    return 'gog'
  return 'atlas'
}
const detectPreviewSource = (url) => sourceFromRemoteUrl(url)

// Twin key for preview dedupe (#301): pairs a saved file with its remote twin.
// A long hex token is a content hash, so it pairs across hosts. Without one
// there is nothing to pair on, so only Steam falls back to its appid-qualified path.
const previewTwinKey = (url) => {
  const hash = longestHexToken(String(url || '').split(/[?#]/)[0])
  if (hash) return hash
  if (sourceFromRemoteUrl(url) === 'steam') return steamImageContentKey(url) || null
  return null
}
// Fresh URLs with no stored twin. The install path feeds this the stored
// remote_url values and the fresh list, and downloads only what comes back.
// Raw equality first, then previewTwinKey where one exists: a host swap or a
// rotated query string still matches its stored twin. Callers pass non-custom
// URLs only. Custom rows store NULL remote_url and never reach this function.
const findNewRemoteUrls = (storedUrls, freshUrls) => {
  const known = new Set()
  for (const url of storedUrls || []) {
    known.add(String(url))
    const key = previewTwinKey(url)
    if (key) known.add(`twin:${key}`)
  }
  return (freshUrls || []).filter((url) => {
    if (known.has(String(url))) return false
    const key = previewTwinKey(url)
    if (key && known.has(`twin:${key}`)) return false
    return true
  })
}
// Stable-reorders only the remote (http) entries of a preview list by source
// priority, preserving the position of any local file paths.
const orderPreviewsBySource = (urls, rawOrder) => {
  if (!Array.isArray(urls) || urls.length < 2) return urls || []
  const order = normalizeSourceOrder(rawOrder)
  // Preview lists may be plain URL strings OR enriched objects ({ url, ... })
  // coming from getPreviews. Normalize to the URL for source detection so the
  // function re-sorts remote previews correctly regardless of shape.
  const asUrl = (entry) =>
    typeof entry === 'string' ? entry : (entry && entry.url) || ''
  const rankOf = (entry) => {
    const url = asUrl(entry)
    const src = detectPreviewSource(url)
    if (src === null) return null
    // Videos lead regardless of the source priority ordering.
    if (/\.(mp4|webm|m4v|mpd)(\?|#|$)/i.test(String(url || ''))) return -1
    const idx = order.indexOf(src)
    return idx === -1 ? order.length : idx
  }

  const remoteSlots = []
  urls.forEach((entry, i) => {
    if (rankOf(entry) !== null) remoteSlots.push(i)
  })
  if (remoteSlots.length < 2) return urls

  const sortedRemote = remoteSlots
    .map((i) => ({ entry: urls[i], rank: rankOf(urls[i]), i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((d) => d.entry)

  const result = [...urls]
  remoteSlots.forEach((slot, idx) => {
    result[slot] = sortedRemote[idx]
  })
  return result
}

module.exports = {
  DEFAULT_SOURCE_ORDER,
  parseExternalIds,
  resolveSteamAppId,
  resolveGogId,
  normalizeSourceOrder,
  steamImages,
  gogImages,
  applyMediaSources,
  buildExternalLinks,
  orderPreviewsBySource,
  sourceFromRemoteUrl,
  steamImageContentKey,
  previewTwinKey,
  findNewRemoteUrls,
}
