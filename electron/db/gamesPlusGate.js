'use strict'

// Media side of the games+ gate. Browse and the LC link fetcher already hide
// games+ (non-Free LewdCorner) threads from anyone without access; this keeps
// the art of such a thread from being streamed or downloaded anyway, which
// happened for library titles mapped to one. LewdCorner media is requested
// straight from lewdcorner.com with the user's cookie, so without this Atlas
// would keep hitting games+ attachments on behalf of accounts that cannot open
// the thread itself.
//
// Only LewdCorner-hosted media is withheld. Art from F95, Steam, GOG or Atlas
// for the same title is not games+ content and still shows.

const dbModule = require('./index')
const getDb = () => dbModule.db
// Called through the module, not destructured, so tests can swap the answer.
const accountStore = require('../accounts/accountStore')
const { getLewdCornerIDbyRecord } = require('./lewdcorner')

// Host check rather than the source label: a catalog row can point at
// LewdCorner art under another source (e.g. atlas_data copied an LC URL).
const isLcMediaUrl = (url) => /lewdcorner/i.test(String(url || ''))

// Same rule as the Browse SQL gate: only an exact 'Free' tier is open. A
// missing tier on a mapped thread is unknown, and unknown stays closed.
const isGamesPlusTier = (tier) => tier !== 'Free'

// For game rows that already carry lewdcornerTier (versions.js select fields),
// so the banner candidate chain can be filtered without another query.
const shouldWithholdLcMediaForRow = (game) => {
  if (!game || accountStore.hasGamesPlusAccess()) return false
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
  if (lcId == null || accountStore.hasGamesPlusAccess()) return false
  try {
    return isGamesPlusTier(await lcThreadTier(lcId))
  } catch {
    return true
  }
}

const shouldWithholdLcMediaForRecord = async (recordId) => {
  if (accountStore.hasGamesPlusAccess()) return false
  try {
    const lcId = await getLewdCornerIDbyRecord(recordId)
    if (lcId == null) return false
    return isGamesPlusTier(await lcThreadTier(lcId))
  } catch {
    return true
  }
}

// Strips LewdCorner URLs from the candidate chains applyMediaSources built, so
// the renderer never tries them. Kept out of db/mediaSources.js, which stays
// free of electron and account state for the plain-node check scripts. A
// local (downloaded or custom) banner is not a request and is left alone.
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

module.exports = {
  isLcMediaUrl,
  shouldWithholdLcMediaForRow,
  withholdLcMediaCandidates,
  shouldWithholdLcMediaForLcId,
  shouldWithholdLcMediaForRecord,
}
