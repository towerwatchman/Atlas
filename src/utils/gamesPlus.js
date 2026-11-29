import gamesPlusShieldSvg from '../assets/images/gamesplus-shield.svg?raw'

// A data URL survives SafeImage's local-path rewrite and needs no network fetch.
export const gamesPlusShieldSrc = `data:image/svg+xml,${encodeURIComponent(gamesPlusShieldSvg)}`

// The content tier is stored as Free or Premium; anything else, including a
// missing tier on a linked title, is blocked like the catalog's NULL tier.
export const isGamesPlusGame = (game = {}) => {
  const hasLcId = Boolean(game.lc_id || game.lcId || game.lewdcorner_id || game.lewdCornerId)
  return (game.lewdcornerTier != null && game.lewdcornerTier !== 'Free')
    || (game.lewdcornerTier == null && hasLcId)
}

export const isLcPreviewUrl = (url) => /lewdcorner/i.test(String(url || ''))

// Atlas catalog links are not a content source. A mapped F95, Steam or GOG
// record keeps a games+ title out of the full block because another official
// source does not deem it games+.
export const hasNonLcSource = (game = {}) => Boolean(
  game.f95_id || game.f95Id || game.steam_appid || game.steam_id
  || game.steamId || game.gog_id || game.gogId || game.gog_appid,
)
