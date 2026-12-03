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

// A Games+ title that is also on F95/Steam/GOG is listed without access (see
// lewdcorner-tier.test.js). What it must not carry is its LewdCorner side.
describe('LewdCorner details of a games+ row', () => {
  const row = (tier) => ({
    lc_id: 11,
    f95_id: 22,
    lewdcornerTier: tier,
    siteUrl: 'https://f95zone.to/threads/22/',
    lewdCornerSiteUrl: 'https://lewdcorner.com/threads/11/',
    lewdcornerTags: 'lc-only-tag',
    lewdcornerPrefixes: 'Plus',
    lewdcornerRating: 4.5,
    lewdcornerLikes: 9,
    lewdcornerViews: 90,
    lewdcornerThreadUpdated: '2026-01-01',
    lewdcornerRegisterDate: '2025-01-01',
  })

  it('are dropped without access, and the row says so', () => {
    access = false
    const game = gate.withholdLcDetails(row('VIP'))
    for (const key of ['lewdCornerSiteUrl', 'lewdcornerTags', 'lewdcornerPrefixes', 'lewdcornerRating',
      'lewdcornerLikes', 'lewdcornerViews', 'lewdcornerThreadUpdated', 'lewdcornerRegisterDate']) {
      expect(game[key]).toBeNull()
    }
    expect(game.lcWithheld).toBe(true)
    expect(game.siteUrl).toBe('https://f95zone.to/threads/22/')
    // The id stays: the update check and the lcLinks refusal both key on it.
    expect(game.lc_id).toBe(11)
  })

  it('drop a LewdCorner siteUrl but keep any other', () => {
    access = false
    const game = gate.withholdLcDetails({ ...row('VIP'), siteUrl: 'https://lewdcorner.com/threads/11/', site_url: 'https://lewdcorner.com/threads/11/' })
    expect(game.siteUrl).toBeNull()
    expect(game.site_url).toBeNull()
  })

  it('are kept with access, or for a Free row', () => {
    expect(gate.withholdLcDetails(row('VIP')).lewdCornerSiteUrl).toBe('https://lewdcorner.com/threads/11/')
    access = false
    const free = gate.withholdLcDetails(row('Free'))
    expect(free.lewdCornerSiteUrl).toBe('https://lewdcorner.com/threads/11/')
    expect(free.lcWithheld).toBeUndefined()
  })

  it('are stripped on every game row the games IPC sends', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'electron', 'ipc', 'games.js'), 'utf8')
    expect(source).toMatch(/withholdLcDetails\(withholdLcMediaCandidates\(applyMediaSources\(/)
  })
})

describe('Free-thread allowlist (every road asks isLcMediaAllowed)', () => {
  beforeEach(() => gate.invalidateLcMediaAllowlist())

  it('without access, allows only LewdCorner URLs listed as Free-thread art', async () => {
    access = false
    await seedGamesPlusAndFree()
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/free.jpg')).toBe(true)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/free-1.jpg')).toBe(true)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/vip.jpg')).toBe(false)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/vip-trailer.mp4')).toBe(false)
    // Unknown to the catalog: refused, not guessed at.
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/data/attachments/999/unknown.jpg')).toBe(false)
    expect(await gate.isLcMediaAllowed('https://cdn.lewdcorner.com/vip.jpg')).toBe(false)
    // Not LewdCorner-hosted: never gated.
    expect(await gate.isLcMediaAllowed('https://f95.example/banner.jpg')).toBe(true)
  })

  it('with access, allows everything', async () => {
    await seedGamesPlusAndFree()
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/vip.jpg')).toBe(true)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/data/attachments/999/unknown.jpg')).toBe(true)
  })

  it('takes Atlas art only from titles whose LC threads are all Free', async () => {
    access = false
    await seedGamesPlusAndFree()
    await run(`INSERT INTO atlas_data (atlas_id, banner, previews) VALUES (?, ?, ?), (?, ?, ?)`, [
      11, 'https://lewdcorner.com/atlas-vip.jpg', 'https://lewdcorner.com/atlas-vip-1.jpg',
      12, 'https://lewdcorner.com/atlas-free.jpg', 'https://lewdcorner.com/atlas-free-1.jpg',
    ])
    gate.invalidateLcMediaAllowlist()
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/atlas-free.jpg')).toBe(true)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/atlas-free-1.jpg')).toBe(true)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/atlas-vip.jpg')).toBe(false)
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/atlas-vip-1.jpg')).toBe(false)
  })

  it('a NULL tier is not Free', async () => {
    access = false
    await seedTitle({ recordId: 3, lcId: 13, tier: null, banner: 'https://lewdcorner.com/null.jpg', screens: '' })
    expect(await gate.isLcMediaAllowed('https://lewdcorner.com/null.jpg')).toBe(false)
  })

  it('the downloaders refuse with a coded error', async () => {
    access = false
    await seedGamesPlusAndFree()
    await expect(gate.assertLcMediaAllowed('https://lewdcorner.com/vip.jpg'))
      .rejects.toMatchObject({ code: 'GAMES_PLUS_BLOCKED' })
    await expect(gate.assertLcMediaAllowed('https://lewdcorner.com/free.jpg')).resolves.toBeUndefined()
  })
})

