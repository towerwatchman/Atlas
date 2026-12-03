import { Fragment, useState, useEffect, useCallback } from 'react'
import { useEscapeKey } from '../../hooks/useEscapeKey.js'
import SteamConnect from './SteamConnect.jsx'
import DownloadAccounts from './DownloadAccounts.jsx'
import LcApiKey from './LcApiKey.jsx'

// Sites Atlas can authenticate against for login-gated media. Steam is handled
// separately below (OpenID + Web API key, not username/password), so it isn't
// part of this list or the AddAccountModal flow.
const ACCOUNT_SITES = [
  { id: 'f95', label: 'F95Zone', hint: 'f95zone.to', enabled: true },
  { id: 'lewdcorner', label: 'LewdCorner', hint: 'lewdcorner.com', enabled: true },
]

const Accounts = () => {
  const [accounts, setAccounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalSite, setModalSite] = useState(null)
  const [tiers, setTiers] = useState({})
  // The masked-link resolver serves both game sites above, so both flags live with them.
  const [showResolveWindow, setShowResolveWindow] = useState(false)
  // Named for the checkbox, not the setting: the box is ticked only when the
  // user has turned auto-resolve off, which is not the default.
  const [doNotAutoResolve, setDoNotAutoResolve] = useState(false)
  // On by default: a verified Plus account sees games+ unless it opts out.
  const [showGamesPlus, setShowGamesPlus] = useState(true)
  // LewdCorner API key status (never the key). Optional call: older preload
  // bridges and test doubles without it just show no key.
  const [lcApi, setLcApi] = useState({ hasKey: false })

  useEffect(() => {
    window.electronAPI.getConfig().then((config) => {
      setShowResolveWindow(config?.Resolve?.showWindow === true)
      setDoNotAutoResolve(config?.Resolve?.manualResolve === true)
      setShowGamesPlus(String(config?.LewdCorner?.showGamesPlus) !== 'false')
    })
  }, [])

  const saveResolve = (patch) => {
    // Re-read before writing: saveSettings takes the whole config, and a
    // stale snapshot would roll back settings changed while this page was open.
    window.electronAPI.getConfig().then((config) => {
      window.electronAPI.saveSettings({
        ...config,
        Resolve: { ...(config?.Resolve || {}), ...patch },
      })
    })
  }

  const handleResolveWindowToggle = (checked) => {
    setShowResolveWindow(checked)
    saveResolve({ showWindow: checked })
  }

  const handleManualResolveToggle = (checked) => {
    setDoNotAutoResolve(checked)
    saveResolve({ manualResolve: checked })
  }

  // Shown whenever a LewdCorner login is present. Only a Plus account can see
  // games+ at all, so for any other account the box is disabled and says so;
  // the stored choice still applies if the account later verifies as Plus.
  // Re-read before writing for the same reason as above.
  const handleShowGamesPlusToggle = (checked) => {
    setShowGamesPlus(checked)
    window.electronAPI.getConfig().then((config) => {
      window.electronAPI.saveSettings({
        ...config,
        LewdCorner: { ...(config?.LewdCorner || {}), showGamesPlus: checked },
      })
    })
  }

  const loadAccounts = useCallback(async () => {
    try {
      const list = await window.electronAPI.listAccounts()
      setAccounts(Array.isArray(list) ? list : [])
      let apiStatus = { hasKey: false }
      try {
        apiStatus = (await window.electronAPI.lcApiKeyStatus?.()) || apiStatus
      } catch (_) { /* no key status — the panel shows the empty form */ }
      setLcApi(apiStatus)
      // Fetch tier for the connected LewdCorner account, or the API key's answer.
      const newLcTiers = {}
      if (apiStatus.hasKey || (Array.isArray(list) && list.some((a) => a.connected && a.site === 'lewdcorner'))) {
        try {
          const t = await window.electronAPI.getLcUserTier()
          newLcTiers.lewdcorner = t?.tier || null
        } catch (_) {
          newLcTiers.lewdcorner = null
        }
      }
      setTiers(newLcTiers)
    } catch (err) {
      console.error('Failed to load accounts:', err)
      setAccounts([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAccounts()
  }, [loadAccounts])

  const accountFor = (siteId) =>
    accounts.find((a) => a.site === siteId && a.connected) || null

  const handleRemove = async (siteId) => {
    try {
      await window.electronAPI.removeAccount({ site: siteId })
      await loadAccounts()
    } catch (err) {
      console.error('Failed to remove account:', err)
    }
  }

  // Sites that can still have an account added (enabled + not already present).
  const addableSites = ACCOUNT_SITES.filter(
    (s) => s.enabled && !accountFor(s.id),
  )

  return (
    <div className="text-text max-w-2xl">
      {/* Two distinct kinds of account live on this page and they are easy to
          confuse. Game sites are forums Atlas signs in to for metadata, art and
          download links. File hosts are where the archives physically live. A
          user can have one without the other, so each section says plainly what
          it is for rather than relying on the reader to infer it. */}
      <h3 className="text-base font-medium text-text">Game sites</h3>
      <p className="text-sm text-text/70 mt-1 mb-4">
        Forums Atlas signs in to for artwork, metadata and download links that
        are behind a members-only wall. Your username and password are stored
        encrypted on this device and are used only to keep the session cookie
        fresh — nothing is sent anywhere except the site you log in to.
      </p>

      <div className="flex flex-col gap-2">
        {ACCOUNT_SITES.map((site) => {
          const account = accountFor(site.id)
          // An API key alone is enough to show the tier and the Games+ switch.
          const lcSignedIn = site.id === 'lewdcorner' && Boolean(account || lcApi.hasKey)
          return (
            <Fragment key={site.id}>
            <div
              className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 rounded border border-border bg-primary p-3 ${
                site.enabled ? '' : 'opacity-60'
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{site.label}</span>
                  {account ? (
                    <span className="inline-flex items-center gap-1 text-xs text-green-500">
                      <i className="fas fa-check-circle" /> Connected
                    </span>
                  ) : site.enabled ? (
                    <span className="text-xs text-text/50">Not connected</span>
                  ) : (
                    <span className="text-xs text-text/50">{site.hint}</span>
                  )}
                  {lcSignedIn && tiers[site.id] && (
                    <span
                      className={`inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded uppercase tracking-wide ${
                        tiers[site.id] === 'VIP'
                          ? 'bg-yellow-500/20 text-yellow-400'
                          : 'bg-black/20 text-text/70'
                      }`}
                    >
                      {tiers[site.id] === 'VIP' ? 'Plus' : 'Standard'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-text/60 truncate">
                  {account ? account.username : site.enabled ? site.hint : null}
                </div>
              </div>

              {lcSignedIn && (
                <label
                  className={`flex items-center gap-2 self-start sm:self-auto text-xs ${
                    tiers[site.id] === 'VIP' ? '' : 'opacity-60'
                  }`}
                  title={tiers[site.id] === 'VIP'
                    ? 'Off hides Games+ titles from Browse and stops Atlas loading any of their LewdCorner images or links, the same as a Standard account.'
                    : 'Games+ content needs a LewdCorner Plus account. Without one, Atlas never loads Games+ images or links.'}
                >
                  <input
                    type="checkbox"
                    checked={tiers[site.id] === 'VIP' && showGamesPlus}
                    disabled={tiers[site.id] !== 'VIP'}
                    onChange={(e) => handleShowGamesPlusToggle(e.target.checked)}
                  />
                  <span>
                    Show Games+ content
                    {tiers[site.id] !== 'VIP' && <span className="text-text/50"> (Plus only)</span>}
                  </span>
                </label>
              )}

              {site.enabled && (account ? (
                <button
                  onClick={() => handleRemove(site.id)}
                  className="self-start sm:self-auto px-3 py-1 text-sm rounded bg-secondary border border-border hover:bg-danger hover:text-white transition-colors"
                >
                  Remove
                </button>
              ) : (
                <button
                  onClick={() => { setModalSite(site.id); setModalOpen(true) }}
                  className="self-start sm:self-auto px-3 py-1 text-sm rounded bg-accent text-white hover:opacity-90 transition-opacity"
                >
                  <i className="fas fa-plus mr-2" />
                  Connect
                </button>
              ))}
            </div>
            {site.id === 'lewdcorner' && <LcApiKey status={lcApi} onChange={loadAccounts} />}
            </Fragment>
          )
        })}

        <div className="flex items-center gap-3 pl-3">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={showResolveWindow}
              onChange={(e) => handleResolveWindowToggle(e.target.checked)}
            />
            <span>Do not hide resolve window</span>
          </label>
          <span className="text-xs text-text/50">
            Keep the resolve window open so you can watch it and step in if it stalls
          </span>
        </div>

        <div className="flex items-center gap-3 pl-3">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={doNotAutoResolve}
              onChange={(e) => handleManualResolveToggle(e.target.checked)}
            />
            <span>Do not auto-resolve masked link</span>
          </label>
          <span className="text-xs text-text/50">
            Open the window and leave the clicks to you when a captcha needs solving
          </span>
        </div>
      </div>

      <div className="mt-6">
        <h4 className="text-sm font-semibold text-text mb-1">Steam library</h4>
        <p className="text-xs text-text/60 mb-2">
          Connect your Steam account to browse your full owned library in the
          importer, with installed games marked. Your API key is stored encrypted
          on this device.
        </p>
        <SteamConnect />
      </div>

      <div className="mt-8 pt-6 border-t border-border">
        <DownloadAccounts />
      </div>

      {modalOpen && (
        <AddAccountModal
          sites={addableSites}
          initialSite={modalSite}
          onClose={() => setModalOpen(false)}
          // Override loadAccounts' possibly-cached LC tier with the freshly
          // force-refreshed one, keyed by the site actually saved (savedSite),
          // not the card that opened the modal.
          onSaved={async (initialTier, savedSite) => {
            setModalOpen(false)
            await loadAccounts()
            if (initialTier && savedSite) {
              setTiers((prev) => ({ ...prev, [savedSite]: initialTier }))
            }
          }}
        />
      )}
    </div>
  )
}

const AddAccountModal = ({ sites, initialSite = null, onClose, onSaved }) => {
  const [site, setSite] = useState(
    (initialSite && sites.some((s) => s.id === initialSite) ? initialSite : sites[0]?.id) || '',
  )
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [verified, setVerified] = useState(false)
  const [verify, setVerify] = useState({ status: 'idle', message: '' })
  const [saving, setSaving] = useState(false)

  useEscapeKey(onClose)

  const busy = verify.status === 'verifying' || saving
  const canVerify = site && username.trim() && password && !busy
  const canBrowser = site && !busy
  const canAdd = verified && !busy

  // Any change to the identity invalidates the prior verification.
  const invalidate = () => {
    setVerified(false)
    if (verify.status !== 'idle') setVerify({ status: 'idle', message: '' })
  }

  const handleVerify = async () => {
    if (!canVerify) return
    setVerify({ status: 'verifying', message: '' })
    setVerified(false)
    try {
      const result = await window.electronAPI.verifyAccount({
        site,
        username: username.trim(),
        password,
      })
      if (result?.ok) {
        setVerified(true)
        setVerify({ status: 'ok', message: 'Login verified.' })
      } else {
        setVerify({ status: 'error', message: result?.error || 'Verification failed.' })
      }
    } catch (err) {
      setVerify({ status: 'error', message: err.message || 'Verification failed.' })
    }
  }

  const handleBrowserLogin = async () => {
    if (!canBrowser) return
    setVerify({ status: 'verifying', message: 'Complete the login in the browser window…' })
    setVerified(false)
    try {
      const result = await window.electronAPI.verifyAccountBrowser({ site })
      if (result?.ok) {
        if (result.username) setUsername(result.username)
        setVerified(true)
        setVerify({ status: 'ok', message: 'Login verified.' })
      } else {
        setVerify({ status: 'error', message: result?.error || 'Browser login was not completed.' })
      }
    } catch (err) {
      setVerify({ status: 'error', message: err.message || 'Browser login failed.' })
    }
  }

  // Commit the already-verified session — no second login.
  const handleAdd = async () => {
    if (!canAdd) return
    setSaving(true)
    try {
      const result = await window.electronAPI.saveAccount({ site })
      if (result?.ok) {
        // For LewdCorner, scrape the tier immediately so the badge appears without
        // requiring a navigate-away-and-back to pick up the background result.
        let initialTier = null
        if (site === 'lewdcorner') {
          try {
            const t = await window.electronAPI.getLcUserTier({ forceRefresh: true })
            initialTier = t?.tier || null
          } catch (_) { /* non-fatal — badge just won't show yet */ }
        }
        // Pass the real saved site so the override in onSaved keys the
        // scraped tier by the account that was actually added, not by the
        // card whose Connect button opened the modal.
        await onSaved(initialTier, site)
      } else {
        setVerify({ status: 'error', message: result?.error || 'Could not add account.' })
        setVerified(false)
        setSaving(false)
      }
    } catch (err) {
      setVerify({ status: 'error', message: err.message || 'Could not add account.' })
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-border bg-secondary shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="text-lg font-semibold text-text">Add account</h3>
          <button
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded hover:bg-highlight text-text"
          >
            <i className="fas fa-times" />
          </button>
        </div>

        <div className="px-4 py-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm text-text">
            Site
            <select
              className="bg-primary border border-border text-text rounded p-2"
              value={site}
              onChange={(e) => {
                setSite(e.target.value)
                invalidate()
              }}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm text-text">
            Username
            <input
              type="text"
              autoComplete="off"
              className="bg-primary border border-border text-text rounded p-2"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value)
                invalidate()
              }}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm text-text">
            Password
            <input
              type="password"
              autoComplete="off"
              className="bg-primary border border-border text-text rounded p-2"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                invalidate()
              }}
            />
          </label>

          <p className="text-xs text-text/50 -mt-1">
            If the site asks for a captcha or two-factor code, use “Log in with
            browser” instead — you’ll complete it in a real window and Atlas will
            capture the session.
          </p>

          {verify.status === 'ok' && (
            <div className="text-sm text-green-500 flex items-center gap-2">
              <i className="fas fa-check-circle" /> {verify.message}
            </div>
          )}
          {verify.status === 'error' && (
            <div className="text-sm text-danger flex items-start gap-2">
              <i className="fas fa-exclamation-circle mt-0.5" />
              <span>{verify.message}</span>
            </div>
          )}
          {verify.status === 'verifying' && (
            <div className="text-sm text-text/70 flex items-center gap-2">
              <i className="fas fa-spinner fa-spin" /> {verify.message || 'Checking…'}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:justify-end gap-2 border-t border-border px-4 py-3">
          <button
            onClick={handleBrowserLogin}
            disabled={!canBrowser}
            className="px-4 py-2 text-sm rounded bg-primary border border-border text-text hover:bg-highlight transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <i className="fas fa-globe mr-2" />
            Log in with browser
          </button>
          <button
            onClick={handleVerify}
            disabled={!canVerify}
            className="px-4 py-2 text-sm rounded bg-primary border border-border text-text hover:bg-highlight transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Verify
          </button>
          <button
            onClick={handleAdd}
            disabled={!canAdd}
            className="px-4 py-2 text-sm rounded bg-accent text-white hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            title={verified ? '' : 'Verify a login first'}
          >
            {saving ? 'Adding…' : 'Add account'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default Accounts
