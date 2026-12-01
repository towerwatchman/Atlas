'use strict'

const { ipcMain, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')
const ini = require('ini')
const { BROWSE_MODE_ENABLED } = require('../features')
const { LEGACY_SEARCH_TYPE_FIELDS, normalizeSearchFieldIds } = require('../db/searchFields')
// Shared with electron/main.js. These used to be duplicated here and had
// drifted: this copy was missing [Updates] and [WindowBounds] entirely, and
// because the merge drops sections absent from the defaults, get-settings
// stripped them — which the renderer then wrote back, deleting them from
// config.ini on every single settings save.
const { buildDefaultConfig, mergeWithDefaults } = require('../config/configSchema')
const { detectSevenZipPath } = require('../utils/sevenZipDetect')
const { DEFAULT_SAVED_BROWSE_SORT, normalizeSavedBrowseSort } = require('../utils/savedFilterSort')


const sanitizeFeatureSettings = (settings = {}) => {
  if (BROWSE_MODE_ENABLED) return settings
  const next = {
    ...settings,
    Interface: {
      ...(settings.Interface || {}),
    },
  }
  if (next.Interface.sidePanelMode === 'catalog') {
    next.Interface.sidePanelMode = 'games'
    next.Interface.showGameList = true
  }
  return next
}

const defaultSavedFilterState = {
  text: '',
  type: 'all',
  category: [],
  engine: [],
  status: [],
  censored: [],
  language: [],
  tags: [],
  excludedCategories: [],
  excludedEngines: [],
  excludedStatuses: [],
  excludedTags: [],
  sort: 'name',
  sortDirection: 'asc',
  dateField: 'none',
  dateRange: 'any',
  dateFrom: '',
  dateTo: '',
  browseSource: 'all',
  browseDateBasis: 'thread_updated',
  browseDateRange: 'any',
  browseSort: DEFAULT_SAVED_BROWSE_SORT,
  tagLogic: 'AND',
  updateAvailable: false,
  favoritesOnly: false,
  wishlistOnly: false,
  personalRatingMin: 0,
  personalRatingStatus: 'any',
  personalRatingRatedOnly: false,
  // F95Zone/LewdCorner community rating (0-5) — see useFilters.js
  // defaultFilters for the matching frontend definition.
  communityRatingMin: 0,
  includeUninstalled: false,
  installState: 'installed',
  multipleInstalledVersions: false,
}

const savedFilterArrayKeys = [
  'category',
  'engine',
  'status',
  'censored',
  'language',
  'tags',
  'excludedCategories',
  'excludedEngines',
  'excludedStatuses',
  'excludedTags',
]

const toSavedFilterArray = (value) => {
  if (Array.isArray(value)) return value.filter((item) => item !== undefined && item !== null).map(String)
  if (value === undefined || value === null || value === '') return []
  return [String(value)]
}

const normalizeSavedFilterState = (filters = {}) => {
  const source = filters && typeof filters === 'object' ? filters : {}
  const merged = { ...defaultSavedFilterState, ...source }
  for (const key of savedFilterArrayKeys) merged[key] = toSavedFilterArray(merged[key])
  merged.text = String(merged.text || '')
  merged.type = String(merged.type || 'all')
  // Which fields the saved search looks at. Normalized through the shared
  // registry so an unknown id from a newer build cannot persist a selection that
  // matches nothing.
  merged.searchFields = normalizeSearchFieldIds(
    Array.isArray(merged.searchFields) && merged.searchFields.length > 0
      ? merged.searchFields
      : LEGACY_SEARCH_TYPE_FIELDS[merged.type],
  )
  merged.sort = String(merged.sort || 'name')
  if (merged.sort === 'date') merged.sort = 'newRelease'
  merged.sortDirection = merged.sortDirection === 'desc' ? 'desc' : 'asc'
  merged.dateField = ['none', 'dateAdded', 'lastInstalled', 'lastPlayed', 'latestUpdate', 'threadPublished', 'wishlistAdded'].includes(merged.dateField)
    ? merged.dateField
    : 'none'
  merged.dateRange = ['any', '7d', '30d', '90d', 'year', 'custom'].includes(merged.dateRange)
    ? merged.dateRange
    : 'any'
  merged.dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(merged.dateFrom || '')) ? String(merged.dateFrom) : ''
  merged.dateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(merged.dateTo || '')) ? String(merged.dateTo) : ''
  merged.browseSource = ['all', 'f95', 'steam', 'atlas'].includes(merged.browseSource)
    ? merged.browseSource
    : 'all'
  merged.browseDateBasis = ['thread_updated', 'thread_publish_date'].includes(merged.browseDateBasis)
    ? merged.browseDateBasis
    : 'thread_updated'
  merged.browseDateRange = ['any', '7d', '30d', '90d', 'year'].includes(merged.browseDateRange)
    ? merged.browseDateRange
    : 'any'
  merged.browseSort = normalizeSavedBrowseSort(merged.browseSort)
  merged.tagLogic = merged.tagLogic === 'OR' ? 'OR' : 'AND'
  merged.updateAvailable = merged.updateAvailable === true
  merged.favoritesOnly = merged.favoritesOnly === true
  merged.wishlistOnly = merged.wishlistOnly === true
  const personalRatingMin = Number(merged.personalRatingMin)
  merged.personalRatingMin = Number.isFinite(personalRatingMin)
    ? Math.max(0, Math.min(10, Math.round(personalRatingMin)))
    : 0
  merged.personalRatingStatus = ['any', 'rated', 'unrated'].includes(merged.personalRatingStatus)
    ? merged.personalRatingStatus
    : merged.personalRatingRatedOnly === true
      ? 'rated'
      : 'any'
  if (merged.personalRatingMin > 0 && merged.personalRatingStatus === 'any') {
    merged.personalRatingStatus = 'rated'
  }
  if (merged.personalRatingStatus === 'unrated') {
    merged.personalRatingMin = 0
  }
  merged.personalRatingRatedOnly = merged.personalRatingStatus === 'rated'
  const communityRatingMin = Number(merged.communityRatingMin)
  merged.communityRatingMin = Number.isFinite(communityRatingMin)
    ? Math.max(0, Math.min(5, Math.round(communityRatingMin * 10) / 10))
    : 0
  merged.multipleInstalledVersions = merged.multipleInstalledVersions === true
  if (!['installed', 'uninstalled', 'all'].includes(merged.installState)) {
    merged.installState = merged.includeUninstalled ? 'all' : 'installed'
  }
  if (merged.installState === 'installed') merged.includeUninstalled = false
  if (['all', 'uninstalled'].includes(merged.installState)) merged.includeUninstalled = true
  return merged
}