describe('local files already on disk (atlas-media gate)', () => {
  beforeEach(() => gate.invalidateLcMediaAllowlist())

  it('refuses a downloaded games+ LewdCorner file without access, serves it with access', async () => {
    await seedGamesPlusAndFree()
    await run(`INSERT INTO banners (record_id, path, type, remote_url) VALUES (?, ?, ?, ?)`,
      [1, 'data/images/1/banner_lewdcorner_mc.webp', 'small', 'https://lewdcorner.com/vip.jpg'])
    await run(`INSERT INTO previews (record_id, path, remote_url) VALUES (?, ?, ?)`,
      [2, 'data\\images\\2\\preview_lewdcorner_001.webp', 'https://lewdcorner.com/free-1.jpg'])

    expect(await gate.isLocalMediaAllowed('data/images/1/banner_lewdcorner_mc.webp')).toBe(true)
    access = false
    expect(await gate.isLocalMediaAllowed('data/images/1/banner_lewdcorner_mc.webp')).toBe(false)
    // Windows-style stored path, Free thread: served.
    expect(await gate.isLocalMediaAllowed('data/images/2/preview_lewdcorner_001.webp')).toBe(true)
  })

  it('refuses an LC-named file of a games+ record even with no stored URL', async () => {
    access = false
    await seedGamesPlusAndFree()
    expect(await gate.isLocalMediaAllowed('data/images/1/preview_lewdcorner_002.webp')).toBe(false)
    expect(await gate.isLocalMediaAllowed('data/images/2/preview_lewdcorner_002.webp')).toBe(true)
  })

  it('always serves custom uploads and art from other sources', async () => {
    access = false
    await seedGamesPlusAndFree()
    expect(await gate.isLocalMediaAllowed('data/images/1/banner_custom_mc.webp')).toBe(true)
    expect(await gate.isLocalMediaAllowed('data/images/1/preview_f95_001.webp')).toBe(true)
  })
})

