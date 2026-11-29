import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import path from 'path'
import Module from 'module'
import fs from 'fs'
import os from 'os'
import sharp from 'sharp'

const handlers = new Map()
let restoreLoad
let clipboardImage

const pngBuffer = await sharp({
  create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } },
}).png().toBuffer()

const electronStub = () => ({
  ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
  BrowserWindow: { getAllWindows: () => [] },
  clipboard: { readImage: () => clipboardImage },
})

beforeEach(() => {
  handlers.clear()
  clipboardImage = { isEmpty: () => false, toPNG: () => pngBuffer }
  const stub = electronStub()
  const originalLoad = Module._load
  Module._load = function patched(request, parent, isMain) {
    if (request === 'electron') return stub
    return originalLoad.call(this, request, parent, isMain)
  }
  restoreLoad = () => { Module._load = originalLoad }
})

afterEach(() => { if (restoreLoad) restoreLoad() })

const register = async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-clipboard-'))
  const db = require('../electron/db/index.js')
  db.initializeDatabase(dataDir)
  const mediaDb = require('../electron/db/media.js')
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
    updatePreviews: mediaDb.updatePreviews,
    insertPreviewSortRow: mediaDb.insertPreviewSortRow,
    updateBanners: () => Promise.resolve(),
    deleteBanner: () => Promise.resolve(),
    deletePreviews: () => Promise.resolve(),
  })
  await new Promise((resolve, reject) => {
    db.db.run(
      "INSERT OR REPLACE INTO games (record_id, title, creator, engine) VALUES (1, 'Test', 'Creator', 'Engine')",
      (err) => err ? reject(err) : resolve(),
    )
  })
  return dataDir
}

const all = (db, sql, params = []) => new Promise((resolve, reject) => {
  db.db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows))
})

describe('paste image from clipboard', () => {
  it('writes the clipboard PNG and registers it as a custom preview', async () => {
    const dataDir = await register()
    const handler = handlers.get('paste-image-from-clipboard')
    const result = await handler(null, { recordId: 1, id: 'paste-1' })

    expect(result.id).toBe('paste-1')
    expect(result.url).toMatch(/^atlas-media:\/\/local\//)

    const files = fs.readdirSync(path.join(dataDir, 'images', '1'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^preview_custom_[a-z0-9]{6}\.png$/)
    expect(fs.readFileSync(path.join(dataDir, 'images', '1', files[0]))).toEqual(pngBuffer)

    const db = require('../electron/db/index.js')
    const previews = await all(db, 'SELECT * FROM previews WHERE record_id = 1')
    expect(previews).toHaveLength(1)
    expect(previews[0].path).toBe(path.join('data', 'images', '1', files[0]))
    expect(previews[0].is_custom).toBe(1)

    const sortRows = await all(db, 'SELECT * FROM preview_sort WHERE record_id = 1')
    expect(sortRows).toHaveLength(1)
    expect(sortRows[0].identifier).toBe(previews[0].path.replace(/\\/g, '/'))
    expect(sortRows[0].position).toBe(-1)

    const expectedPath = path.join(dataDir, previews[0].path).replace(/\\/g, '/')
    expect(result.url).toBe(`atlas-media://local/${encodeURIComponent(expectedPath)}`)
  })

  it('returns an error and writes no file when the clipboard has no image', async () => {
    const dataDir = await register()
    clipboardImage = { isEmpty: () => true, toPNG: () => pngBuffer }
    const handler = handlers.get('paste-image-from-clipboard')
    const result = await handler(null, { recordId: 1, id: 'paste-2' })

    expect(result).toEqual({ success: false, error: 'No image on clipboard' })
    expect(fs.existsSync(path.join(dataDir, 'images', '1'))).toBe(false)
  })
})
