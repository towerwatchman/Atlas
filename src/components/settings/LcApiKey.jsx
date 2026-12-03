import { useState } from 'react'

const DEFAULT_KEYS_PAGE = 'https://lewdcorner.com/latest-updates/api-keys'

// The API answers who you are and whether you have Plus, and nothing else Atlas
// needs: it has no download links, and the forum art AtlasDB lists loads only
// with the login's session. Said on the card in both states, because a key-only
// setup otherwise looks broken (Games+ titles listed with no images).
const LoginStillNeeded = () => (
  <p className="text-xs text-text/60">
    <i className="fas fa-info-circle mr-1" />
    The API only checks your account and Plus access. LewdCorner images and
    download links still need the LewdCorner login above.
  </p>
)

// LewdCorner API key, under the LewdCorner card in Settings > Accounts. The
// key answers "can this account see Plus" from LewdCorner itself, so it works
// with or without the login above; the login is still what fetches download
// links. The key is write-only here: the main process returns a status, never
// the key, so this panel cannot show it back even by mistake.
const LcApiKey = ({ status, onChange }) => {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const keysPage = status?.keysPage || DEFAULT_KEYS_PAGE

  const handleSave = async () => {
    const apiKey = draft.trim()
    if (!apiKey || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await window.electronAPI.lcApiKeySet({ apiKey })
      if (result?.ok) {
        setDraft('')
        await onChange?.()
      } else {
        setError(result?.error || 'LewdCorner did not accept this key.')
      }
    } catch (err) {
      setError(err.message || 'Could not save the API key.')
    } finally {
      setBusy(false)
    }
  }

  const handleClear = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await window.electronAPI.lcApiKeyClear()
      await onChange?.()
    } catch (err) {
      setError(err.message || 'Could not clear the API key.')
    } finally {
      setBusy(false)
    }
  }

  if (status?.hasKey) {
    const plus = status.canViewPlus
    return (
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 rounded border border-border bg-primary p-3 ml-4">
        <div className="flex-1 min-w-0 text-xs">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold">LewdCorner API key</span>
            <span className="inline-flex items-center gap-1 text-xs text-green-500">
              <i className="fas fa-key" /> Saved
            </span>
          </div>
          <div className="text-text/60 truncate">
            {[status.username, status.rank].filter(Boolean).join(' · ') || 'Key saved'}
            {plus === true && ' · Plus access'}
            {plus === false && ' · No Plus access'}
          </div>
          {status.error && <div className="text-danger mt-1">{status.error}</div>}
          {error && <div className="text-danger mt-1">{error}</div>}
          <div className="mt-1"><LoginStillNeeded /></div>
        </div>
        <button
          onClick={handleClear}
          disabled={busy}
          className="self-start sm:self-auto px-3 py-1 text-sm rounded bg-secondary border border-border hover:bg-danger hover:text-white transition-colors disabled:opacity-40"
        >
          Clear key
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded border border-border bg-primary p-3 ml-4">
      <div className="text-sm">
        <span className="font-semibold">LewdCorner API key</span>
        <span className="text-xs text-text/50"> (optional)</span>
      </div>
      <p className="text-xs text-text/60">
        Lets Atlas ask LewdCorner directly whether your account has Plus, instead
        of loading forum pages to work it out. Stored encrypted on this device.
      </p>
      <LoginStillNeeded />
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          autoComplete="off"
          placeholder="Paste your API key"
          aria-label="LewdCorner API key"
          className="flex-1 bg-secondary border border-border text-text rounded p-2 text-sm"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setError('') }}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
        />
        <button
          onClick={handleSave}
          disabled={busy || !draft.trim()}
          className="px-3 py-1 text-sm rounded bg-accent text-white hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {busy ? 'Checking…' : 'Save key'}
        </button>
        <button
          onClick={() => window.electronAPI.openExternalUrl(keysPage)}
          className="px-3 py-1 text-sm rounded bg-secondary border border-border text-text hover:bg-highlight transition-colors"
        >
          <i className="fas fa-external-link-alt mr-2" />
          Get an API key
        </button>
      </div>
      {error && <div className="text-xs text-danger">{error}</div>}
    </div>
  )
}

export default LcApiKey
