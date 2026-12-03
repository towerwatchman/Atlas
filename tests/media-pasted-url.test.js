import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import path from 'path'
import Module from 'module'
import fs from 'fs'
import os from 'os'
import { Readable } from 'stream'
import sharp from 'sharp'

const handlers = new Map()
const axiosCalls = []
let restoreLoad
// These tests are about how a pasted LC URL is fetched, so they run as a Plus
// account with games+ on; the last test turns it off to see the gate refuse.
let gamesPlusAccess = true

const imageBuffer = await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer()

const electronStub = () => ({
  ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
  BrowserWindow: { getAllWindows: () => [] },
})

beforeEach(() => {
  handlers.clear()
  axiosCalls.length = 0
  const stub = electronStub()
  const axiosStub = {
    get: vi.fn(async (url, config) => {
      axiosCalls.push({ url, config })
      if (config.responseType === 'arraybuffer') {
        return { headers: { 'content-length': String(imageBuffer.length) }, data: imageBuffer }
      }
      return {
        headers: { 'content-length': String(imageBuffer.length) },
        data: new Readable({ read() { this.push(imageBuffer); this.push(null) } }),
      }
    }),
  }
  gamesPlusAccess = true
  const accountStub = {
    getCookieHeaderForUrl: vi.fn(() => 'xf_session=test'),
    refererForUrl: vi.fn(() => 'https://lewdcorner.com/'),
    hasGamesPlusAccess: vi.fn(() => gamesPlusAccess),
  }
  const originalLoad = Module._load
  Module._load = function patched(request, parent, isMain) {
    if (request === 'electron') return stub
    if (request === 'axios') return axiosStub
    if (request === './accounts/accountStore') return accountStub
    if (request === '../accounts/accountStore') return accountStub
    return originalLoad.call(this, request, parent, isMain)
  }
  restoreLoad = () => { Module._load = originalLoad }
})

afterEach(() => { if (restoreLoad) restoreLoad() })

const register = async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-pasted-url-'))
  const db = require('../electron/db/index.js')
  db.initializeDatabase(dataDir)
  require('../electron/ipc/media.js')({
    getAssetBasePath: () => dataDir,
    dataDir,
    templatesDir: path.join(dataDir, 'templates'),
    getMediaStorageMode: () => 'stream',
    appConfig: {},
    configPath: path.join(dataDir, 'config.ini'),
    readActiveBannerLayout: () => null,
    firstMediaPath: (v) => Array.isArray(v) ? v[0] || '' : v || '',
    getBanner: () => Promise.resolve([]),
    updatePreviews: () => Promise.resolve(),
    insertPreviewSortRow: () => Promise.resolve(),
    updateBanners: () => Promise.resolve(),
    deleteBanner: () => Promise.resolve(),
    deletePreviews: () => Promise.resolve(),
  })
  await new Promise((resolve, reject) => {
    db.db.exec(`CREATE TABLE IF NOT EXISTS preview_sort (
      record_id INTEGER, identifier TEXT, position INTEGER, created_at INTEGER
    ); INSERT OR REPLACE INTO games (record_id, title, creator, engine) VALUES (1, 'Test', 'Creator', 'Engine');`, (err) => err ? reject(err) : resolve())
  })
  return dataDir
}

const lcUrl = 'https://lewdcorner.com/attachments/749497245_capture-png.789991/'

