// Frontend mirror of the external-id link logic. Kept in the renderer so the
// Mappings tab and the game-details page can render links even when a game
// object predates the backend's media-source enrichment.

import gogLogo from '../../assets/icons/gog_logo.svg'

export const parseExternalIds = (raw) => {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const ensureScheme = (value) => {
  const v = String(value || '').trim()
  if (!v) return null
  if (/^https?:\/\//i.test(v)) return v
  if (v.includes('.')) return `https://${v}`
  return null
}

// key in external_ids → { label, url builder }. Steam is special-cased as a
// real mapping elsewhere, but it's included here so the details page can link
// to the store page too.
const LINK_DEFS = {
  f95_id: { label: 'F95Zone', url: (v) => /^https?:\/\//i.test(String(v)) ? ensureScheme(v) : `https://f95zone.to/threads/${v}/` },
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
}

const ICONS = {
  f95_id: 'fas fa-link',
  steam_appid: 'fab fa-steam',
  steam_id: 'fab fa-steam',
  gog_id: 'fab fa-gg',
  gog_appid: 'fab fa-gg',
  lc_id: 'fas fa-link',
  lewdcorner_id: 'fas fa-link',
  lewdcorner_url: 'fas fa-link',
  patreon: 'fab fa-patreon',
  twitter: 'fab fa-x-twitter',
  subscribestar: 'fas fa-star',
  itch_url: 'fab fa-itch-io',
  itch: 'fab fa-itch-io',
  discord: 'fab fa-discord',
}

// Sources whose icon is a bundled image asset rather than a Font Awesome glyph.
// When a key is present here, links carry `iconImage` and consumers render an
// <img> instead of an <i className={icon}>.
const IMAGE_ICONS = {
  gog_id: gogLogo,
  gog_appid: gogLogo,
}

const prettifyKey = (key) =>
  String(key || '')
    .replace(/_(url|id|appid)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || key

// Returns ordered [{ key, label, value, url, icon }]. `url` may be null when no
// sensible link can be derived (caller can still show the raw value).
export const buildExternalLinks = (rawExternalIds) => {
  const ext = parseExternalIds(rawExternalIds)
  const links = []
  const seenUrls = new Set()
  // Coerce a value that is meant to be a list into an array: real array,
  // JSON-string array (e.g. '["1","2"]'), or comma-separated string.
  const coerceList = (val) => {
    if (Array.isArray(val)) return val
    const s = String(val ?? '').trim()
    if (!s) return []
    if (s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s)
        if (Array.isArray(parsed)) return parsed
      } catch { /* fall through to CSV */ }
    }
    if (s.includes(',')) return s.split(',')
    return [s]
  }
  const ARRAY_KEY_TO_SCALAR = {
    steam_appids: 'steam_appid',
    gog_ids: 'gog_id',
    itch: 'itch',
    custom: 'url',
  }
  // The DLC keys describe ids that steam_appids/gog_ids/itch ALREADY list, so
  // they must not produce links of their own -- left alone they rendered a
  // second "Steam Dlc Appids" row per DLC, and the parent map (an object)
  // rendered as a single "[object Object]" link.
  const DLC_ID_KEYS = { steam_dlc_appids: 'steam_appid', gog_dlc_ids: 'gog_id', itch_dlc: 'itch' }
  const dlcValues = new Set()
  for (const [listKey, scalarKey] of Object.entries(DLC_ID_KEYS)) {
    for (const item of coerceList(ext[listKey])) {
      const value = String(item ?? '').trim()
      if (value) dlcValues.add(`${scalarKey}:${value}`)
    }
  }

  // steam_dlc_parents is keyed by the PARENT's kind, then the parent's id:
  //   {"steam": {"1000": ["2001", "2002"]}}
  // Nested that way because a DLC may be parented across kinds -- a Steam DLC
  // tied to a GOG base game is legal. Flattened here to child -> parent so a
  // link can name its parent directly.
  const KIND_TO_SCALAR = { steam: 'steam_appid', gog: 'gog_id', itch: 'itch' }
  const dlcParents = new Map()
  for (const [listKey, scalarKey] of Object.entries(DLC_ID_KEYS)) {
    const groups = ext[`${listKey.replace(/_(appids|ids)$/, '')}_parents`]
      ?? ext[`${scalarKey.replace(/_(appid|id)$/, '')}_dlc_parents`]
    if (!groups || typeof groups !== 'object' || Array.isArray(groups)) continue
    for (const [parentKind, byParent] of Object.entries(groups)) {
      const parentScalar = KIND_TO_SCALAR[String(parentKind).toLowerCase()]
      // A parent on a source mapping (f95_zone, lewdcorner) is not one of these
      // links, so the DLC stays typed but shows as its own entry.
      if (!parentScalar || !byParent || typeof byParent !== 'object') continue
      for (const [parentValue, children] of Object.entries(byParent)) {
        for (const child of coerceList(children)) {
          const value = String(child ?? '').trim()
          if (value) dlcParents.set(`${scalarKey}:${value}`, `${parentScalar}:${String(parentValue).trim()}`)
        }
      }
    }
  }
  const dlcParentOf = (lower, value) => dlcParents.get(`${lower}:${value}`) ?? null
  const pushLink = (key, rawValue) => {
    const value = String(rawValue ?? '').trim()
    if (!value) return
    const lower = key.toLowerCase()
    // Website is the action button's field, not a row in the links list.
    if (lower === 'website' || lower === 'url') return
    const def = LINK_DEFS[lower]
    const url = def ? def.url(value) : ensureScheme(value)
    // De-dupe by resolved url so the array form and any scalar form of the same
    // id don't render twice.
    if (url && seenUrls.has(url)) return
    if (url) seenUrls.add(url)
    links.push({
      key,
      label: def ? def.label : prettifyKey(key),
      value,
      url,
      icon: ICONS[lower] || 'fas fa-link',
      iconImage: IMAGE_ICONS[lower] || null,
      // Typed by the admin on the server. An id absent from the DLC keys is a
      // game, which is also what a package predating them yields.
      isDlc: dlcValues.has(`${lower}:${value}`),
      parentValue: dlcParentOf(lower, value),
    })
  }
  // Array id fields (multiple Steam/GOG appids under one atlas, from admin
  // manual links) map each element to the corresponding scalar link def so we
  // emit one link per id rather than a single mangled "1,2,3" link.
  for (const [key, rawValue] of Object.entries(ext)) {
    const lower = key.toLowerCase()
    // Consumed above / below, not rendered as links in their own right.
    if (lower in DLC_ID_KEYS || lower.endsWith('_dlc_parents')) continue
    if (lower in ARRAY_KEY_TO_SCALAR) {
      const scalarKey = ARRAY_KEY_TO_SCALAR[lower]
      for (const item of coerceList(rawValue)) pushLink(scalarKey, item)
      continue
    }
    if (Array.isArray(rawValue)) {
      for (const item of rawValue) pushLink(lower, item)
      continue
    }
    pushLink(key, rawValue)
  }
  return links
}

// Folds a flat link list into parents each carrying their DLC:
//   [{ ...baseGameLink, dlc: [dlcLink, ...] }, ...]
//
// A DLC is nested under its parent when that parent is present in the same
// list. One that is not -- parented to a source mapping, to a link the admin
// later removed, or never parented at all -- stays a top-level entry rather
// than disappearing, because dropping it would hide a real store page.
//
// Order is preserved: parents keep their position in the original list, and a
// promoted orphan DLC keeps its own. Nothing is duplicated -- a link appears
// either at the top level or under exactly one parent.
export const groupLinksByParent = (links = []) => {
  const byKey = new Map()
  for (const link of links) {
    byKey.set(`${String(link.key || '').toLowerCase()}:${link.value}`, link)
  }
  const childrenOf = new Map()
  const nested = new Set()
  for (const link of links) {
    if (!link.isDlc || !link.parentValue) continue
    if (!byKey.has(link.parentValue)) continue
    if (!childrenOf.has(link.parentValue)) childrenOf.set(link.parentValue, [])
    childrenOf.get(link.parentValue).push(link)
    nested.add(link)
  }
  const out = []
  for (const link of links) {
    if (nested.has(link)) continue
    const key = `${String(link.key || '').toLowerCase()}:${link.value}`
    out.push({ ...link, dlc: childrenOf.get(key) || [] })
  }
  return out
}
