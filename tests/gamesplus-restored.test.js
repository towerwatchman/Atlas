import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

// Games+ (non-Free LewdCorner) titles are gated by the signed-in account tier
// only: the catalog hides them from non-VIP accounts and lcLinks refuses their
// links to non-VIP accounts. A second, account-independent block that stripped
// their media, links and catalog rows even for a verified Plus account was
// removed again, so these pin that LC media for a games+ title is served.

const dbIndex = require('../electron/db/index.js')
const dbMedia = require('../electron/db/media.js')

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

beforeEach(() => {
  dbIndex.initializeDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-gamesplus-restored-')))
})

describe('games+ LewdCorner media', () => {
  it('serves banner and previews for a games+ title like any other title', async () => {
    await seedTitle({
      recordId: 1, lcId: 11, tier: 'VIP',
      banner: 'https://lc.example/vip.jpg',
      screens: 'https://lc.example/vip-1.jpg,https://lc.example/vip-trailer.mp4',
    })

    expect(await dbMedia.getRemoteBannerUrl(1)).toBe('https://lc.example/vip.jpg')
    expect(await dbMedia.getRemotePreviewUrls(1)).toContain('https://lc.example/vip-1.jpg')
    const browse = await dbMedia.getBrowsePreviewUrls({ lcId: 11 })
    expect(browse).toContain('https://lc.example/vip-1.jpg')
    expect(browse).toContain('https://lc.example/vip-trailer.mp4')
  })
})

describe('games+ catalog gate', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

  it('is decided by the account tier alone, with no settings-driven second guard', () => {
    for (const rel of ['electron/db/catalogIndex.js', 'electron/db/versions.js']) {
      const src = read(rel)
      expect(src).toMatch(/getLcUserTier\(\) !== 'VIP'/)
      expect(src).not.toMatch(/GamesPlusCatalogGuard/)
    }
    expect(read('electron/config/configSchema.js')).not.toMatch(/blockGamesPlusFromCatalog/)
  })
})