describe('network gate wiring', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

  it('cancels default-session LewdCorner requests the allowlist refuses, and gates atlas-media', () => {
    const main = read('electron/main.js')
    const gateFn = main.slice(main.indexOf('function registerGamesPlusMediaGate'), main.indexOf('function purgeGamesPlusMediaFromWindows'))
    expect(gateFn).toContain('session.defaultSession.webRequest.onBeforeRequest')
    expect(gateFn).toContain("'*://*.lewdcorner.com/*'")
    expect(gateFn).toContain('isLcMediaAllowed(details.url)')
    expect(gateFn).toContain('callback({ cancel: true })')
    expect(main).toMatch(/registerMediaAuthHeaders\(\)\s*\n\s*registerGamesPlusMediaGate\(\)/)
    const proto = main.slice(main.indexOf("protocol.handle('atlas-media'"), main.indexOf('initializeDatabase(dataDir)'))
    expect(proto).toContain('isLocalMediaAllowed(')
  })

  it('the off edge refetches window data instead of reloading or wiping the cache', () => {
    const main = read('electron/main.js')
    const purge = main.slice(main.indexOf('function purgeGamesPlusMediaFromWindows'), main.indexOf('function refreshWindowsForGamesPlusAccess'))
    // Reloading froze the client for a full app start; wiping the cache made
    // every allowed image download from lewdcorner.com again.
    expect(purge).not.toContain('clearCache')
    expect(purge).not.toMatch(/\.reload/)
    expect(purge).toContain('refreshWindowsForGamesPlusAccess()')
    // The settings save no longer sends a second refresh of its own.
    expect(read('electron/ipc/settings.js')).not.toContain('gamesPlusChanged')
  })

  it('routes every allowed lewdcorner.com request through the pacer, freed on any end', () => {
    const main = read('electron/main.js')
    expect(main).toContain('createLcRequestPacer({ maxConcurrent: 4, minStartGapMs: 100 })')
    const gateFn = main.slice(main.indexOf('function registerGamesPlusMediaGate'), main.indexOf('// lewdcorner.com requests from the app windows, summed'))
    expect(gateFn).toContain('acquireLcSlot(details.id, () => callback({}))')
    expect(gateFn).toMatch(/onCompleted\(\{ urls: \['\*:\/\/\*\/\*'\] \}, \(details\) => \{\s+releaseLcSlot\(details\.id\)/)
    expect(gateFn).toMatch(/onErrorOccurred\(\{ urls: \['\*:\/\/\*\/\*'\] \}, \(details\) => \{\s+releaseLcSlot\(details\.id\)/)
  })

  it('lets a URL the cache answers skip the pacer, after the gate has allowed it', () => {
    // The hooks run before Chromium's cache: paced cache hits crawled back in
    // like fresh downloads when returning to a Browse page.
    const main = read('electron/main.js')
    const gateFn = main.slice(main.indexOf('function registerGamesPlusMediaGate'), main.indexOf('// lewdcorner.com requests from the app windows, summed'))
    const allowedAt = gateFn.indexOf('allowedLcRequestIds.add(details.id)')
    const skipAt = gateFn.indexOf('if (lcCacheMemo.has(details.url))')
    expect(allowedAt).toBeGreaterThan(gateFn.indexOf("callback({ cancel: true })"))
    expect(skipAt).toBeGreaterThan(allowedAt)
    expect(skipAt).toBeLessThan(gateFn.indexOf('acquireLcSlot(details.id'))
    expect(gateFn).toContain('lcCacheMemo.record(requestedUrl, details)')
    expect(main).toContain('servedFromCache: lcRequestCounts.fromCache')
  })

  it('logs lewdcorner.com request counts per minute', () => {
    const main = read('electron/main.js')
    const gateFn = main.slice(main.indexOf('function registerGamesPlusMediaGate'), main.indexOf('function purgeGamesPlusMediaFromWindows'))
    expect(gateFn).toContain("countLcRequest('seen')")
    expect(gateFn).toContain("countLcRequest('blocked')")
    expect(main).toContain("appLog.write('lc-traffic'")
  })

  it('every axios image download asks the gate first', () => {
    const utils = read('electron/imageUtils.js')
    const cond = utils.slice(utils.indexOf('async function conditionalFetchImage'), utils.indexOf('async function encodeToWebp'))
    expect(cond).toMatch(/^\s*await assertLcMediaAllowed\(url\);/m)
    expect(utils.match(/await assertLcMediaAllowed\(url\)/g)).toHaveLength(2)
    const ipcMedia = read('electron/ipc/media.js')
    expect(ipcMedia.match(/await assertLcMediaAllowed\(url\)/g)).toHaveLength(2)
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

describe('accountStore access-change reasons and tier-check sharing', () => {
  const src = () => fs.readFileSync(path.join(__dirname, '..', 'electron/accounts/accountStore.js'), 'utf8')

  it('tags each off edge with why it happened', () => {
    const s = src()
    expect(s).toContain("emitGamesPlusAccessIfChanged('setting')")
    expect(s).toContain("rebuildCookieCache('account-removed')")
    expect(s).toContain("emitGamesPlusAccessIfChanged('tier-check')")
    expect(s).toContain("rebuildCookieCache('tier-check')")
    expect(s).toMatch(/listener\(now, reason\)/)
  })

  it('non-forced tier checks join the one in flight', async () => {
    vi.restoreAllMocks()
    // No account is loaded, so each check resolves without network; what is
    // asserted is that concurrent non-forced calls share one promise.
    const first = accountStore.verifyLcTier()
    const second = accountStore.verifyLcTier()
    expect(second).toBe(first)
    const forced = accountStore.verifyLcTier({ force: true })
    expect(forced).not.toBe(first)
    await Promise.all([first, forced])
    const later = accountStore.verifyLcTier()
    expect(later).not.toBe(first)
    await later
  })
})

describe('accountStore access requires a login', () => {
  it('a remembered Plus tier without an LC session is not access', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'electron/accounts/accountStore.js'), 'utf8')
    const fn = src.slice(src.indexOf('function hasGamesPlusAccess'), src.indexOf('const gamesPlusListeners'))
    expect(fn).toContain("getLcUserTier() === 'VIP'")
    expect(fn).toContain('Boolean(cookieHeaderCache.lewdcorner)')
    expect(fn).toContain('gamesPlusEnabled')
  })
})

describe('Browse gate', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

  it('uses the combined access check in both catalog paths', () => {
    for (const rel of ['electron/db/catalogIndex.js', 'electron/db/versions.js']) {
      expect(read(rel)).toMatch(/if \(!hasGamesPlusAccess\(\)\) \{/)
    }
  })

  it('defaults "Show Games+ content" to off: games+ is opt-in', () => {
    const { buildDefaultConfig } = require('../electron/config/configSchema.js')
    expect(buildDefaultConfig('').LewdCorner.showGamesPlus).toBe(false)
  })

  it('treats a missing or unreadable setting as off, and only true/"true" as on', () => {
    const src = read('electron/accounts/accountStore.js')
    expect(src).toMatch(/let gamesPlusEnabled = false/)
    expect(src).toMatch(/gamesPlusEnabled = enabled === true \|\| enabled === 'true'/)
  })
})
