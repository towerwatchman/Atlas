import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import Module from 'module'

const dbIndex = require('../electron/db/index.js')
const { setManualMappings } = require('../electron/db/games.js')
const dbMedia = require('../electron/db/media.js')
const lcDb = require('../electron/db/lewdcorner.js')

const run = (sql, params = []) => new Promise((resolve, reject) => {
  dbIndex.db.run(sql, params, (err) => err ? reject(err) : resolve())
})

const getRow = (sql, params = []) => new Promise((resolve, reject) => {
  dbIndex.db.get(sql, params, (err, row) => err ? reject(err) : resolve(row || null))
})

const seedTitle = async ({ recordId, lcId, tier, banner = null, screens = null }) => {
  await run(
    `INSERT OR REPLACE INTO games (record_id, title, creator, engine) VALUES (?, ?, ?, ?)`,
    [recordId, `Game ${recordId}`, 'Creator', 'Engine'],
  )
  await run(
    `INSERT OR REPLACE INTO lewdcorner_data (lc_id, tier, banner_url, screens) VALUES (?, ?, ?, ?)`,
    [lcId, tier, banner, screens],
  )
  await run(`DELETE FROM lewdcorner_mappings WHERE record_id = ?`, [recordId])
  await run(`INSERT INTO lewdcorner_mappings (record_id, lc_id) VALUES (?, ?)`, [recordId, lcId])
  await run(`DELETE FROM atlas_mappings WHERE record_id = ?`, [recordId])
  await run(`INSERT INTO atlas_mappings (record_id, atlas_id) VALUES (?, ?)`, [recordId, lcId])
  await run(`UPDATE lewdcorner_data SET atlas_id = ? WHERE lc_id = ?`, [lcId, lcId])
}

beforeEach(() => {
  dbIndex.initializeDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-gamesplus-')))
})

describe('games+ tier helper', () => {
  it('treats VIP and NULL as games+, Free and missing rows as not', async () => {
    await run(`INSERT INTO lewdcorner_data (lc_id, tier) VALUES (1, 'Free'), (2, 'Premium'), (3, NULL)`)
    await run(
      `INSERT INTO games (record_id, title, creator, engine) VALUES (1, 'One', 'C', 'E'), (2, 'Two', 'C', 'E'), (3, 'Three', 'C', 'E')`,
    )
    await run(`INSERT INTO lewdcorner_mappings (record_id, lc_id) VALUES (1, 1), (2, 2), (3, 3)`)

    expect(await lcDb.isGamesPlusTitle(1)).toBe(false)
    expect(await lcDb.isGamesPlusTitle(2)).toBe(true)
    expect(await lcDb.isGamesPlusTitle(3)).toBe(true)
    expect(await lcDb.isGamesPlusTitle(99)).toBe(true)
    expect(await lcDb.isGamesPlusTitleByRecord(1)).toBe(false)
    expect(await lcDb.isGamesPlusTitleByRecord(2)).toBe(true)
    expect(await lcDb.isGamesPlusTitleByRecord(3)).toBe(true)
    expect(await lcDb.isGamesPlusTitleByRecord(99)).toBe(false)
  })
})

