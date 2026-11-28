const Module = require('module')
const fs = require('fs')
const os = require('os')
const path = require('path')

const ipcHandlers = new Map()
const downloadImagesCalls = []
let restoreLoad

const IMAGE = 'https://attachments.f95zone.to/2023/07/screen.png'
const TRAILER = 'https://cdn.steamstatic.com/store_item_assets/steam/apps/100/movie_1080.mpd'

const downloadImages = (...args) => {
  downloadImagesCalls.push(args)
  return Promise.resolve({ success: true, filesWritten: 0, filesExisting: 0, errors: [] })
}

beforeEach(() => {
  ipcHandlers.clear()
  downloadImagesCalls.length = 0

  const electronStub = {
    ipcMain: { handle: (channel, fn) => ipcHandlers.set(channel, fn) },
    BrowserWindow: { getAllWindows: () => [] },
  }
  const imageUtilsStub = { downloadImages, buildBannerBaseName: () => 'banner' }
  const steamStub = { getSteamIDbyRecord: async () => null }
  const originalLoad = Module._load
  Module._load = function patched(request, parent, isMain) {
    if (request === 'electron') return electronStub
    const fromMediaIpc = parent && /ipc[\\/]media\.js$/.test(parent.filename || '')
    if (request === '../imageUtils' && fromMediaIpc) return imageUtilsStub
    if (request === '../db/steam' && fromMediaIpc) return steamStub
    if (request === '../db/lewdcorner' && fromMediaIpc) {
      return { isGamesPlusTitle: async () => false, isGamesPlusTitleByRecord: async () => false }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  restoreLoad = () => { Module._load = originalLoad }
})

afterEach(() => {
  if (restoreLoad) restoreLoad()
})

describe('update-previews video filter', () => {
  it('does not feed trailer URLs to the image downloader', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-update-previews-'))
    require('../electron/ipc/media.js')({
      GetAtlasIDbyRecord: async () => 1,
      getSteamIDbyRecord: async () => null,
      getMetadataSourceOrder: () => ['steam', 'f95', 'lewdcorner'],
      getRemotePreviewUrls: async () => [IMAGE, TRAILER],
      getAssetBasePath: () => dataDir,
      getMediaStorageMode: () => 'stream',
      dataDir,
      templatesDir: path.join(dataDir, 'templates'),
      configPath: path.join(dataDir, 'config.ini'),
      getBannerUrl: () => null,
      updateBanners: async () => {},
      updatePreviews: async () => {},
      getPreviews: async () => [],
    })

    const handler = ipcHandlers.get('update-previews')
    const event = { sender: { isDestroyed: () => false, send: () => {} } }
    await handler(event, 1)

    expect(downloadImagesCalls).toHaveLength(1)
    const getImages = downloadImagesCalls[0][9]
    const screenUrls = await getImages()
    const urls = screenUrls.map((entry) => entry.url)
    expect(urls).toContain(IMAGE)
    expect(urls).not.toContain(TRAILER)
  })
})