const normalizeSavedFilter = (filter) => {
  if (!filter || !filter.id || !filter.name) return null
  return {
    ...filter,
    id: String(filter.id),
    name: String(filter.name).trim(),
    builtIn: false,
    filters: normalizeSavedFilterState(filter.filters),
  }
}


module.exports = function registerSettingsHandlers(ctx) {
  const { createSettingsWindow } = ctx
  const savedFiltersPath = () => path.join(ctx.dataDir, 'saved_filters.json')

  const readSavedFiltersFile = async () => {
    try {
      const filePath = savedFiltersPath()
      if (!fs.existsSync(filePath)) return { version: 1, filters: [] }
      const parsed = JSON.parse(await fs.promises.readFile(filePath, 'utf8'))
      return {
        ...parsed,
        version: Number(parsed?.version) || 1,
        filters: Array.isArray(parsed?.filters) ? parsed.filters : [],
      }
    } catch (err) {
      console.warn('Failed to read saved filters:', err.message)
      return { version: 1, filters: [] }
    }
  }

  const writeSavedFiltersFile = async (data) => {
    const filePath = savedFiltersPath()
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
    await fs.promises.writeFile(
      filePath,
      `${JSON.stringify({ version: 1, ...data }, null, 2)}\n`,
      'utf8',
    )
  }

  ipcMain.handle('open-settings', (event, options) => {
    createSettingsWindow(options || {})
  })

  ipcMain.handle('get-settings', async () => {
    return sanitizeFeatureSettings(
      mergeWithDefaults(ctx.appConfig, buildDefaultConfig(ctx.dataDir)),
    )
  })

  ipcMain.handle('save-settings', async (event, settings) => {
    try {
      const previousAppearance = ctx.appConfig?.Appearance
      const previousInterface = ctx.appConfig?.Interface
      const previousMetadata = ctx.appConfig?.Metadata
      const previousShowGamesPlus = ctx.appConfig?.LewdCorner?.showGamesPlus
      const previousBindings = ctx.appConfig?.Shortcuts?.bindings
      // Merge over the live config rather than replacing it outright. Every
      // renderer save path spreads the whole object it got from getConfig(), so
      // a single missing section used to wipe that section from disk. Even with
      // the schema unified, a section-wise merge means a stale or partial
      // payload can no longer delete anything it simply failed to mention.
      const incoming = sanitizeFeatureSettings(settings) || {}
      const current = ctx.appConfig || {}
      const nextSettings = { ...current }
      for (const section of Object.keys(incoming)) {
        const value = incoming[section]
        nextSettings[section] =
          value && typeof value === 'object' && !Array.isArray(value)
            ? { ...(current[section] || {}), ...value }
            : value
      }
      ctx.appConfig = nextSettings
      fs.writeFileSync(ctx.configPath, ini.stringify(nextSettings))

      // Theme changes need to apply live across every open window (main
      // library, settings, importer, game details) since each is its own
      // BrowserWindow with its own renderer process — saving to disk alone
      // doesn't update windows that are already open. Only broadcast when
      // Appearance actually changed so unrelated settings saves (e.g.
      // toggling "check for updates") don't trigger a needless re-theme in
      // every window.
      const nextAppearance = nextSettings?.Appearance
      const appearanceChanged =
        JSON.stringify(previousAppearance) !== JSON.stringify(nextAppearance)
      if (appearanceChanged && nextAppearance) {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) win.webContents.send('appearance-changed', nextAppearance)
        })
      }

      // Bindings live in renderer state after launch, so a save would otherwise
      // only take effect on restart. Send the persisted string so every window
      // can rebuild its shortcut index. The empty default picks up the shipped
      // bindings; an object with emptied rows is an explicit clear.
      const nextBindings = nextSettings?.Shortcuts?.bindings
      if (previousBindings !== nextBindings) {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) win.webContents.send('shortcuts-changed', nextBindings)
        })
      }

      // Show/hide DevTools on every open window immediately when the
      // "Show debug console window" setting changes, instead of only taking
      // effect for windows created after the toggle (which previously made
      // it look like it needed a restart).
      const previousShowDebugConsole = previousInterface?.showDebugConsole === true
      const nextShowDebugConsole = nextSettings?.Interface?.showDebugConsole === true
      if (previousShowDebugConsole !== nextShowDebugConsole) {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (win.isDestroyed()) return
          if (nextShowDebugConsole) {
            // Open in place without stealing focus from Settings.
            if (!win.webContents.isDevToolsOpened()) win.webContents.openDevTools({ activate: false })
          } else if (win.webContents.isDevToolsOpened()) {
            win.webContents.closeDevTools()
          }
        })
        // Not every Electron version honors activate: false, so keep Settings on top.
        const senderWin = BrowserWindow.fromWebContents(event.sender)
        if (senderWin && !senderWin.isDestroyed()) senderWin.focus()
      }

      const previousUpdateBranch = ctx.getConfiguredAppUpdateBranch?.({ Interface: previousInterface })
      const nextUpdateBranch = ctx.getConfiguredAppUpdateBranch?.(nextSettings)
      if (previousUpdateBranch !== nextUpdateBranch) {
        ctx.configureAppUpdateBranch?.(nextUpdateBranch, { resetStatus: true })
      }

      // Metadata source order (and other Metadata settings) affect how
      // games are returned from get-games/get-game, but the renderer caches
      // its game list in React state — it won't see the new order until it
      // re-fetches. Broadcast so open windows know to refresh their data.
      const nextMetadata = nextSettings?.Metadata
      const metadataChanged =
        JSON.stringify(previousMetadata) !== JSON.stringify(nextMetadata)
      // "Show Games+ content" changes which rows Browse returns and which
      // banners a library title streams. The same broadcast makes open
      // windows refetch, so the switch applies without a restart.
      const gamesPlusChanged =
        String(previousShowGamesPlus) !== String(nextSettings?.LewdCorner?.showGamesPlus)
      if ((metadataChanged || gamesPlusChanged) && nextMetadata) {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) win.webContents.send('metadata-changed', nextMetadata)
        })
      }

      // Detail click target lives in App state from launch; without a broadcast
      // a Settings change only takes effect after restart.
      const previousClickMode = previousInterface?.detailClickSearchMode === 'library' ? 'library' : 'browse'
      const nextClickMode = nextSettings?.Interface?.detailClickSearchMode === 'library' ? 'library' : 'browse'
      if (previousClickMode !== nextClickMode) {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) win.webContents.send('detail-click-search-mode-changed', { mode: nextClickMode })
        })
      }

      return { success: true }
    } catch (err) {
      console.error('save-settings error:', err)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('get-nsfw-status', async () => {
    return {
      configured: ctx.nsfwConfigured === true,
      enabled: ctx.appConfig?.NSFW?.enabled === true,
    }
  })

  ipcMain.handle('set-nsfw-enabled', async (event, enabled) => {
    try {
      const nextEnabled = enabled === true
      const nextSettings = {
        ...ctx.appConfig,
        NSFW: { ...(ctx.appConfig?.NSFW || {}), enabled: nextEnabled },
      }
      ctx.appConfig = nextSettings
      ctx.nsfwConfigured = true
      fs.writeFileSync(ctx.configPath, ini.stringify(nextSettings))
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) win.webContents.send('nsfw-changed', { enabled: nextEnabled })
      })
      return { success: true, enabled: nextEnabled }
    } catch (err) {
      console.error('set-nsfw-enabled error:', err)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('get-saved-filters', async () => {
    const data = await readSavedFiltersFile()
    return data.filters
      .map(normalizeSavedFilter)
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name))
  })

  ipcMain.handle('save-saved-filter', async (event, filter) => {
    try {
      const data = await readSavedFiltersFile()
      const cleanFilter = normalizeSavedFilter({
        ...filter,
        id:
          filter?.id ||
          `filter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: String(filter?.name || '').trim(),
        builtIn: false,
        filters: normalizeSavedFilterState(filter?.filters),
      })
      if (!cleanFilter?.name) {
        return { success: false, error: 'Filter name is required' }
      }
      const normalizedExisting = data.filters.map(normalizeSavedFilter).filter(Boolean)
      const existingIndex = normalizedExisting.findIndex((item) => item.id === cleanFilter.id)
      const nextFilters = [...normalizedExisting]
      if (existingIndex >= 0) nextFilters[existingIndex] = cleanFilter
      else nextFilters.push(cleanFilter)
      await writeSavedFiltersFile({ ...data, filters: nextFilters })
      return { success: true, filter: cleanFilter }
    } catch (err) {
      console.error('save-saved-filter error:', err)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('delete-saved-filter', async (event, id) => {
    try {
      const data = await readSavedFiltersFile()
      await writeSavedFiltersFile({
        ...data,
        filters: data.filters.filter((filter) => filter.id !== id),
      })
      return { success: true }
    } catch (err) {
      console.error('delete-saved-filter error:', err)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('save-emulator-config', async (event, emulator) => {
    return await ctx.saveEmulatorConfig(emulator)
  })

  ipcMain.handle('get-emulator-config', async () => {
    return await ctx.getEmulatorConfig()
  })

  // Takes { key, matchType } rather than a bare extension: an extension
  // mapping and a file-name mapping can share a key string, so without the
  // type this deletes whichever row it happens to reach first. A plain
  // string is still accepted — that payload only ever meant an extension.
  ipcMain.handle('remove-emulator-config', async (event, payload) => {
    const isLegacy = typeof payload === 'string'
    const key = isLegacy ? payload : payload?.key
    const matchType = isLegacy ? 'extension' : payload?.matchType
    return await ctx.removeEmulatorConfig(key, matchType)
  })

  // Manual re-run of the startup lookup, for the Detect button next to the
  // 7-Zip path in Settings -> Library. verify: true here (unlike startup) because
  // the user is watching and a path that turns out not to run is worse than a
  // second of spawning; overwrite: true because clicking Detect is an explicit
  // request to replace whatever is in the field.
  ipcMain.handle('detect-seven-zip', async () => {
    try {
      const detected = await detectSevenZipPath({ verify: true })
      if (!detected) return { success: false, path: '' }
      const current = ctx.appConfig || {}
      ctx.appConfig = {
        ...current,
        Library: { ...(current.Library || {}), sevenZipPath: detected },
      }
      fs.writeFileSync(ctx.configPath, ini.stringify(ctx.appConfig))
      return { success: true, path: detected }
    } catch (err) {
      console.error('detect-seven-zip error:', err)
      return { success: false, path: '', error: err.message }
    }
  })
}
