// src/renderer.js
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isWindows: () => process.platform === "win32",
  isLinux: () => process.platform === "linux",
  // Ask the main process to locate an installed 7-Zip (registry, well-known
  // folders, then PATH) and save it to Library.sevenZipPath. Backs the Detect
  // button in Settings -> Library; the same lookup runs automatically on first
  // launch, so the button is only needed after installing 7-Zip mid-session.
  detectSevenZip: () => ipcRenderer.invoke("detect-seven-zip"),
  // Kept for the settings UI's placeholder hint only. The real lookup lives in
  // electron/utils/sevenZipDetect.js — do not treat this short list as the
  // source of truth for where 7-Zip can be installed.
  getDefault7zPaths: () => {
    if (process.platform === "win32") {
      return [
        "C:\\Program Files\\7-Zip\\7z.exe",
        "C:\\Program Files (x86)\\7-Zip\\7z.exe",
      ];
    } else if (process.platform === "linux") {
      return ["/usr/bin/7z", "/usr/bin/7zz", "/usr/local/bin/7z"];
    }
    return [];
  },
  addGame: (game) => ipcRenderer.invoke("add-game", game),
  clearLastTracked: () => ipcRenderer.invoke("clear-last-tracked"),
  getGame: (id) => {
    console.log("Invoking getGame for recordId:", id);
    return ipcRenderer.invoke("get-game", id);
  },
  getGames: (offset, limit, options) => {
    if (offset && typeof offset === "object") {
      return ipcRenderer.invoke("get-games", offset);
    }
    return ipcRenderer.invoke("get-games", { offset, limit, options });
  },
  getCatalogGames: (args = {}) => ipcRenderer.invoke("get-catalog-games", args),
  getCatalogCount: (args = {}) => ipcRenderer.invoke("get-catalog-count", args),
  getCatalogEntry: (ref) => ipcRenderer.invoke("get-catalog-entry", ref),
  addWishlistEntry: (entry) => ipcRenderer.invoke("wishlist-add", entry),
  removeWishlistEntry: (identity) =>
    ipcRenderer.invoke("wishlist-remove", identity),
  toggleWishlistEntry: (entry) => ipcRenderer.invoke("wishlist-toggle", entry),
  isWishlistEntry: (identity) => ipcRenderer.invoke("wishlist-check", identity),
  getWishlistEntries: () => ipcRenderer.invoke("wishlist-list"),
  getWishlistEntryIdentities: () => ipcRenderer.invoke("wishlist-identities"),
  addBlacklistEntry: (entry) => ipcRenderer.invoke("blacklist-add", entry),
  removeBlacklistEntry: (identity) =>
    ipcRenderer.invoke("blacklist-remove", identity),
  getBlacklistEntries: () => ipcRenderer.invoke("blacklist-list"),
  validateLibraryPaths: () => ipcRenderer.invoke("validate-library-paths"),
  removeGame: (id) => ipcRenderer.invoke("remove-game", id),
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  checkAppUpdate: () => ipcRenderer.invoke("check-app-update"),
  getAppUpdateState: () => ipcRenderer.invoke("get-app-update-state"),
  downloadAppUpdate: () => ipcRenderer.invoke("download-app-update"),
  downloadAndInstallAppUpdate: () =>
    ipcRenderer.invoke("download-and-install-app-update"),
  installAppUpdate: () => ipcRenderer.invoke("install-app-update"),
  checkDbUpdates: () => ipcRenderer.invoke("check-db-updates"),
  minimizeWindow: () => ipcRenderer.invoke("minimize-window"),
  maximizeWindow: () => ipcRenderer.invoke("maximize-window"),
  closeWindow: () => {
    console.log("Invoking closeWindow");
    return ipcRenderer.invoke("close-window");
  },
  quitApp: () => ipcRenderer.invoke("quit-app"),
  selectFile: () => {
    console.log("Invoking selectFile");
    return ipcRenderer.invoke("select-file");
  },
  selectFiles: (options) => ipcRenderer.invoke("select-files", options),
  selectDirectory: (options) => {
    console.log("Invoking selectDirectory");
    return ipcRenderer.invoke("select-directory", options);
  },
  checkPath: (p) => ipcRenderer.invoke("check-path", p),
  getVersion: () => ipcRenderer.invoke("get-version"),
  openSettings: (options) => ipcRenderer.invoke("open-settings", options),
  onStartSettingsTour: (cb) => {
    const handler = () => cb()
    ipcRenderer.on("start-settings-tour", handler)
    return () => ipcRenderer.removeListener("start-settings-tour", handler)
  },
  onSettingsTab: (callback) => {
    const handler = (event, tab) => callback(tab)
    ipcRenderer.on("settings-tab", handler)
    return () => ipcRenderer.removeListener("settings-tab", handler)
  },
  openImporter: (source) => {
    console.log(`Invoking openImporter with source: ${source}`);
    return ipcRenderer.invoke("open-importer", source);
  },
  onImportSource: (callback) => {
    console.log("Registering onImportSource listener");
    ipcRenderer.on("import-source", (event, source) => callback(source));
  },
  getConfig: () => ipcRenderer.invoke("get-settings"),
  saveSettings: (settings) => ipcRenderer.invoke("save-settings", settings),
  // NSFW / adult-content ("Browse mode") opt-in. getNsfwStatus's
  // `configured` flag tells the renderer whether the user has ever been
  // asked the opt-in prompt before — distinct from `enabled`, their actual
  // current answer. See electron/ipc/settings.js + main.js's
  // nsfwConfigured for how `configured` is derived from the raw config.ini.
  getNsfwStatus: () => ipcRenderer.invoke("get-nsfw-status"),
  setNsfwEnabled: (enabled) => ipcRenderer.invoke("set-nsfw-enabled", enabled),
  onNsfwChanged: (callback) => {
    ipcRenderer.on("nsfw-changed", (event, data) => callback(data));
    return () => ipcRenderer.removeAllListeners("nsfw-changed");
  },
  getSavedFilters: () => ipcRenderer.invoke("get-saved-filters"),
  saveSavedFilter: (filter) => ipcRenderer.invoke("save-saved-filter", filter),
  deleteSavedFilter: (id) => ipcRenderer.invoke("delete-saved-filter", id),
  startScan: (params) => ipcRenderer.invoke("start-scan", params),
  cancelScan: () => ipcRenderer.invoke("cancel-scan"),
  searchAtlasByF95Id: (f95Id) =>
    ipcRenderer.invoke("search-atlas-by-f95-id", f95Id),
  searchAtlasByLewdCornerId: (lcId) =>
    ipcRenderer.invoke("search-atlas-by-lewdcorner-id", lcId),
  searchAtlas: (title, creator) =>
    ipcRenderer.invoke("search-atlas", { title, creator }),
  addAtlasMapping: (recordId, atlasId) =>
    ipcRenderer.invoke("add-atlas-mapping", { recordId, atlasId }),
  getManualMappings: (recordId) =>
    ipcRenderer.invoke("get-manual-mappings", recordId),
  runDbAudit: () => ipcRenderer.invoke("run-db-audit"),
  getCatalogIndexStatus: () => ipcRenderer.invoke("get-catalog-index-status"),
  rebuildCatalogIndex: () => ipcRenderer.invoke("rebuild-catalog-index"),
  runClientAudit: () => ipcRenderer.invoke("run-client-audit"),
  repairClientAuditSection: (sectionId) =>
    ipcRenderer.invoke("repair-client-audit-section", sectionId),
  auditSeasonMerges: () => ipcRenderer.invoke("audit-season-merges"),
  applySeasonMerge: (atlasId, survivorRecordId) =>
    ipcRenderer.invoke("apply-season-merge", { atlasId, survivorRecordId }),
  applyAllSeasonMerges: () => ipcRenderer.invoke("apply-all-season-merges"),
  getInvalidMappingCount: () => ipcRenderer.invoke("get-invalid-mapping-count"),
  setManualMappings: (recordId, mappings) =>
    ipcRenderer.invoke("set-manual-mappings", { recordId, mappings }),
  findF95Id: (atlasId) => ipcRenderer.invoke("find-f95-id", atlasId),
  getAtlasData: (atlasId) => ipcRenderer.invoke("get-atlas-data", atlasId),
  checkRecordExist: (params) =>
    ipcRenderer.invoke("check-record-exist", params),
  getImportRecordStatus: (game) =>
    ipcRenderer.invoke("get-import-record-status", game),
  getReplaceVersionOptions: (params) =>
    ipcRenderer.invoke("get-replace-version-options", params),
  resolveImportMatches: (games) =>
    ipcRenderer.invoke("resolve-import-matches", games),
  importGames: (params) => ipcRenderer.invoke("import-games", params),
  scanRenpySaves: (params) => ipcRenderer.invoke("scan-renpy-saves", params),
  selectRenpySaveDirectory: () =>
    ipcRenderer.invoke("select-renpy-save-directory"),
  importRenpySaveGames: (games) =>
    ipcRenderer.invoke("import-renpy-save-games", games),
  selectCatalogImportSource: () =>
    ipcRenderer.invoke("select-catalog-import-source"),
  importCatalogEntry: (params) => ipcRenderer.invoke("import-catalog-entry", params),
  importLocalGameVersion: (params) =>
    ipcRenderer.invoke("import-local-game-version", params),
  getDroppedFilePath: (file) => {
    const webUtilsPath = webUtils?.getPathForFile?.(file) || "";
    const fallbackPath = file?.path || "";
    const resolvedPath = webUtilsPath || fallbackPath || "";
    console.log("Dropped file path diagnostics", {
      name: file?.name || "",
      type: file?.type || "",
      extension: file?.name?.includes(".") ? file.name.split(".").pop() : "",
      webUtilsReturnedPath: Boolean(webUtilsPath),
      fallbackPathExisted: Boolean(fallbackPath),
      resolvedPath: Boolean(resolvedPath),
    });
    return resolvedPath;
  },
  cancelImport: () => ipcRenderer.invoke("cancel-import"),
  log: (message) => ipcRenderer.invoke("log", message),
  sendUpdateProgress: (progress) =>
    ipcRenderer.invoke("report-update-progress", progress),
  getAvailableBannerTemplates: () =>
    ipcRenderer.invoke("get-available-banner-templates"),
  getAvailableThemes: () => ipcRenderer.invoke("get-available-themes"),
  saveTheme: (theme, options) => ipcRenderer.invoke("save-theme", theme, options),
  getSystemFonts: () => ipcRenderer.invoke("get-system-fonts"),

  // ─── FIXED: Added missing banner template getter ────────────────────────
  getSelectedBannerTemplate: () =>
    ipcRenderer.invoke("get-selected-banner-template"),

  setSelectedBannerTemplate: (template) =>
    ipcRenderer.invoke("set-selected-banner-template", template),
  getCustomBannerLayout: () =>
    ipcRenderer.invoke("get-custom-banner-layout"),
  setCustomBannerLayout: (layout) =>
    ipcRenderer.invoke("set-custom-banner-layout", layout),
  getUserBannerLayouts: () =>
    ipcRenderer.invoke("get-user-banner-layouts"),
  setUserBannerLayouts: (presets) =>
    ipcRenderer.invoke("set-user-banner-layouts", presets),
  exportBannerLayoutPreset: (defaultName, preset) =>
    ipcRenderer.invoke("export-banner-layout-preset", defaultName, preset),
  importBannerLayoutPreset: () =>
    ipcRenderer.invoke("import-banner-layout-preset"),

  // ─── FIXED: Added missing external URL opener for Update Available button ──
  openExternalUrl: (url) => ipcRenderer.invoke("open-external-url", url),
  listBrowsers: () => ipcRenderer.invoke("browsers-list"),
  selectCustomBrowser: () => ipcRenderer.invoke("select-custom-browser"),
  launchGame: (data) => ipcRenderer.invoke("launch-game", data),
  openGameFolder: (data) => ipcRenderer.invoke("open-game-folder", data),
  openGameImageFolder: (recordId) =>
    ipcRenderer.invoke("open-game-image-folder", recordId),
  openGameProperties: (recordId, tab) =>
    ipcRenderer.invoke("open-game-properties", recordId, tab),
  setGameFavorite: (recordId, isFavorite) =>
    ipcRenderer.invoke("set-game-favorite", { recordId, isFavorite }),
  setGamePlaystate: (recordId, playstate) =>
    ipcRenderer.invoke("set-game-playstate", { recordId, playstate }),
  setVersionPlaystate: (recordId, versionId, playstate) =>
    ipcRenderer.invoke("set-version-playstate", { recordId, versionId, playstate }),
  setGamePersonalRatings: (recordId, ratings) =>
    ipcRenderer.invoke("set-game-personal-ratings", { recordId, ratings }),

  saveEmulatorConfig: (config) =>
    ipcRenderer.invoke("save-emulator-config", config),
  getEmulatorConfig: () => ipcRenderer.invoke("get-emulator-config"),
  removeEmulatorConfig: (key, matchType = "extension") =>
    ipcRenderer.invoke("remove-emulator-config", { key, matchType }),
  getPreviews: (recordId, sourceAppId = null) => {
    console.log("Invoking getPreviews for recordId:", recordId, "appid:", sourceAppId);
    return ipcRenderer.invoke("get-previews", { recordId, sourceAppId });
  },
  getPreviewsMeta: (recordId, sourceAppId = null) => {
    return ipcRenderer.invoke("get-previews-meta", { recordId, sourceAppId });
  },
  getSteamMovieThumbnails: (recordId, sourceAppId = null) =>
    ipcRenderer.invoke("get-steam-movie-thumbnails", { recordId, sourceAppId }),
  getBrowsePreviewUrls: (record) =>
    ipcRenderer.invoke("get-browse-preview-urls", record),
  ensureSteamBrowseMedia: (appId) =>
    ipcRenderer.invoke("ensure-steam-browse-media", { appId }),
  updateBanners: (recordId) => {
    console.log("Invoking updateBanners for recordId:", recordId);
    return ipcRenderer.invoke("update-banners", recordId);
  },
  updatePreviews: (recordId) => {
    console.log("Invoking updatePreviews for recordId:", recordId);
    return ipcRenderer.invoke("update-previews", recordId);
  },
  refreshGameMedia: (recordId, options = {}) => {
    console.log("Invoking refreshGameMedia for recordId:", recordId, options);
    return ipcRenderer.invoke("refresh-game-media", { recordId, mode: options.mode || "all" });
  },
  refreshMediaLibrary: (options = {}) => {
    console.log("Invoking refreshMediaLibrary", options);
    return ipcRenderer.invoke("refresh-media-library", { mode: options.mode || "all" });
  },
  onRefreshMediaProgress: (callback) => {
    ipcRenderer.on("refresh-media-progress", (event, data) => callback(data));
  },
  removeRefreshMediaProgressListener: () => {
    ipcRenderer.removeAllListeners("refresh-media-progress");
  },
  onMediaRateLimited: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on("media-rate-limited", handler);
    return () => ipcRenderer.removeListener("media-rate-limited", handler);
  },
  convertAndSaveBanner: (recordId, filePath, options = {}) => {
    console.log(
      "Invoking convertAndSaveBanner for recordId:",
      recordId,
      "filePath:",
      filePath,
    );
    return ipcRenderer.invoke("convert-and-save-banner", {
      recordId,
      filePath,
      ...options,
    });
  },
  convertAndSaveBannerFromUrl: (recordId, id, url) => {
    console.log("Invoking convertAndSaveBannerFromUrl for recordId:", recordId, "url:", url);
    return ipcRenderer.invoke("convert-and-save-banner-from-url", {
      recordId,
      id,
      url,
    });
  },
  addCustomPreviews: (recordId, items) => {
    console.log("Invoking addCustomPreviews for recordId:", recordId, "items:", items?.length);
    return ipcRenderer.invoke("add-custom-previews", { recordId, items });
  },
  addCustomPreviewFromUrl: (recordId, id, url) => {
    console.log("Invoking addCustomPreviewFromUrl for recordId:", recordId, "url:", url);
    return ipcRenderer.invoke("add-custom-preview-from-url", { recordId, id, url });
  },
  pasteImageFromClipboard: (recordId, id) => ipcRenderer.invoke("paste-image-from-clipboard", { recordId, id }),
  onCustomMediaProgress: (callback) => {
    ipcRenderer.on("custom-media-progress", (event, data) => callback(data));
  },
  removeCustomMediaProgressListener: (callback) => {
    ipcRenderer.removeListener("custom-media-progress", callback);
  },
  updateGame: (game) => {
    console.log("Invoking updateGame with game data:", game);
    return ipcRenderer.invoke("update-game", game);
  },
  // Per-field custom metadata: which fields the user has overridden, what each
  // would inherit if cleared, and clearing one field or all of them.
  getGameOverrides: (recordId) =>
    ipcRenderer.invoke("get-game-overrides", recordId),
  clearGameOverrides: (recordId, fields = null) =>
    ipcRenderer.invoke("clear-game-overrides", { recordId, fields }),
  validateGameOverrides: (options = {}) =>
    ipcRenderer.invoke("validate-game-overrides", options),
  // One-shot summary of the startup custom-metadata repair (null if nothing
  // was changed). Reading it clears it on the main-process side.
  getStartupRepairSummary: () =>
    ipcRenderer.invoke("get-startup-repair-summary"),
  updateVersion: (version, record_id) => {
    console.log("Invoking updateVersion with version data:", version);
    return ipcRenderer.invoke("update-version", version, record_id);
  },
  setSelectedGameVersion: (recordId, versionId) =>
    ipcRenderer.invoke("set-selected-game-version", { recordId, versionId }),
  recalculateVersionSize: (params) =>
    ipcRenderer.invoke("recalculate-version-size", params),
  onWindowStateChanged: (callback) => {
    ipcRenderer.on("window-state-changed", (event, state) => callback(state));
  },
  onAppearanceChanged: (callback) => {
    ipcRenderer.on("appearance-changed", (event, appearance) => callback(appearance));
    return () => ipcRenderer.removeAllListeners("appearance-changed");
  },
  onShortcutsChanged: (callback) => {
    const handler = (event, bindings) => callback(bindings);
    ipcRenderer.on("shortcuts-changed", handler);
    return () => ipcRenderer.removeListener("shortcuts-changed", handler);
  },
  // Theme Builder live preview — see electron/ipc/themes.js. Sent only
  // while a Theme Builder window is open, to every OTHER window, as the
  // person edits the draft theme; 'ended' fires once when that window
  // closes (however it closes), telling receivers to drop the draft and
  // go back to whatever theme is actually persisted (e.g. by re-applying
  // their own current theme/layout state, already held in ThemeProvider).
  onThemePreviewChanged: (callback) => {
    ipcRenderer.on("theme-preview-changed", (event, draftTheme) => callback(draftTheme));
    return () => ipcRenderer.removeAllListeners("theme-preview-changed");
  },
  onThemePreviewEnded: (callback) => {
    ipcRenderer.on("theme-preview-ended", () => callback());
    return () => ipcRenderer.removeAllListeners("theme-preview-ended");
  },
  // Fired (to every window) whenever the set of theme files on disk
  // changes — currently after the Theme Builder saves a new/updated theme.
  // Lets each window's ThemeProvider re-read the available theme list so a
  // newly created theme appears in the Appearance picker without a restart.
  onThemesChanged: (callback) => {
    ipcRenderer.on("themes-changed", () => callback());
    return () => ipcRenderer.removeAllListeners("themes-changed");
  },
  openThemeBuilder: () => ipcRenderer.invoke("open-theme-builder"),
  openBannerEditor: () => ipcRenderer.invoke("open-banner-editor"),
  listSubfolders: (dirPath) => ipcRenderer.invoke("list-subfolders", dirPath),
  openImporterHelp: () => ipcRenderer.invoke("open-importer-help"),
  // External library imports (F95Checker etc). Reachable from Settings ->
  // Import; they open the normal importer window with a source id.
  // ── Download manager ──────────────────────────────────────────────────
  downloadsList: (options) => ipcRenderer.invoke("downloads-list", options),
  downloadsEnqueue: (payload) => ipcRenderer.invoke("downloads-enqueue", payload),
  downloadsAction: (params) => ipcRenderer.invoke("downloads-action", params),
  downloadsRemove: (params) => ipcRenderer.invoke("downloads-remove", params),
  downloadsReorder: (params) => ipcRenderer.invoke("downloads-reorder", params),
  downloadsClearFinished: () => ipcRenderer.invoke("downloads-clear-finished"),
  downloadsReveal: (params) => ipcRenderer.invoke("downloads-reveal", params),
  downloadsFolder: () => ipcRenderer.invoke("downloads-folder"),
  downloadsOpenFolder: () => ipcRenderer.invoke("downloads-open-folder"),
  downloadsAttachFile: (params) => ipcRenderer.invoke("downloads-attach-file", params),
  downloadsResolveMasked: (params) => ipcRenderer.invoke("downloads-resolve-masked", params),
  downloadsListFolder: (params) => ipcRenderer.invoke("downloads-list-folder", params),
  downloadsInstall: (params) => ipcRenderer.invoke("downloads-install", params),
  downloadsSuggestVersion: (params) => ipcRenderer.invoke("downloads-suggest-version", params),
  hostsList: () => ipcRenderer.invoke("hosts-list"),
  hostsSaveAccount: (params) => ipcRenderer.invoke("hosts-save-account", params),
  hostsRemoveAccount: (params) => ipcRenderer.invoke("hosts-remove-account", params),
  hostsQuota: (params) => ipcRenderer.invoke("hosts-quota", params),
  hostsMegaSelfTest: () => ipcRenderer.invoke("hosts-mega-selftest"),
  updateLinksGet: (params) => ipcRenderer.invoke("update-links-get", params),
  updateLinksClearCache: (params) => ipcRenderer.invoke("update-links-clear-cache", params),
  // Clears Chromium's HTTP disk cache, the "web" cache of streamed remote
  // media behind Settings -> Metadata's "Clear image cache" row. Scoped to
  // "web" to avoid name clashes with Atlas-native caches and the external
  // browser setting. Downloaded files are unaffected.
  clearWebImageCache: () => ipcRenderer.invoke("media-web-image-cache-clear"),
  // Approximate on-disk size of that cache, for the same settings row.
  getWebImageCacheInfo: () => ipcRenderer.invoke("media-web-image-cache-info"),
  lcLinksGet: (params) => ipcRenderer.invoke("lewdcorner-links-get", params),
  lcLinksClearCache: (params) => ipcRenderer.invoke("lewdcorner-links-clear-cache", params),
  // Field switch used to re-run a CF challenge on demand; one-shot from the
  // debug console, no UI.
  downloadsClearResolverSession: () => ipcRenderer.invoke("downloads-clear-resolver-session"),
  // Each returns its own unsubscribe function so a remounting panel does not
  // stack duplicate listeners.
  onDownloadAdded: (cb) => {
    const handler = (event, item) => cb(item)
    ipcRenderer.on("download-added", handler)
    return () => ipcRenderer.removeListener("download-added", handler)
  },
  onDownloadUpdated: (cb) => {
    const handler = (event, item) => cb(item)
    ipcRenderer.on("download-updated", handler)
    return () => ipcRenderer.removeListener("download-updated", handler)
  },
  onDownloadRemoved: (cb) => {
    const handler = (event, payload) => cb(payload)
    ipcRenderer.on("download-removed", handler)
    return () => ipcRenderer.removeListener("download-removed", handler)
  },
  onDownloadComplete: (cb) => {
    const handler = (event, item) => cb(item)
    ipcRenderer.on("download-complete", handler)
    return () => ipcRenderer.removeListener("download-complete", handler)
  },
  onDownloadsChanged: (cb) => {
    const handler = (event, payload) => cb(payload)
    ipcRenderer.on("downloads-changed", handler)
    return () => ipcRenderer.removeListener("downloads-changed", handler)
  },
  onDownloadsSummary: (cb) => {
    const handler = (event, payload) => cb(payload)
    ipcRenderer.on("downloads-summary", handler)
    return () => ipcRenderer.removeListener("downloads-summary", handler)
  },
  listExternalLibraries: () => ipcRenderer.invoke("list-external-libraries"),
  describeExternalLibrary: (id) => ipcRenderer.invoke("describe-external-library", id),
  selectExternalLibraryFile: (id) => ipcRenderer.invoke("select-external-library-file", id),
  scanExternalLibrary: (params) => ipcRenderer.invoke("scan-external-library", params),
  addImportWishlistEntries: (games) =>
    ipcRenderer.invoke("add-import-wishlist-entries", games),
  captureScreens: () => ipcRenderer.invoke("capture-screens"),
  openThemesFolder: () => ipcRenderer.invoke("open-themes-folder"),
  openBannersFolder: () => ipcRenderer.invoke("open-banners-folder"),
  broadcastThemePreview: (draftTheme) => ipcRenderer.invoke("broadcast-theme-preview", draftTheme),
  onBannerLayoutUpdated: (callback) => {
    ipcRenderer.on("banner-layout-updated", () => callback());
    return () => ipcRenderer.removeAllListeners("banner-layout-updated");
  },
  onMetadataChanged: (callback) => {
    ipcRenderer.on("metadata-changed", (event, metadata) => callback(metadata));
    return () => ipcRenderer.removeAllListeners("metadata-changed");
  },
  onDetailClickSearchModeChanged: (callback) => {
    ipcRenderer.on("detail-click-search-mode-changed", (event, data) => callback(data));
    return () => ipcRenderer.removeAllListeners("detail-click-search-mode-changed");
  },
  // Fired by the browser-extension RPC server after it writes a wishlist
  // entry, so an already-open library reflects the change without a restart.
  onWishlistUpdated: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("wishlist-updated", handler);
    return () => ipcRenderer.removeListener("wishlist-updated", handler);
  },
  onBlacklistUpdated: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("blacklist-updated", handler);
    return () => ipcRenderer.removeListener("blacklist-updated", handler);
  },
  onLastTrackedCleared: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("last-tracked-cleared", handler);
    return () => ipcRenderer.removeListener("last-tracked-cleared", handler);
  },
  onDbUpdateProgress: (callback) => {
    ipcRenderer.on("db-update-progress", (event, progress) =>
      callback(progress),
    );
  },
  // Returns its own unsubscriber rather than relying on removeAllListeners, so
  // a Settings window closing cannot tear down a listener the main library
  // window still holds for the same channel.
  onCatalogIndexProgress: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("catalog-index-progress", handler);
    return () => ipcRenderer.removeListener("catalog-index-progress", handler);
  },
  deleteBanner: (recordId) => {
    console.log("Invoking deleteBanner for recordId:", recordId);
    return ipcRenderer.invoke("delete-banner", recordId);
  },
  deletePreviews: (recordId) => {
    console.log("Invoking deletePreviews for recordId:", recordId);
    return ipcRenderer.invoke("delete-previews", recordId);
  },
  deleteCustomPreviews: (recordId) => {
    console.log("Invoking deleteCustomPreviews for recordId:", recordId);
    return ipcRenderer.invoke("delete-custom-previews", recordId);
  },
  reorderPreviews: (recordId, orderedPaths) => {
    console.log("Invoking reorderPreviews for recordId:", recordId);
    return ipcRenderer.invoke("reorder-previews", { recordId, orderedPaths });
  },
  clearPreviewSort: (recordId) => {
    console.log("Invoking clearPreviewSort for recordId:", recordId);
    return ipcRenderer.invoke("clear-preview-sort", recordId);
  },
  onScanProgress: (callback) =>
    ipcRenderer.on("scan-progress", (event, progress) => callback(progress)),
  onScanComplete: (callback) =>
    ipcRenderer.on("scan-complete", (event, game) => callback(game)),
  onScanCompleteFinal: (callback) =>
    ipcRenderer.on("scan-complete-final", (event, games) => callback(games)),
  onImportProgress: (callback) =>
    ipcRenderer.on("import-progress", (event, progress) => callback(progress)),
  onGameImported: (callback) => ipcRenderer.on("game-imported", callback),
  onGameUpdated: (callback) => {
    ipcRenderer.on("game-updated", callback);
    return () => ipcRenderer.removeListener("game-updated", callback);
  },
  onImportComplete: (callback) => ipcRenderer.on("import-complete", callback),
  // Per-game import failures. The wizard closes as soon as an import starts, so
  // these are surfaced by the main window instead of an alert in the wizard.
  onImportFailed: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("import-failed", handler);
    return () => ipcRenderer.removeListener("import-failed", handler);
  },
  // Live launch state for a game: { recordId, version, running, tracked }.
  onGameRunState: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("game-run-state", handler);
    return () => ipcRenderer.removeListener("game-run-state", handler);
  },
  getRunningGames: () => ipcRenderer.invoke("get-running-games"),

  // ── Tag overrides ────────────────────────────────────────────────────────
  // getTagState returns { tags, catalogTags, overridden, added, removed } so the
  // editor can seed from the current list and show what reset would restore.
  getTagState: (recordId) => ipcRenderer.invoke("get-tag-state", recordId),
  setTagOverride: (payload) => ipcRenderer.invoke("set-tag-override", payload),
  resetTagOverride: (recordId) => ipcRenderer.invoke("reset-tag-override", recordId),
  // Autocomplete source, ordered by how often each tag is used.
  getKnownTags: () => ipcRenderer.invoke("get-known-tags"),
  // Applies add/remove on top of each record's own list rather than a shared
  // snapshot, so bulk tagging never flattens games onto one tag list.
  bulkEditTags: (payload) => ipcRenderer.invoke("bulk-edit-tags", payload),

  // ── Data location ────────────────────────────────────────────────────────
  // Atlas keeps its data in <installDir>/data with no AppData fallback. These
  // back the client check: report where data lives and whether it is writable,
  // repair the folder permissions, and move data from the old AppData location.
  getDataLocationStatus: () => ipcRenderer.invoke("get-data-location-status"),
  repairDataPermissions: () => ipcRenderer.invoke("repair-data-permissions"),
  migrateLegacyData: () => ipcRenderer.invoke("migrate-legacy-data"),

  // ── Collections ──────────────────────────────────────────────────────────
  // Steam-style user groupings of local library titles. "Uncategorized" is
  // derived (a title in zero collections) and has no id of its own.
  getCollections: () => ipcRenderer.invoke("get-collections"),
  getCollectionsForGame: (recordId) =>
    ipcRenderer.invoke("get-collections-for-game", recordId),
  createCollection: (payload) => ipcRenderer.invoke("create-collection", payload),
  renameCollection: (payload) => ipcRenderer.invoke("rename-collection", payload),
  setCollectionColor: (payload) => ipcRenderer.invoke("set-collection-color", payload),
  deleteCollection: (collectionId) =>
    ipcRenderer.invoke("delete-collection", collectionId),
  addGameToCollection: (payload) =>
    ipcRenderer.invoke("add-game-to-collection", payload),
  removeGameFromCollection: (payload) =>
    ipcRenderer.invoke("remove-game-from-collection", payload),
  reorderCollections: (orderedIds) =>
    ipcRenderer.invoke("reorder-collections", orderedIds),
  // Fired when the "+ New Collection" entry in a native context menu is
  // chosen: the main process can't prompt for a name, so the renderer opens
  // its create dialog and adds the game once saved.
  onCollectionCreateRequested: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("collection-create-requested", handler);
    return () => ipcRenderer.removeListener("collection-create-requested", handler);
  },
  onCollectionRenameRequested: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("collection-rename-requested", handler);
    return () => ipcRenderer.removeListener("collection-rename-requested", handler);
  },
  // "Rate this game" chosen in a native context menu; the renderer owns the modal.
  // Runs one context-menu action. Used by the custom React menu; the payload is
  // the same `data` object the native menu templates carry.
  runContextAction: (data) => ipcRenderer.invoke("run-context-action", data),
  onRateTitleRequested: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("rate-title-requested", handler);
    return () => ipcRenderer.removeListener("rate-title-requested", handler);
  },
  onCollectionBulkTagRequested: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("collection-bulk-tag-requested", handler);
    return () => ipcRenderer.removeListener("collection-bulk-tag-requested", handler);
  },
  onCollectionDeleteRequested: (callback) => {
    const handler = (event, payload) => callback(payload);
    ipcRenderer.on("collection-delete-requested", handler);
    return () => ipcRenderer.removeListener("collection-delete-requested", handler);
  },
  onCollectionsChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on("collections-changed", handler);
    return () => ipcRenderer.removeListener("collections-changed", handler);
  },
  onLibraryValidationProgress: (callback) =>
    ipcRenderer.on("library-validation-progress", (event, progress) =>
      callback(progress),
    ),
  // Fired once by the post-boot stale-exec repair, and only when it actually
  // changed rows. Repointing exec_path changes a version's installed/missing
  // state, so the grid needs to re-read rather than show stale badges until the
  // next launch.
  onLibraryExecPathsRepaired: (callback) => {
    const handler = (event, summary) => callback(summary);
    ipcRenderer.on("library-exec-paths-repaired", handler);
    return () => ipcRenderer.removeListener("library-exec-paths-repaired", handler);
  },
  onUpdateStatus: (callback) => {
    ipcRenderer.on("update-status", (event, status) => callback(status));
    return () => ipcRenderer.removeAllListeners("update-status");
  },
  removeUpdateStatusListener: () =>
    ipcRenderer.removeAllListeners("update-status"),
  removeAllListeners: (channel) => {
    const allowedChannels = new Set([
      "window-state-changed",
      "db-update-progress",
      "scan-progress",
      "scan-complete",
      "scan-complete-final",
      "import-source",
      "import-progress",
      "game-imported",
      "game-updated",
      "import-complete",
      "import-failed",
      "game-run-state",
      "collections-changed",
      "collection-create-requested",
      "collection-rename-requested",
      "collection-delete-requested",
      "collection-bulk-tag-requested",
      "rate-title-requested",
      "update-status",
      "appearance-changed",
      "shortcuts-changed",
      "settings-tab",
      "metadata-changed",
      "game-deleted",
      "library-validation-progress",
      "library-exec-paths-repaired",
      "wishlist-updated",
      "custom-media-progress",
    ]);

    if (allowedChannels.has(channel)) {
      ipcRenderer.removeAllListeners(channel);
    }
  },
  showContextMenu: (template) =>
    ipcRenderer.invoke("show-context-menu", template),
  requestGameData: () => ipcRenderer.invoke("request-game-data"),
  openDirectory: (path) => {
    console.log("Invoking openDirectory for path:", path);
    return ipcRenderer.invoke("open-directory", path);
  },
  onGameDetailsImportProgress: (callback) => {
    console.log("Registering game-details-import-progress listener");
    ipcRenderer.on("game-details-import-progress", (event, progress) =>
      callback(progress),
    );
  },
  removeGameDetailsImportProgressListener: (callback) => {
    console.log("Removing game-details-import-progress listener");
    ipcRenderer.removeListener("game-details-import-progress", callback);
  },
  onGameDetailsSelectTab: (callback) => {
    ipcRenderer.on("game-details-select-tab", callback);
  },
  removeGameDetailsSelectTabListener: (callback) => {
    ipcRenderer.removeListener("game-details-select-tab", callback);
  },
  startSteamScan: (params) => ipcRenderer.invoke("start-steam-scan", params),
  selectSteamDirectory: () => {
    console.log("Invoking selectSteamDirectory");
    return ipcRenderer.invoke("select-steam-directory");
  },
  onPromptSteamDirectory: (callback) => {
    console.log("Registering onPromptSteamDirectory listener");
    ipcRenderer.on("prompt-steam-directory", (event) => callback());
  },
  getSteamGameData: (steamId) =>
    ipcRenderer.invoke("get-steam-game-data", steamId),

  startGogScan: (params) => ipcRenderer.invoke("start-gog-scan", params),
  selectGogDirectory: () => {
    console.log("Invoking selectGogDirectory");
    return ipcRenderer.invoke("select-gog-directory");
  },
  onPromptGogDirectory: (callback) => {
    console.log("Registering onPromptGogDirectory listener");
    ipcRenderer.on("prompt-gog-directory", (event) => callback());
  },
  getGogGameData: (gogId) =>
    ipcRenderer.invoke("get-gog-game-data", gogId),

  // ── Site accounts (F95 / LewdCorner auth for gated media) ────────────────
  listAccounts: () => ipcRenderer.invoke("accounts-list"),
  verifyAccount: (payload) => ipcRenderer.invoke("accounts-verify", payload),
  verifyAccountBrowser: (payload) => ipcRenderer.invoke("accounts-verify-browser", payload),
  saveAccount: (payload) => ipcRenderer.invoke("accounts-save", payload),
  removeAccount: (payload) => ipcRenderer.invoke("accounts-remove", payload),
  getLcUserTier: (payload) => ipcRenderer.invoke("lewdcorner-tier", payload),
  // LewdCorner API key: write-only from the renderer; status never carries the key.
  lcApiKeyStatus: () => ipcRenderer.invoke("lewdcorner-api-key-status"),
  lcApiKeySet: (payload) => ipcRenderer.invoke("lewdcorner-api-key-set", payload),
  lcApiKeyClear: () => ipcRenderer.invoke("lewdcorner-api-key-clear"),

  // ── Steam (owned library) ───────────────────────────────────────────────
  steamStatus: () => ipcRenderer.invoke("steam-status"),
  steamSignIn: () => ipcRenderer.invoke("steam-signin"),
  steamSetKey: (payload) => ipcRenderer.invoke("steam-set-key", payload),
  steamDisconnect: () => ipcRenderer.invoke("steam-disconnect"),
  steamOwnedGames: (payload) => ipcRenderer.invoke("steam-owned-games", payload),
  // Manual add: search a storefront, then create a record from the chosen id.
  catalogSearch: (payload) => ipcRenderer.invoke("catalog-search", payload),
  manualAddGame: (payload) => ipcRenderer.invoke("manual-add-game", payload),
  manualAddPickFolder: () => ipcRenderer.invoke("manual-add-pick-folder"),
  steamAddOwnedGame: (payload) => ipcRenderer.invoke("steam-add-owned-game", payload),
  steamOwnedExisting: (payload) => ipcRenderer.invoke("steam-owned-existing", payload),
  steamCheckInstalled: (payload) => ipcRenderer.invoke("steam-check-installed", payload),
  steamAddOwnedBulk: (payload) => ipcRenderer.invoke("steam-add-owned-bulk", payload),
  onSteamBulkProgress: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("steam-bulk-progress", handler)
    return () => ipcRenderer.removeListener("steam-bulk-progress", handler)
  },

  // ────────────────────────────────────────────────────────────────
  //     METHODS FOR MOVE-TO-LIBRARY FEATURE (already added)
  // ────────────────────────────────────────────────────────────────
  getDefaultGameFolder: () => ipcRenderer.invoke("get-default-game-folder"),
  setDefaultGameFolder: (newPath) =>
    ipcRenderer.invoke("set-default-game-folder", newPath),

  getLibraryStats: () => ipcRenderer.invoke("get-library-stats"),
  countVersions: (recordId) => ipcRenderer.invoke("count-versions", recordId),
  deleteVersion: (params) => ipcRenderer.invoke("delete-version", params),
  deleteGameCompletely: (recordId) =>
    ipcRenderer.invoke("delete-game-completely", recordId),
  deleteTitle: (params) => ipcRenderer.invoke("delete-title", params),
  deleteFolderRecursive: (params) =>
    ipcRenderer.invoke("delete-folder-recursive", params),
  onGameDeleted: (callback) => {
    ipcRenderer.on("game-deleted", (event, recordId) => callback(recordId));
  },
  getUniqueFilterOptions: () => ipcRenderer.invoke("get-unique-filter-options"),
  getExtensionStatus: () => ipcRenderer.invoke("get-extension-status"),
  getExtensionPath: () => ipcRenderer.invoke("get-extension-path"),
  openExtensionFolder: () => ipcRenderer.invoke("open-extension-folder"),
  getExtensionToken: () => ipcRenderer.invoke("get-extension-token"),
  regenerateExtensionToken: () => ipcRenderer.invoke("regenerate-extension-token"),
  testExtensionConnection: () => ipcRenderer.invoke("test-extension-connection"),
  saveExtensionSettings: (settings) => ipcRenderer.invoke("save-extension-settings", settings),
});

contextBridge.exposeInMainWorld("electronIPC", {
  on: (channel, func) => {
    ipcRenderer.on(channel, (event, ...args) => func(...args));
  },
  send: (channel, data) => {
    ipcRenderer.send(channel, data);
  },
  // If needed: invoke, etc.
});
