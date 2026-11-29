import { useEffect, useState } from 'react'
import { parseExternalIds } from './externalLinks.js'
import { isGamesPlusGame } from '../../utils/gamesPlus.js'

// manual_external_ids is one JSON object, so each fixed type gets one field.
export const EXTERNAL_LINK_KEYS = [
  ['website', 'Website'],
  ['patreon', 'Patreon'],
  ['twitter', 'Twitter / X'],
  ['subscribestar', 'SubscribeStar'],
  ['itch', 'itch.io'],
  ['discord', 'Discord'],
]

// Catalog entries use alternate spellings. Manual entries are read by their
// fixed key only, so a shown row can also be cleared by that key.
const SERVER_ALIASES = { itch: ['itch', 'itch_url'] }

const storedMappings = (result) => {
  if (result?.success === false) return {}
  return result?.mappings || result || {}
}

const valueFor = (source, key, aliases = false) => {
  for (const candidate of aliases ? (SERVER_ALIASES[key] || [key]) : [key]) {
    const value = String(source?.[candidate] ?? '').trim()
    if (value) return value
  }
  return ''
}

const buildRows = (manual, server, hideServerText = false) => EXTERNAL_LINK_KEYS.flatMap(([key, label]) => {
  const value = valueFor(manual, key)
  const serverData = valueFor(server, key, true)
  const serverHasValue = Boolean(serverData)
  // A manual override does not erase the server's data: that row still has no
  // minus, and clearing the field falls back to the server value.
  const catalogValue = value ? '' : serverData
  // Website anchors the editor even when neither source has a value for it.
  if (!value && !serverHasValue && key !== 'website') return []
  return [{
    key,
    label,
    value,
    manual: Boolean(value),
    serverBacked: serverHasValue,
    // Games+ rows render blank: the blocked server value never appears as
    // text or a placeholder.
    serverValue: hideServerText ? '' : catalogValue,
  }]
})

const ExternalLinksEditor = ({ open, recordId, onClose, onSaved }) => {
  const [rows, setRows] = useState([])
  const [removed, setRemoved] = useState([])
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    const load = async () => {
      let manual = {}
      let server = {}
      let hideServerText = false
      try {
        manual = storedMappings(await window.electronAPI?.getManualMappings?.(recordId))
      } catch (err) {
        console.error('Failed to load manual external links:', err)
      }
      try {
        const game = await window.electronAPI?.getGame?.(recordId)
        hideServerText = isGamesPlusGame(game)
        // Website's server value is the site URL that drives the action button,
        // not a key inside external_ids. Games+ blanks it with the other values.
        const siteUrl = String(game?.siteUrl || game?.site_url || '').trim()
        server = {
          ...parseExternalIds(game?.external_ids),
          ...(siteUrl ? { website: siteUrl } : {}),
        }
      } catch (err) {
        console.error('Failed to load game external ids:', err)
      }
      if (cancelled) return
      setRows(buildRows(manual, server, hideServerText))
      setRemoved([])
      setAdding(false)
      setError('')
    }
    load()
    return () => { cancelled = true }
  }, [open, recordId])

  if (!open) return null

  const updateRow = (key, value) =>
    setRows((current) => current.map((row) => (
      row.key === key ? { ...row, value, manual: Boolean(String(value).trim()) } : row
    )))

  const removeRow = (row) => {
    setRows((current) => current.filter((item) => item.key !== row.key))
    if (row.manual) setRemoved((current) => [...new Set([...current, row.key])])
  }

  const addRow = (key) => {
    const entry = EXTERNAL_LINK_KEYS.find(([candidate]) => candidate === key)
    if (!entry) return
    setRows((current) => [...current, {
      key: entry[0], label: entry[1], value: '',
      manual: false, serverValue: '',
    }])
    setRemoved((current) => current.filter((item) => item !== key))
    setAdding(false)
  }

  const usedKeys = new Set(rows.map((row) => row.key))
  const availableKeys = EXTERNAL_LINK_KEYS.filter(([key]) => !usedKeys.has(key))

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      // Abort before writing when the current manual map cannot be read: a
      // partial map here would overwrite source ids stored in the same blob.
      const read = await window.electronAPI?.getManualMappings?.(recordId)
      if (read?.success === false) {
        setError(read.error || 'Failed to load manual mappings')
        return
      }
      const existing = storedMappings(read)
      const mappings = { ...existing }
      for (const key of removed) delete mappings[key]
      for (const row of rows) {
        const value = String(row.value ?? '').trim()
        if (value) mappings[row.key] = value
        else delete mappings[row.key]
      }
      const saved = await window.electronAPI?.setManualMappings?.(recordId, mappings)
      if (saved?.success === false) {
        setError(saved.error || 'Unknown error')
        return
      }
      const updatedGame = await window.electronAPI?.getGame?.(recordId)
      onSaved?.(updatedGame)
      onClose?.()
    } catch (err) {
      console.error('Failed to save manual external links:', err)
      setError(err.message || 'Unknown error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4"
      onClick={() => { if (!busy) onClose?.() }}
    >
      <div className="bg-secondary border border-border rounded-md max-w-lg w-full p-4 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <h2 className="text-lg font-semibold mb-1">Edit External Links</h2>
        <p className="text-xs text-muted mb-3">
          A custom value overrides the server value. Leave it blank to remove it.
        </p>
        <div className="space-y-3">
          {rows.map((row) => (
            <div key={row.key} data-testid="external-link-row" className="flex items-center gap-2">
              <span className="text-sm" style={{ minWidth: 120 }}>{row.label}</span>
              <input
                aria-label={`${row.label} value`}
                value={row.value}
                placeholder={row.manual ? undefined : row.serverValue || undefined}
                onChange={(event) => updateRow(row.key, event.target.value)}
                disabled={busy}
                className={`flex-1 min-w-0 bg-primary border border-border p-2 rounded text-sm${row.manual || !row.serverValue ? '' : ' placeholder:text-muted'}`}
              />
              {row.key !== 'website' && !row.serverBacked ? (
                <button
                  type="button"
                  aria-label={`Remove ${row.label}`}
                  data-testid="remove-external-link"
                  onClick={() => removeRow(row)}
                  disabled={busy}
                  className="px-2 py-1 text-muted hover:text-text disabled:opacity-50"
                >
                  <i className="fas fa-minus text-base" aria-hidden="true"></i>
                </button>
              ) : null}
            </div>
          ))}
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Add external link"
              data-testid="add-external-link"
              onClick={() => setAdding((current) => !current)}
              disabled={busy}
              className="px-2 py-1 text-muted hover:text-text disabled:opacity-50"
            >
              <i className="fas fa-plus text-base" aria-hidden="true"></i>
            </button>
            {adding && availableKeys.length > 0 ? (
              <select
                aria-label="External link type"
                data-testid="external-link-select"
                value=""
                autoFocus
                style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-text)' }}
                className="max-w-full bg-primary border border-border text-text text-sm rounded px-2 py-1 cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent"
                onChange={(event) => addRow(event.target.value)}
              >
                <option value="" style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-text)' }}></option>
                {availableKeys.map(([key, label]) => (
                  <option
                    key={key}
                    value={key}
                    style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-text)' }}
                  >
                    {label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>
        {error ? <p className="text-xs text-red-400 mt-3">{error}</p> : null}
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-1.5 bg-button hover:bg-buttonHover rounded disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="px-4 py-1.5 bg-accent hover:bg-accentHover text-white rounded disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Save Links'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ExternalLinksEditor
