import { useState, useEffect, useCallback } from 'react'
import { formatPercent, sanitizePercentText } from '../../utils/formatPercent.js'
import {
  DEFAULT_SEARCH_FIELD_IDS, SEARCH_FIELDS, SEARCH_FIELD_GROUPS,
  describeSearchFieldIds, normalizeSearchFieldIds, serializeSearchFieldIds,
} from '../../utils/searchFields.js'
import {
  addCustomBrowserPath, parseCustomBrowserId, removeCustomBrowserPath,
} from '../../utils/customBrowsers.js'

const PACKAGE_NOT_READY_CODE = 'UPDATE_PACKAGE_NOT_READY'

const Interface = () => {
  const [language, setLanguage] = useState("English");
  const [atlasStartup, setAtlasStartup] = useState("Do Nothing");
  const [gameStartup, setGameStartup] = useState("Do Nothing");
  const [browserId, setBrowserId] = useState("default");
  const [browsers, setBrowsers] = useState([]);
  const [customBrowserPaths, setCustomBrowserPaths] = useState([]);
  const [browserError, setBrowserError] = useState("");
  const [showDebugConsole, setShowDebugConsole] = useState(false);
  const [checkForAppUpdatesOnStartup, setCheckForAppUpdatesOnStartup] =
    useState(true);
  // Governs the "What's New" modal only. Independent of the update CHECK above:
  // one decides whether Atlas looks for a new version, this decides whether it
  // tells you what changed once you are running it.
  const [showReleaseNotesOnStartup, setShowReleaseNotesOnStartup] =
    useState(true);
  const [updateStatus, setUpdateStatus] = useState("idle");
  const [updateVersion, setUpdateVersion] = useState("");
  const [updatePercent, setUpdatePercent] = useState(0);
  const [updateError, setUpdateError] = useState("");
  const [appUpdateBranch, setAppUpdateBranch] = useState("stable");
  // NSFW / adult-content ("Browse mode") opt-in — mirrors the same setting
  // surfaced by the first-run prompt in App.jsx. See
  // electron/ipc/settings.js's get-nsfw-status / set-nsfw-enabled.
  const [nsfwEnabled, setNsfwEnabledState] = useState(false);
  // Default set of fields the search box looks at. Lives in [Search], not
  // [Interface], so it goes through its own save path below.
  const [searchFields, setSearchFields] = useState(() => [...DEFAULT_SEARCH_FIELD_IDS]);
  // Where a detail-view metadata click lands. Shift-click always goes to the
  // other one. Lives in [Interface], so it uses the saveSettings() helper.
  const [detailClickSearchMode, setDetailClickSearchMode] = useState("browse");

  const applyUpdateStatus = (status) => {
    if (!status?.status) return;
    setUpdateStatus(
      status.status === "error" && status.code === PACKAGE_NOT_READY_CODE
        ? "package_not_ready"
        : status.status,
    );
    if (status.version) setUpdateVersion(status.version);
    if (typeof status.percent === "number") {
      setUpdatePercent(status.percent);
    }
    if (status.branch === "stable" || status.branch === "nightly") {
      setAppUpdateBranch(status.branch);
    }
    if (status.error) setUpdateError(sanitizePercentText(status.error));
    else if (status.status !== "error") setUpdateError("");
  };

  useEffect(() => {
    Promise.all([window.electronAPI.getConfig(), window.electronAPI.listBrowsers?.()?.catch(() => undefined)]).then(([config, detected]) => {
      const interfaceSettings = config.Interface || {};
      setLanguage(interfaceSettings.language || "English");
      setAtlasStartup(interfaceSettings.atlasStartup || "Do Nothing");
      setGameStartup(interfaceSettings.gameStartup || "Do Nothing");
      setBrowserId(interfaceSettings.browserId || "default");
      setCustomBrowserPaths(Array.isArray(interfaceSettings.customBrowserPaths) ? interfaceSettings.customBrowserPaths : []);
      setBrowsers(Array.isArray(detected) ? detected : []);
      setShowDebugConsole(interfaceSettings.showDebugConsole || false);
      setCheckForAppUpdatesOnStartup(
        interfaceSettings.checkForAppUpdatesOnStartup ?? true,
      );
      setShowReleaseNotesOnStartup(
        interfaceSettings.showReleaseNotesOnStartup ?? true,
      );
      if (interfaceSettings.appUpdateBranch === "stable" || interfaceSettings.appUpdateBranch === "nightly") {
        setAppUpdateBranch(interfaceSettings.appUpdateBranch);
      }
      setSearchFields(normalizeSearchFieldIds(config.Search?.defaultFields));
      setDetailClickSearchMode(interfaceSettings.detailClickSearchMode === "library" ? "library" : "browse");
    });

    const removeUpdateListener = window.electronAPI.onUpdateStatus?.(
      applyUpdateStatus,
    );
    window.electronAPI.getAppUpdateState?.().then(applyUpdateStatus);

    window.electronAPI.getNsfwStatus?.().then((status) => {
      setNsfwEnabledState(status?.enabled === true);
    });
    const removeNsfwListener = window.electronAPI.onNsfwChanged?.((data) => {
      setNsfwEnabledState(data?.enabled === true);
    });

    return () => {
      if (typeof removeUpdateListener === "function") {
        removeUpdateListener();
      } else {
        window.electronAPI.removeUpdateStatusListener?.();
      }
      if (typeof removeNsfwListener === "function") removeNsfwListener();
    };
  }, []);

  const saveSettings = (updatedSettings) => {
    window.electronAPI.getConfig().then((config) => {
      const newConfig = {
        ...config,
        Interface: { ...config.Interface, ...updatedSettings },
      };
      window.electronAPI.saveSettings(newConfig);
    });
  };

  // [Search] rather than [Interface], so this can't use the saveSettings()
  // helper above. Writing the whole config back is the established pattern here
  // (see the header of electron/config/configSchema.js for why a partial write
  // is not safe).
  const handleSearchFieldToggle = (fieldId) => {
    const next = searchFields.includes(fieldId)
      ? searchFields.filter((id) => id !== fieldId)
      : [...searchFields, fieldId];
    // Zero fields would match nothing, which looks like a broken search box.
    if (next.length === 0) return;
    const normalized = normalizeSearchFieldIds(next);
    setSearchFields(normalized);
    window.electronAPI.getConfig().then((config) => {
      window.electronAPI.saveSettings({
        ...config,
        Search: { ...config.Search, defaultFields: serializeSearchFieldIds(normalized) },
      });
    });
  };

  const handleDetailClickSearchModeChange = (e) => {
    const next = e.target.value === "library" ? "library" : "browse";
    setDetailClickSearchMode(next);
    saveSettings({ detailClickSearchMode: next });
  };

  const handleLanguageChange = (e) => {
    setLanguage(e.target.value);
    saveSettings({ language: e.target.value });
    alert("Changing the system language will require a restart.");
  };

  const handleAtlasStartupChange = (e) => {
    setAtlasStartup(e.target.value);
    saveSettings({ atlasStartup: e.target.value });
  };

  const handleGameStartupChange = (e) => {
    setGameStartup(e.target.value);
    saveSettings({ gameStartup: e.target.value });
  };

  // Make sure the picked file can launch before saving it. Linux binaries
  // carry no extension, so there the executable bit is the whole check.
  const validateCustomBrowserPath = async (picked) => {
    const isLinux = window.electronAPI.isLinux?.() === true;
    const isMac = !isLinux && !window.electronAPI.isWindows?.();
    const lower = String(picked).toLowerCase();
    if (!isLinux && (isMac ? !lower.endsWith(".app") : !lower.endsWith(".exe"))) {
      return { ok: false, error: isMac ? "Choose a macOS application (.app)." : "Choose a Windows executable (.exe)." };
    }
    let info = null;
    try {
      info = await window.electronAPI.checkPath?.(picked);
    } catch {
      info = null;
    }
    if (!info?.exists) return { ok: false, error: "That path does not exist." };
    if (isMac && info.isDirectory === false) return { ok: false, error: "Choose a macOS application (.app)." };
    if (!isMac && !isLinux && info.isFile === false) return { ok: false, error: "Choose a Windows executable (.exe)." };
    if (isLinux && info.isExecutable === false) return { ok: false, error: "Choose an executable file." };
    return { ok: true };
  };

  const handleBrowserChange = async (e) => {
    const next = e.target.value;
    setBrowserError("");
    if (next === "add-custom") {
      // Adding a custom browser opens the picker, appends the validated path,
      // and selects the new entry; cancelling reverts to the previous
      // selection and saves nothing.
      // State never holds "add-custom", so it already is the pre-picker value.
      const previous = browserId;
      const picked = await window.electronAPI.selectCustomBrowser?.();
      if (!picked) {
        setBrowserId(previous);
        return;
      }
      const validation = await validateCustomBrowserPath(picked);
      if (!validation.ok) {
        setBrowserError(validation.error);
        setBrowserId(previous);
        return;
      }
      const added = addCustomBrowserPath(customBrowserPaths, picked);
      setCustomBrowserPaths(added.paths);
      setBrowserId(added.browserId);
      saveSettings({ browserId: added.browserId, customBrowserPaths: added.paths });
      return;
    }
    // Selection outside "Add custom" does not trigger file picker.
    setBrowserId(next);
    saveSettings({ browserId: next });
  };

  const handleClearCustomBrowser = () => {
    if (parseCustomBrowserId(browserId) < 0) return;
    const selected = parseCustomBrowserId(browserId);
    const removed = removeCustomBrowserPath(customBrowserPaths, browserId, selected);
    setCustomBrowserPaths(removed.paths);
    setBrowserError("");
    setBrowserId("default");
    saveSettings({ browserId: "default", customBrowserPaths: removed.paths });
  };

  const customLabel = (entry) => `Custom (${String(entry).split(/[\\/]/).pop()})`;
  // If the saved custom entry is gone from the list, show Default until the
  // next pick instead of a selection that points nowhere.
  const selectedCustomIndex = parseCustomBrowserId(browserId);
  const customSelectionInRange = selectedCustomIndex >= 0 && selectedCustomIndex < customBrowserPaths.length;

  const handleDebugConsoleChange = () => {
    setShowDebugConsole(!showDebugConsole);
    saveSettings({ showDebugConsole: !showDebugConsole });
  };

  const handleStartupUpdateCheckChange = () => {
    const newVal = !checkForAppUpdatesOnStartup;
    setCheckForAppUpdatesOnStartup(newVal);
    saveSettings({ checkForAppUpdatesOnStartup: newVal });
  };

  const handleReleaseNotesOnStartupChange = () => {
    const newVal = !showReleaseNotesOnStartup;
    setShowReleaseNotesOnStartup(newVal);
    saveSettings({ showReleaseNotesOnStartup: newVal });
  };

  const handleAppUpdateBranchChange = (e) => {
    const nextBranch = e.target.value === "nightly" ? "nightly" : "stable";
    setAppUpdateBranch(nextBranch);
    setUpdateStatus("idle");
    setUpdateError("");
    setUpdateVersion("");
    setUpdatePercent(0);
    saveSettings({ appUpdateBranch: nextBranch });
  };

  // NSFW lives in its own [NSFW] config section (not [Interface]), so this
  // goes through set-nsfw-enabled rather than the saveSettings() helper
  // above — that also keeps the "configured" bookkeeping in main.js
  // consistent regardless of whether the user answers via this toggle or
  // the first-run prompt in App.jsx.
  const handleNsfwToggle = () => {
    const newVal = !nsfwEnabled;
    setNsfwEnabledState(newVal);
    window.electronAPI.setNsfwEnabled?.(newVal);
  };

  const handleCheckAppUpdate = async () => {
    setUpdateStatus("checking");
    setUpdateError("");
    const result = await window.electronAPI.checkAppUpdate();
    if (result?.success === false) {
      setUpdateStatus(result.code === PACKAGE_NOT_READY_CODE ? "package_not_ready" : "error");
      setUpdateError(sanitizePercentText(result.error || "Unable to check for updates"));
    }
  };

  const handleDownloadAndInstallAppUpdate = async () => {
    if (["downloading", "installing", "checking"].includes(updateStatus)) return;
    setUpdateStatus(updateStatus === "downloaded" ? "installing" : "downloading");
    setUpdateError("");

    const result =
      updateStatus === "downloaded"
        ? await window.electronAPI.installAppUpdate()
        : await window.electronAPI.downloadAndInstallAppUpdate();

    if (result?.success === false) {
      setUpdateStatus(result.code === PACKAGE_NOT_READY_CODE ? "package_not_ready" : "error");
      setUpdateError(sanitizePercentText(result.error || "Unable to update Atlas"));
    }
  };

  const updateStatusText = (() => {
    if (updateStatus === "checking") return "Checking for updates...";
    if (updateStatus === "available") {
      return `Atlas ${updateVersion || "update"} is available.`;
    }
    if (updateStatus === "downloading") {
      return `Downloading update: ${formatPercent(updatePercent)}`;
    }
    if (updateStatus === "downloaded") {
      return `Atlas ${updateVersion || "update"} is ready to install.`;
    }
    if (updateStatus === "installing") return "Installing update...";
    if (updateStatus === "not-available") return "Atlas is up to date.";
    if (updateStatus === "package_not_ready") return updateError;
    if (updateStatus === "error") return updateError || "Update check failed.";
    return "No update check has run in this window.";
  })();

  return (
    <div className="p-5 text-text">
      <div className="flex items-center mb-2">
        <label className="flex-1">Language:</label>
        <select
          className="w-40 bg-secondary border border-border text-text rounded p-1"
          value={language}
          onChange={handleLanguageChange}
        >
          <option>English</option>
        </select>
      </div>
      <p className="text-xs opacity-50 mb-2">
        Changing the system language will require a restart
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>
      <div className="flex items-center mb-2">
        <label className="flex-1">When Atlas Starts:</label>
        <select
          className="w-40 bg-secondary border border-border text-text rounded p-1"
          value={atlasStartup}
          onChange={handleAtlasStartupChange}
        >
          <option>Do Nothing</option>
        </select>
      </div>
      <p className="text-xs opacity-50 mb-2">Select default Atlas behavior</p>
      <div className="border-t border-text opacity-25 my-2"></div>
      <div className="flex items-center mb-2">
        <label className="flex-1">When Game Starts:</label>
        <select
          className="w-40 bg-secondary border border-border text-text rounded p-1 right-0"
          value={gameStartup}
          onChange={handleGameStartupChange}
        >
          <option>Do Nothing</option>
        </select>
      </div>
      <p className="text-xs opacity-50 mb-2">
        This will only take effect once game has fully launched
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>
      <div className="flex items-center mb-2">
        <label className="flex-1">Browser:</label>
        <select
          className="w-40 bg-secondary border border-border text-text rounded p-1"
          value={customSelectionInRange ? browserId : (browsers.some((b) => b.id === browserId) ? browserId : "default")}
          onChange={handleBrowserChange}
        >
          <option value="default">Use Default Browser</option>
          {browsers.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
          {customBrowserPaths.map((entry, i) => (
            <option key={`custom:${i}`} value={`custom:${i}`}>{customLabel(entry)}</option>
          ))}
          <option value="add-custom">Add custom...</option>
        </select>
        {customSelectionInRange && (
          <button onClick={handleClearCustomBrowser} className="ml-2 text-xs text-danger underline">
            Clear
          </button>
        )}
      </div>
      {browserError && <p className="text-xs text-danger mb-2">{browserError}</p>}
      <p className="text-xs opacity-50 mb-2">
        Which browser Atlas uses for external links. Takes effect immediately, no restart.
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>
      <div className="mb-2">
        <label className="block mb-2">Default search fields:</label>
        {/* Wraps rather than using a fixed-width column, so the whole set stays
            visible in a narrow settings pane. */}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {SEARCH_FIELD_GROUPS.map((group) => {
            const fields = SEARCH_FIELDS.filter((field) => field.group === group);
            if (fields.length === 0) return null;
            return (
              <div key={group} className="min-w-[140px]">
                <div className="text-[10px] font-bold uppercase tracking-wide opacity-50 mb-1">
                  {group}
                </div>
                {fields.map((field) => {
                  const checked = searchFields.includes(field.id);
                  return (
                    <label
                      key={field.id}
                      className="flex items-center gap-2 mb-1 cursor-pointer text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={checked && searchFields.length === 1}
                        onChange={() => handleSearchFieldToggle(field.id)}
                      />
                      <span>{field.label}</span>
                    </label>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-xs opacity-50 mb-2">
        What the search box looks at when you haven&apos;t picked a scope for a
        specific search. Currently: {describeSearchFieldIds(searchFields)}. Prefixes
        like <code>id:</code>, <code>f95:</code> or <code>title:</code> still
        override this for a single query.
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>
      <div className="flex items-center mb-2">
        <label className="flex-1">Click-to-search default mode:</label>
        <select
          className="w-40 bg-secondary border border-border text-text rounded p-1"
          value={detailClickSearchMode}
          onChange={handleDetailClickSearchModeChange}
        >
          <option value="browse">Browse mode</option>
          <option value="library">Library search</option>
        </select>
      </div>
      <p className="text-xs opacity-50 mb-2">
        Clicking a creator, tag, or category in game details searches here.
        Shift-click always searches the other mode.
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>
      {/* Applies live, no restart needed. */}
      <div className="flex items-center mb-2">
        <label className="flex-1">Show debug console window</label>
        <input
          type="checkbox"
          className="mr-5"
          checked={showDebugConsole}
          onChange={handleDebugConsoleChange}
        />
      </div>
      <div className="border-t border-text opacity-25 my-2"></div>
      <div className="flex items-center mb-2">
        <label className="flex-1">Enable adult (18+) content in Browse mode</label>
        <input
          type="checkbox"
          className="mr-5"
          checked={nsfwEnabled}
          onChange={handleNsfwToggle}
        />
      </div>
      <p className="text-xs opacity-50 mb-2">
        Allows Browse mode to include adult-oriented games and visual novels.
        Atlas does not host or store any of this content — metadata is sourced
        from third-party sites, and you must be of legal age in your location
        to enable this.
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>

      <div className="flex items-center mb-2">
        <label className="flex-1">Check for Atlas updates on startup</label>
        <input
          type="checkbox"
          className="mr-5"
          checked={checkForAppUpdatesOnStartup}
          onChange={handleStartupUpdateCheckChange}
        />
      </div>
      <p className="text-xs opacity-50 mb-2">
        Atlas will notify you about new versions, but updates are downloaded
        only when you choose.
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>

      <div className="flex items-center mb-2">
        <label className="flex-1">Show release notes after an update</label>
        <input
          type="checkbox"
          className="mr-5"
          checked={showReleaseNotesOnStartup}
          onChange={handleReleaseNotesOnStartupChange}
        />
      </div>
      <p className="text-xs opacity-50 mb-2">
        Shown once per version, and only when that release has notes written for
        it. Past notes stay available under About. Releases flagged as important
        are shown even with this off.
      </p>
      <div className="border-t border-text opacity-25 my-2"></div>

      <div className="mb-2">
        <div className="font-semibold mb-2">App Updates</div>
        <p className="text-xs opacity-70 mb-3">{updateStatusText}</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm" htmlFor="app-update-branch">Branch</label>
          <select
            id="app-update-branch"
            className="w-32 bg-secondary border border-border text-text rounded p-2"
            value={appUpdateBranch}
            onChange={handleAppUpdateBranchChange}
            disabled={["checking", "downloading", "installing"].includes(updateStatus)}
          >
            <option value="stable">Stable</option>
            <option value="nightly">Nightly</option>
          </select>
          <button
            onClick={handleCheckAppUpdate}
            disabled={["checking", "downloading", "installing"].includes(updateStatus)}
            className="bg-accent px-4 py-2 rounded hover:bg-accentHover disabled:opacity-50"
          >
            Check for updates
          </button>
          <button
            onClick={handleDownloadAndInstallAppUpdate}
            disabled={!["available", "downloaded"].includes(updateStatus)}
            className="bg-accent px-4 py-2 rounded hover:bg-accentHover disabled:opacity-50"
          >
            {updateStatus === "installing"
              ? "Installing update..."
              : updateStatus === "downloading"
                ? "Downloading..."
                : updateStatus === "downloaded"
                  ? "Install and restart"
                  : "Download and install"}
          </button>
        </div>
        <p className="text-xs opacity-50 mt-2">
          Stable checks normal releases from main. Nightly includes prereleases.
          Switching to Stable will not install an older version.
        </p>
      </div>
      <div className="border-t border-text opacity-25 my-2"></div>
    </div>
  );
};

export default Interface