describe('pasted LewdCorner media URLs', () => {
  it('accepts the LC attachment path and sends session headers for previews', async () => {
    await register()
    const handler = handlers.get('add-custom-preview-from-url')
    await handler(null, { recordId: 1, id: 'p1', url: lcUrl })

    expect(axiosCalls).toHaveLength(1)
    expect(axiosCalls[0].config.headers.Cookie).toBe('xf_session=test')
    expect(axiosCalls[0].config.headers.Referer).toBe('https://lewdcorner.com/')
  })

  it('refuses a pasted games+ URL without games+ access, before any request', async () => {
    await register()
    gamesPlusAccess = false
    const handler = handlers.get('add-custom-preview-from-url')
    const result = await handler(null, { recordId: 1, id: 'p-blocked', url: lcUrl }).catch((err) => err)
    expect(String(result?.message || result?.error)).toMatch(/Games\+ media is not loaded/)
    expect(axiosCalls).toHaveLength(0)
  })

  it('rejects malformed percent encoding with the image error', async () => {
    await register()
    const handler = handlers.get('add-custom-preview-from-url')
    await expect(handler(null, {
      recordId: 1,
      id: 'bad-1',
      url: 'https://lewdcorner.com/attachments/bad%ZZ.png',
    })).rejects.toThrow(/does not point at an image/)
  })

  it('still accepts an extensionless image URL', async () => {
    await register()
    const handler = handlers.get('add-custom-preview-from-url')
    await handler(null, {
      recordId: 1,
      id: 'no-ext-1',
      url: 'https://cdn.example.com/image/12345',
    })

    expect(axiosCalls).toHaveLength(1)
  })

  it('exports only the combined media auth helper', () => {
    const source = fs.readFileSync(path.join(__dirname, '../electron/imageUtils.js'), 'utf8')
    const exportsBlock = source.slice(source.indexOf('module.exports'))
    expect(exportsBlock).toContain('withMediaAuthHeaders')
    expect(exportsBlock).not.toContain('withAuthCookie')
  })

  it('keys the sort row by the pasted URL', async () => {
    const sortRows = []
    await register()
    const db = require('../electron/db/index.js')
    const ctx = {
      getAssetBasePath: () => require('os').tmpdir(),
      dataDir: require('os').tmpdir(),
      templatesDir: require('os').tmpdir(),
      getMediaStorageMode: () => 'stream',
      appConfig: {},
      configPath: require('path').join(require('os').tmpdir(), 'config.ini'),
      readActiveBannerLayout: () => null,
      firstMediaPath: (v) => Array.isArray(v) ? v[0] || '' : v || '',
      getBanner: () => Promise.resolve([]),
      updatePreviews: () => Promise.resolve(),
      insertPreviewSortRow: async (recordId, identifier, position) => {
        sortRows.push({ recordId, identifier, position })
        db.db.run('INSERT OR REPLACE INTO preview_sort (record_id, identifier, position, created_at) VALUES (?, ?, ?, ?)', [recordId, identifier, position, sortRows.length])
      },
      updateBanners: () => Promise.resolve(),
      deleteBanner: () => Promise.resolve(),
      deletePreviews: () => Promise.resolve(),
    }
    require.cache[require.resolve('../electron/ipc/media.js')].exports(ctx)
    const handler = require('../electron/ipc/media.js') && handlers.get('add-custom-preview-from-url')

    await handler(null, { recordId: 1, id: 'order-1', url: lcUrl })
    expect(sortRows[0].identifier).toBe(lcUrl)
  })

  it('keeps URL-keyed custom sort rows through reset', () => {
    const source = fs.readFileSync(path.join(__dirname, '../electron/ipc/media.js'), 'utf8')
    const start = source.indexOf("ipcMain.handle('clear-preview-sort'")
    const reset = source.slice(start, source.indexOf("ipcMain.handle(", start + 10))
    expect(reset.match(/SELECT REPLACE\(COALESCE\(remote_url, path\)/g)).toHaveLength(2)
  })

  it('sends session headers for banner URLs', async () => {
    await register()
    const handler = handlers.get('convert-and-save-banner-from-url')
    await handler(null, { recordId: 1, id: 'b1', url: lcUrl })

    expect(axiosCalls).toHaveLength(1)
    expect(axiosCalls[0].config.headers.Cookie).toBe('xf_session=test')
    expect(axiosCalls[0].config.headers.Referer).toBe('https://lewdcorner.com/')
  })
})
