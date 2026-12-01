import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

// Games+ (non-Free LewdCorner) content is open only to a verified Plus account
// with Settings > Accounts "Show Games+ content" on (accountStore
// .hasGamesPlusAccess). Browse and the link fetcher already gate on it; these
// pin the media side: without access, LewdCorner art of a games+ thread is not
// streamed or downloaded, while art from other sources and Free threads is.

const dbIndex = require('../electron/db/index.js')
const dbMedia = require('../electron/db/media.js')
const accountStore = require('../electron/accounts/accountStore.js')
const gate = require('../electron/db/gamesPlusGate.js')

const run = (sql, params = []) => new Promise((resolve, reject) => {
  dbIndex.db.run(sql, params, (err) => err ? reject(err) : resolve())
})

// One local record mapped to one LC thread of the given tier.
const seedTitle = async ({ recordId, lcId, tier, banner, screens }) => {
  await run(
    `INSERT OR REPLACE INTO games (record_id, title, creator, engine) VALUES (?, ?, ?, ?)`,
    [recordId, `Game ${recordId}`, 'Creator', 'Engine'],
  )
  await run(
    `INSERT OR REPLACE INTO lewdcorner_data (lc_id, tier, banner_url, screens) VALUES (?, ?, ?, ?)`,
    [lcId, tier, banner, screens],
  )
  await run(`INSERT INTO lewdcorner_mappings (record_id, lc_id) VALUES (?, ?)`, [recordId, lcId])
  await run(`INSERT INTO atlas_mappings (record_id, atlas_id) VALUES (?, ?)`, [recordId, lcId])
  await run(`UPDATE lewdcorner_data SET atlas_id = ? WHERE lc_id = ?`, [lcId, lcId])
}

const seedGamesPlusAndFree = async () => {
  await seedTitle({
    recordId: 1, lcId: 11, tier: 'VIP',
    banner: 'https://lewdcorner.com/vip.jpg',
    screens: 'https://lewdcorner.com/vip-1.jpg,https://lewdcorner.com/vip-trailer.mp4',
  })
  await seedTitle({
    recordId: 2, lcId: 12, tier: 'Free',
    banner: 'https://lewdcorner.com/free.jpg',
    screens: 'https://lewdcorner.com/free-1.jpg',
  })
}

let access = true
beforeEach(() => {
  dbIndex.initializeDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-gamesplus-access-')))
  access = true
  vi.spyOn(accountStore, 'hasGamesPlusAccess').mockImplementation(() => access)
})
afterEach(() => vi.restoreAllMocks())

describe('remote LewdCorner media', () => {
  it('is served for a games+ title when the user has games+ access', async () => {
    await seedGamesPlusAndFree()
    expect(await dbMedia.getRemoteBannerUrl(1)).toBe('https://lewdcorner.com/vip.jpg')
    expect(await dbMedia.getRemotePreviewUrls(1)).toContain('https://lewdcorner.com/vip-1.jpg')
    const browse = await dbMedia.getBrowsePreviewUrls({ lcId: 11 })
    expect(browse).toContain('https://lewdcorner.com/vip-1.jpg')
    expect(browse).toContain('https://lewdcorner.com/vip-trailer.mp4')
  })

  it('is withheld for a games+ title without access, but not for a Free one', async () => {
    access = false
    await seedGamesPlusAndFree()
    expect(await dbMedia.getRemoteBannerUrl(1)).toBe('')
    expect(await dbMedia.getRemotePreviewUrls(1)).toEqual([])
    expect(await dbMedia.getBrowsePreviewUrls({ lcId: 11 })).toEqual([])

    expect(await dbMedia.getRemoteBannerUrl(2)).toBe('https://lewdcorner.com/free.jpg')
    expect(await dbMedia.getRemotePreviewUrls(2)).toContain('https://lewdcorner.com/free-1.jpg')
  })

  it('keeps art from other sources for a games+ title without access', async () => {
    access = false
    await seedGamesPlusAndFree()
    await run(
      `INSERT INTO f95_zone_data (f95_id, atlas_id, banner_url, screens) VALUES (?, ?, ?, ?)`,
      [11, 11, 'https://f95.example/banner.jpg', 'https://f95.example/1.jpg'],
    )
    expect(await dbMedia.getRemoteBannerUrl(1)).toBe('https://f95.example/banner.jpg')
    const previews = await dbMedia.getRemotePreviewUrls(1)
    expect(previews).toContain('https://f95.example/1.jpg')
    expect(previews.some((url) => url.includes('lewdcorner'))).toBe(false)
  })
})

describe('banner candidate chain', () => {
  const row = (tier) => ({
    lc_id: 11,
    lewdcornerTier: tier,
    banner_url: 'https://lewdcorner.com/vip.jpg',
    banner_candidates: ['https://lewdcorner.com/vip.jpg', 'https://f95.example/banner.jpg'],
    hero_url: 'https://lewdcorner.com/vip.jpg',
    hero_candidates: ['https://lewdcorner.com/vip.jpg'],
  })

  it('drops LewdCorner candidates of a games+ row without access', () => {
    access = false
    const game = gate.withholdLcMediaCandidates(row('VIP'))
    expect(game.banner_candidates).toEqual(['https://f95.example/banner.jpg'])
    expect(game.banner_url).toBe('https://f95.example/banner.jpg')
    expect(game.hero_candidates).toEqual([])
    expect(game.hero_url).toBeNull()
  })

  it('leaves the chain alone with access, or for a Free row', () => {
    expect(gate.withholdLcMediaCandidates(row('VIP')).banner_url).toBe('https://lewdcorner.com/vip.jpg')
    access = false
    expect(gate.withholdLcMediaCandidates(row('Free')).banner_url).toBe('https://lewdcorner.com/vip.jpg')
  })
})

describe('accountStore.hasGamesPlusAccess', () => {
  it('needs a Plus tier, so the setting alone never opens games+', () => {
    vi.restoreAllMocks()
    accountStore.setGamesPlusEnabled(true)
    // No account was loaded in this test, so the tier is unknown.
    expect(accountStore.getLcUserTier()).toBeNull()
    expect(accountStore.hasGamesPlusAccess()).toBe(false)
  })
})

describe('Browse gate', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

  it('uses the combined access check in both catalog paths', () => {
    for (const rel of ['electron/db/catalogIndex.js', 'electron/db/versions.js']) {
      expect(read(rel)).toMatch(/if \(!hasGamesPlusAccess\(\)\) \{/)
    }
  })

  it('defaults "Show Games+ content" to on', () => {
    const { buildDefaultConfig } = require('../electron/config/configSchema.js')
    expect(buildDefaultConfig('').LewdCorner.showGamesPlus).toBe(true)
  })
})