describe('remote media resolvers', () => {
  it('withholds banners, screens and trailers for games+, but not for Free', async () => {
    await seedTitle({
      recordId: 1, lcId: 11, tier: 'VIP',
      banner: 'https://lc.example/vip.jpg',
      screens: 'https://lc.example/vip-1.jpg,https://lc.example/vip-trailer.mp4',
    })
    await seedTitle({
      recordId: 2, lcId: 12, tier: 'Free',
      banner: 'https://lc.example/free.jpg',
      screens: 'https://lc.example/free-1.jpg,https://lc.example/free-trailer.mp4',
    })
    await seedTitle({
      recordId: 3, lcId: 13, tier: null,
      banner: 'https://lc.example/null.jpg',
      screens: 'https://lc.example/null-1.jpg',
    })

    expect(await dbMedia.getRemoteBannerUrl(1)).toBe('')
    expect(await dbMedia.getRemoteBannerUrl(3)).toBe('')
    expect(await dbMedia.getRemoteBannerUrl(2)).toBe('https://lc.example/free.jpg')

    expect(await dbMedia.getRemotePreviewUrls(1)).toEqual([])
    expect(await dbMedia.getRemotePreviewUrls(3)).toEqual([])
    const freeUrls = await dbMedia.getRemotePreviewUrls(2)
    expect(freeUrls).toContain('https://lc.example/free-1.jpg')

    // Browse previews carry the video URLs too, so the same tier gate has to
    // hide trailers as well as screenshots there.
    expect(await dbMedia.getBrowsePreviewUrls({ lcId: 11 })).toEqual([])
    expect(await dbMedia.getBrowsePreviewUrls({ lcId: 13 })).toEqual([])
    const freeBrowse = await dbMedia.getBrowsePreviewUrls({ lcId: 12 })
    expect(freeBrowse).toContain('https://lc.example/free-1.jpg')
    expect(freeBrowse).toContain('https://lc.example/free-trailer.mp4')
  })

  it('withholds LewdCorner media but keeps media from other sources for a games+ title', async () => {
    await seedTitle({
      recordId: 1, lcId: 11, tier: 'VIP',
      banner: 'https://lc.example/vip.jpg',
      screens: 'https://lc.example/vip-1.jpg',
    })
    await run(
      `INSERT INTO f95_zone_data (f95_id, atlas_id, banner_url, screens)
       VALUES (?, ?, ?, ?)`,
      [11, 11, 'https://f95.example/banner.jpg', 'https://f95.example/1.jpg'],
    )
    await run(
      `INSERT INTO atlas_data (atlas_id, banner, banner_wide, previews)
       VALUES (?, ?, ?, ?)`,
      [11, 'https://lewdcorner.com/cross/banner.jpg', null, 'https://lewdcorner.com/cross/1.jpg'],
    )

    expect(await dbMedia.getRemoteBannerUrl(1)).not.toContain('lewdcorner.com')
    expect(await dbMedia.getRemoteBannerUrl(1)).toBe('https://f95.example/banner.jpg')
    expect(await dbMedia.getRemotePreviewUrls(1)).toContain('https://f95.example/1.jpg')
    expect(await dbMedia.getBrowsePreviewUrls({ lcId: 11, atlasId: 11 })).toContain('https://f95.example/1.jpg')
  })

  it('returns no LewdCorner downloadable assets for a games+ record', async () => {
    await seedTitle({
      recordId: 1, lcId: 11, tier: 'VIP',
      banner: 'https://lc.example/vip.jpg',
      screens: 'https://lc.example/vip-1.jpg',
    })
    await seedTitle({
      recordId: 2, lcId: 12, tier: 'Free',
      banner: 'https://lc.example/free.jpg',
      screens: 'https://lc.example/free-1.jpg',
    })

    expect(await dbMedia.getAllDownloadableAssetUrlsForRecord(1)).toEqual([])
    const freeAssets = await dbMedia.getAllDownloadableAssetUrlsForRecord(2)
    expect(freeAssets.map((asset) => asset.url)).toContain('https://lc.example/free.jpg')
  })
})

describe('lc links tier gate', () => {
  it('gives a VIP user text only for a games+ thread, without fetching it', async () => {
    const handlers = new Map()
    const account = {
      ensureFreshCookies: vi.fn(async () => true),
      getCookieHeaderForUrl: vi.fn(() => 'xf_session=test'),
      getLcUserTier: vi.fn(() => 'VIP'),
    }
    const originalLoad = Module._load
    Module._load = function patched(request, parent, isMain) {
      if (request === 'electron') {
        return {
          ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
          BrowserWindow: { getAllWindows: () => [] },
        }
      }
      if (request.endsWith('accounts/accountStore')) return account
      return originalLoad.call(this, request, parent, isMain)
    }
    try {
      const resolved = require.resolve('../electron/ipc/lcLinks.js')
      delete require.cache[resolved]
      const lcLinks = require('../electron/ipc/lcLinks.js')
      lcLinks.__testables.setTierLookup(async () => 'VIP')
      const fetchMock = vi.fn(async () => ({ ok: true, text: async () => '<html></html>' }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await lcLinks.__testables.ipcHandler({ lcId: '3272' })
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      Module._load = originalLoad
      vi.unstubAllGlobals()
    }
  })

  it('rejects a games+ thread before any thread HTML is fetched', async () => {
    const handlers = new Map()
    const account = {
      ensureFreshCookies: vi.fn(async () => true),
      getCookieHeaderForUrl: vi.fn(() => 'xf_session=test'),
      getLcUserTier: vi.fn(() => 'Free'),
    }
    const originalLoad = Module._load
    Module._load = function patched(request, parent, isMain) {
      if (request === 'electron') {
        return {
          ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
          BrowserWindow: { getAllWindows: () => [] },
        }
      }
      if (request.endsWith('accounts/accountStore')) return account
      return originalLoad.call(this, request, parent, isMain)
    }
    try {
      const resolved = require.resolve('../electron/ipc/lcLinks.js')
      delete require.cache[resolved]
      const lcLinks = require('../electron/ipc/lcLinks.js')
      lcLinks.__testables.setTierLookup(async () => 'VIP')
      const fetchMock = vi.fn(async () => ({ ok: true, text: async () => '<html></html>' }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await lcLinks.__testables.ipcHandler({ lcId: '3272' })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(account.ensureFreshCookies).not.toHaveBeenCalled()
    } finally {
      Module._load = originalLoad
      vi.unstubAllGlobals()
    }
  })
})

describe('IPC media refresh paths', () => {
  let handlers
  let spies
  let restoreLoad

  beforeEach(() => {
    handlers = new Map()
    spies = {
      banner: vi.fn(async () => 'https://lc.example/remote.jpg'),
      previews: vi.fn(async () => ['https://lc.example/remote-1.jpg']),
      download: vi.fn(async () => ({ success: true, filesWritten: 0, filesExisting: 0 })),
    }
    const originalLoad = Module._load
    Module._load = function patched(request, parent, isMain) {
      if (request === 'electron') {
        return {
          ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
          BrowserWindow: { getAllWindows: () => [] },
        }
      }
      if (request === '../imageUtils' && String(parent?.filename || '').replace(/\\/g, '/').endsWith('ipc/media.js')) {
        return { downloadImages: spies.download, buildBannerBaseName: () => 'banner' }
      }
      return originalLoad.call(this, request, parent, isMain)
    }
    restoreLoad = () => { Module._load = originalLoad }
    const resolved = require.resolve('../electron/ipc/media.js')
    delete require.cache[resolved]
    const register = require('../electron/ipc/media.js')
    register({
      appConfig: {},
      dataDir: '',
      configPath: '',
      getAssetBasePath: () => '',
      getMediaStorageMode: () => 'download',
      getMetadataSourceOrder: () => null,
      GetAtlasIDbyRecord: async () => null,
      getBanner: async () => [],
      getBannerUrl: async () => '',
      getScreensUrlList: async () => [],
      updateBanners: async () => {},
      updatePreviews: async () => {},
      getPreviews: async () => [],
      getRemoteBannerUrl: spies.banner,
      getRemotePreviewUrls: spies.previews,
      getSteamMovieThumbnails: async () => [],
      firstMediaPath: () => '',
      getBrowsePreviewUrls: async () => [],
      getSteamBrowseMediaForAppId: async () => ({ previews: [], trailers: [] }),
      getAllDownloadableAssetUrlsForRecord: async () => [],
      upsertMediaAsset: async () => {},
      readActiveBannerLayout: () => null,
    })
  })

  afterEach(() => { if (restoreLoad) restoreLoad() })

  const event = () => ({ sender: { isDestroyed: () => false, send: () => {} } })

  it('still resolves media for a games+ record so other sources keep working', async () => {
    await seedTitle({ recordId: 1, lcId: 11, tier: 'VIP' })

    await handlers.get('update-banners')(event(), 1)
    await handlers.get('update-previews')(event(), 1)
    await handlers.get('refresh-game-media')(event(), { recordId: 1 })
    await handlers.get('refresh-media-library')(event(), { mode: 'all' })

    expect(spies.banner).toHaveBeenCalled()
    expect(spies.previews).toHaveBeenCalled()
    expect(spies.download).toHaveBeenCalled()
  })

  it('still resolves and downloads media for a Free-tier LewdCorner record', async () => {
    await seedTitle({ recordId: 2, lcId: 12, tier: 'Free' })

    await handlers.get('update-banners')(event(), 2)
    await handlers.get('update-previews')(event(), 2)
    await handlers.get('refresh-game-media')(event(), { recordId: 2 })

    expect(spies.banner).toHaveBeenCalled()
    expect(spies.previews).toHaveBeenCalled()
    expect(spies.download).toHaveBeenCalled()
  })
})

describe('manual and local import paths', () => {
  it('keeps manual mappings for a games+ record', async () => {
    await seedTitle({ recordId: 1, lcId: 11, tier: 'VIP' })
    const saved = await setManualMappings(1, { lc_id: '11' })
    expect(saved.lc_id).toBe('11')
    const row = await getRow(`SELECT manual_external_ids FROM game_metadata_overrides WHERE record_id = 1`)
    expect(JSON.parse(row.manual_external_ids).lc_id).toBe('11')

  })
})
