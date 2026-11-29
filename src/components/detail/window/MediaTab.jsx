import { useState, useEffect, useCallback, useRef } from 'react'
import SafeImage from '../../ui/SafeImage.jsx'
import SourceIcon from '../../ui/SourceIcon.jsx'
import { SHOW_LOCATION_BADGES } from '../../../assets/icons/sourceIcons'
import PreviewLightbox from '../page/PreviewLightbox.jsx'
import { gamesPlusShieldSrc, isGamesPlusGame, isLcPreviewUrl } from '../../../utils/gamesPlus.js'
import { comboFromEvent, readBindings, buildShortcutIndex } from '../../../lib/keyboardShortcuts.js'

// Mirrors CUSTOM_IMAGE_EXTENSIONS in electron/ipc/media.js. Duplicated across
// the process boundary on purpose: this one gives immediate feedback on a
// drop, the main-process one is the check that actually protects the library.
const IMAGE_EXTENSIONS = /\.(webp|png|jpe?g|gif|bmp|avif|jfif)$/i
const IMAGE_FORMAT_LABEL = 'PNG, JPG, WebP, GIF, BMP, AVIF'

const gamesPlusBanner = (game, bannerUrl) =>
  isGamesPlusGame(game) && isLcPreviewUrl(bannerUrl) ? gamesPlusShieldSrc : bannerUrl

const shortUrlLabel = (url) => {
  const text = String(url || '').replace(/^https?:\/\//, '')
  if (text.length <= 42) return text
  return `${text.slice(0, 21)}…${text.slice(-21)}`
}

export default function MediaTab({
  game, bannerUrl, bannerMediaStatus,
  validPreviewUrls, previewMediaStatus,
  importProgress,
  onDownloadBanner, onSelectCustomBanner, onDeleteBanner,
  onDownloadPreviews, onDeletePreviews, onDeleteCustomPreviews, onRefreshMetadata,
  onSaveSortOrder, onResetSortOrder,
  onMediaChanged,
}) {
  const hideBannerDownload = isGamesPlusGame(game) && isLcPreviewUrl(bannerUrl)
  const displayBannerUrl = gamesPlusBanner(game, bannerUrl)
  const displayBannerStatus = hideBannerDownload ? 'Title contains text-only metadata' : bannerMediaStatus
  const [lightboxIndex, setLightboxIndex] = useState(null)
  const [previewOrder, setPreviewOrder] = useState(validPreviewUrls || [])
  const [dragIndex, setDragIndex] = useState(null)
  const [target, setTarget] = useState('preview')
  const [uploads, setUploads] = useState([])
  const [dropError, setDropError] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [sequential, setSequential] = useState(true)
  const urlBoxRef = useRef(null)
  const activityRef = useRef(null)
  const dismissedIds = useRef(new Set())
  // A ref keeps the keydown listener stable while Settings can rebind at any time.
  const shortcutIndexRef = useRef(buildShortcutIndex(readBindings(null)))

  useEffect(() => {
    setPreviewOrder(validPreviewUrls || [])
  }, [validPreviewUrls])

  useEffect(() => {
    let active = true
    let broadcastSeen = false
    const applyBindings = (bindings) => {
      if (active) shortcutIndexRef.current = buildShortcutIndex(readBindings(bindings))
    }
    const api = window.electronAPI
    if (typeof api?.getConfig === 'function') {
      api.getConfig().then((bindings) => {
        if (active && !broadcastSeen) applyBindings(bindings)
      }).catch(() => {})
    }
    const unsubscribe = typeof api?.onShortcutsChanged === 'function'
      ? api.onShortcutsChanged((bindings) => {
        broadcastSeen = true
        applyBindings(bindings)
      })
      : null
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  const isTextInputTarget = (node) => {
    if (!node) return false
    const tag = node.tagName?.toLowerCase()
    return tag === 'input' || tag === 'textarea' || tag === 'select' || node.isContentEditable
  }

  // App.jsx leaves pasteImage to the detail window, so the shortcut lands here.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.defaultPrevented || event.repeat || isTextInputTarget(event.target)) return
      const combo = comboFromEvent(event)
      if (!combo || shortcutIndexRef.current[combo] !== 'pasteImage') return
      event.preventDefault()
      const id = crypto.randomUUID()
      setUploads((prev) => [...prev, { id, name: 'Clipboard image', progress: 0, total: 0, status: 'uploading' }])
      Promise.resolve()
        .then(() => window.electronAPI.pasteImageFromClipboard?.(game.record_id, id))
        .then((result) => {
          if (result?.success === false) {
            setUploads((prev) => prev.map((u) => u.id === id ? { ...u, status: 'error', error: result.error } : u))
          } else {
            onMediaChanged?.()
          }
        })
        .catch((err) => {
          setUploads((prev) => prev.map((u) => u.id === id ? { ...u, status: 'error', error: err?.message } : u))
        })
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [game.record_id])

  useEffect(() => {
    const box = urlBoxRef.current
    if (!box) return
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, window.innerHeight * 0.35)}px`
  }, [urlInput])

  useEffect(() => {
    // New entries render first, so keep them in view when the list overflows.
    if (activityRef.current) activityRef.current.scrollTop = 0
  }, [uploads.length])

  const handleMediaProgress = useCallback((data) => {
    if (!data?.id || dismissedIds.current.has(data.id)) return
    setUploads((prev) => {
      const exists = prev.find((u) => u.id === data.id)
      if (!exists && !data.done) {
        return [...prev, { id: data.id, name: data.url || data.id, progress: data.progress || 0, total: data.total || 0, status: 'uploading' }]
      }
      return prev.map((u) => {
        if (u.id !== data.id) return u
        if (data.error) return { ...u, status: 'error', error: data.error }
        if (data.done) return { ...u, progress: data.total || u.total, total: data.total || u.total, status: 'done', url: data.url }
        return { ...u, progress: data.progress, total: data.total }
      })
    })
  }, [])

  useEffect(() => {
    if (typeof window.electronAPI.onCustomMediaProgress !== 'function') return
    window.electronAPI.onCustomMediaProgress(handleMediaProgress)
    return () => {
      if (typeof window.electronAPI.removeCustomMediaProgressListener === 'function') {
        window.electronAPI.removeCustomMediaProgressListener(handleMediaProgress)
      }
    }
  }, [handleMediaProgress])

  const handleDragStart = (e, index) => {
    setDragIndex(index)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOver = (e, index) => {
    e.preventDefault()
    if (dragIndex === null || dragIndex === index) return
    const next = [...previewOrder]
    const [moved] = next.splice(dragIndex, 1)
    next.splice(index, 0, moved)
    setPreviewOrder(next)
    setDragIndex(index)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    if (dragIndex === null) return
    const finalOrder = [...previewOrder]
    setDragIndex(null)
    setPreviewOrder(finalOrder)
    if (typeof onSaveSortOrder === 'function') {
      // reorder-reviews expects display URLs, not the enriched objects.
      onSaveSortOrder(finalOrder.map((p) => p?.url || p))
    }
  }

  const handleDragEnd = () => {
    setDragIndex(null)
  }

  const handleOpenImageFolder = async () => {
    try {
      const result = await window.electronAPI.openGameImageFolder?.(game.record_id)
      if (!result?.success) {
        alert(`Failed to open image folder: ${result?.error || 'Unknown error'}`)
      }
    } catch (err) {
      console.error('Error opening image folder:', err)
      alert(`Failed to open image folder: ${err.message || 'Unknown error'}`)
    }
  }

  const processFiles = async (files) => {
    if (!files || files.length === 0) return
    const items = files.map((f) => ({ id: crypto.randomUUID(), srcPath: f, name: f.split(/[\\/]/).pop() }))
    setUploads((prev) => [...prev, ...items.map((u) => ({ ...u, progress: 0, total: items.length, status: 'uploading' }))])
    try {
      if (target === 'banner') {
        const first = items[0]
        if (!first) return
        await window.electronAPI.convertAndSaveBanner(game.record_id, first.srcPath, { progressId: first.id })
        setUploads((prev) => prev.map((u) => u.id === first.id ? { ...u, status: 'done' } : u))
      } else {
        const result = await window.electronAPI.addCustomPreviews(game.record_id, items)
        result?.forEach((r) => {
          if (r?.url) {
            setUploads((prev) => prev.map((u) => u.id === r.id ? { ...u, url: r.url, status: 'done' } : u))
          }
        })
      }
      onMediaChanged?.()
    } catch (err) {
      setUploads((prev) => prev.map((u) => {
        if (items.some((i) => i.id === u.id)) return { ...u, status: 'error', error: err.message }
        return u
      }))
    }
  }

  const handleFileSelect = async () => {
    try {
      const paths = await window.electronAPI.selectFiles({ images: true })
      if (!paths || paths.length === 0) return
      await processFiles(paths)
    } catch (err) {
      console.error('File select failed:', err)
    }
  }

  const handleDropZone = (e) => {
    e.preventDefault()
    e.stopPropagation()
    const files = Array.from(e.dataTransfer.files || [])
    const paths = []
    const rejected = []
    for (const f of files) {
      const resolved = (typeof window.electronAPI.getDroppedFilePath === 'function'
        ? window.electronAPI.getDroppedFilePath(f)
        : '') || f.path || ''
      if (!resolved) continue
      // A dropped path skips the file dialog entirely, so this is the only
      // filter on the way in. The main process re-checks before copying; this
      // is here to say so immediately rather than after a round-trip.
      if (!IMAGE_EXTENSIONS.test(resolved)) {
        rejected.push(resolved.split(/[\\/]/).pop())
        continue
      }
      paths.push(resolved)
    }
    setDropError(rejected.length > 0 ? `Not an image: ${rejected.join(', ')}` : '')
    processFiles(paths)
  }

  const handleUrlPaste = (event) => {
    event.preventDefault()
    const text = event.clipboardData.getData('text').trim()
    if (!text) return
    setUrlInput((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${text}\n`)
  }

  const handleUrlFetch = async () => {
    const lines = urlInput.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    setUrlInput('')
    if (lines.length === 0) return
    const urls = target === 'banner' ? lines.slice(0, 1) : lines
    const items = urls.map((url) => ({
      id: crypto.randomUUID(),
      url,
      name: url,
      progress: 0,
      total: 0,
      status: 'uploading',
    }))
    setUploads((prev) => [...prev, ...items])
    const download = async (item) => {
      try {
        const result = target === 'banner'
          ? await window.electronAPI.convertAndSaveBannerFromUrl(game.record_id, item.id, item.url)
          : await window.electronAPI.addCustomPreviewFromUrl(game.record_id, item.id, item.url)
        setUploads((prev) => prev.map((u) => u.id === item.id ? { ...u, status: 'done', url: result?.url } : u))
      } catch (err) {
        setUploads((prev) => prev.map((u) => u.id === item.id ? { ...u, status: 'error', error: err.message } : u))
      }
    }
    if (sequential) {
      for (const item of items) await download(item)
    } else {
      await Promise.all(items.map(download))
    }
    onMediaChanged?.()
  }

  return (
    <div className="flex h-full gap-4 relative min-h-0">
      {importProgress.text && (
        <div className="absolute bottom-[60px] left-1/2 transform -translate-x-1/2 w-[800px] bg-primary flex items-center justify-center p-2 z-[1500] border border-border opacity-95">
          <div className="flex items-center w-[800px]">
            <span className="w-[450px] text-[10px] text-text">{importProgress.text}</span>
            <div className="relative w-[300px]">
              <div className="h-[15px] bg-progressBackground rounded overflow-hidden">
                <div className="h-full bg-progressForeground" style={{ width: `${(importProgress.progress / (importProgress.total || 1)) * 100}%` }}></div>
              </div>
              <span className="absolute inset-0 flex items-center justify-center text-[10px] text-text">
                Image {importProgress.progress}/{importProgress.total}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col flex-1 min-w-0 gap-4">
      <div className="flex justify-end gap-2">
        <button
          onClick={handleOpenImageFolder}
          disabled={!game?.record_id}
          className="px-4 py-1 bg-button hover:bg-buttonHover rounded disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Open Image Folder
        </button>
        <button onClick={onRefreshMetadata} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Refresh Media Links</button>
      </div>

      <div className="flex flex-col shrink-0 h-[320px]">
        <label>Banner Image</label>
        <p className="text-xs opacity-60 mb-1">{displayBannerStatus}</p>
        {displayBannerUrl ? (
          <div className="flex flex-col flex-grow min-h-0">
            <SafeImage
              src={displayBannerUrl}
              alt="Banner"
              className="w-full flex-1 min-h-0 object-contain rounded"
              fallbackLabel="Banner unavailable"
              onError={() => console.error('Failed to load banner:', displayBannerUrl)}
            />
            <div className="flex space-x-2 mt-2 shrink-0">
              {!hideBannerDownload && (
                <button onClick={onDownloadBanner} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Download Banner</button>
              )}
              <button onClick={onSelectCustomBanner} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Select Custom Banner</button>
              <button onClick={onDeleteBanner} className="px-4 py-1 bg-danger text-white rounded hover:bg-dangerHover">Delete Downloaded Banner</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col flex-grow min-h-0 items-start justify-end">
            <div className="flex space-x-2">
              <button onClick={onDownloadBanner} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Download Banner</button>
              <button onClick={onSelectCustomBanner} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Select Custom Banner</button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col flex-1 min-h-0">
        <label>Preview Images</label>
        <p className="text-xs opacity-60 mb-1">{previewMediaStatus}</p>
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div
            className="grid gap-2 p-2"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}
          >
            {Array.isArray(previewOrder) && previewOrder.length > 0 ? (
              previewOrder.map((p, index) => {
                const url = p?.url || p
                const location = p?.location
                const source = p?.source
                return (
                  <div key={url || p?.identifier || index} className="relative">
                    <SafeImage
                      src={url}
                      alt={`Preview ${index + 1}`}
                      className="w-full aspect-video object-contain bg-primary rounded cursor-move"
                      style={{ opacity: dragIndex === index ? 0.5 : 1 }}
                      fallbackLabel="Preview unavailable"
                      draggable
                      onDragStart={(e) => handleDragStart(e, index)}
                      onDragOver={(e) => handleDragOver(e, index)}
                      onDrop={handleDrop}
                      onDragEnd={handleDragEnd}
                      onClick={() => setLightboxIndex(index)}
                    />
                    {SHOW_LOCATION_BADGES.remote && location === 'remote' && (
                      <span
                        title="Streaming from web"
                        className="absolute bottom-1 right-1 flex items-center justify-center w-5 h-5 rounded-full bg-black/35 text-white leading-none"
                      >
                        <i className="fas fa-cloud text-xs" aria-hidden="true"></i>
                      </span>
                    )}
                    {SHOW_LOCATION_BADGES.local && location === 'local' && (
                      <span
                        title="Downloaded"
                        className="absolute bottom-1 right-1 flex items-center justify-center w-5 h-5 rounded-full bg-green-400 text-white leading-none"
                      >
                        <i className="fas fa-check text-xs" aria-hidden="true"></i>
                      </span>
                    )}
                    {SHOW_LOCATION_BADGES.custom && location === 'custom' && (
                      <span
                        title="Uploaded"
                        className="absolute bottom-1 right-1 flex items-center justify-center w-5 h-5 rounded-full bg-blue-500 text-white leading-none"
                      >
                        <i className="fas fa-user text-xs" aria-hidden="true"></i>
                      </span>
                    )}
                    {source && (
                      <span
                        title={source}
                        className="absolute top-1 right-1 flex items-center justify-center h-5 max-w-[4rem] px-1 rounded bg-black/65"
                      >
                        <SourceIcon source={source} size={14} />
                      </span>
                    )}
                  </div>
                )
              })
            ) : (
              <p>No previews available</p>
            )}
          </div>
        </div>
        <div className="flex space-x-2 mt-2">
          <button onClick={onResetSortOrder} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Reset Sort Order</button>
          <button onClick={onDownloadPreviews} className="px-4 py-1 bg-button hover:bg-buttonHover rounded">Download All Previews</button>
          {Array.isArray(validPreviewUrls) && validPreviewUrls.length > 0 && (
            <button onClick={onDeletePreviews} className="px-4 py-1 bg-danger text-white rounded hover:bg-dangerHover">Delete Downloaded Previews</button>
          )}
          <button onClick={onDeleteCustomPreviews} className="px-4 py-1 bg-danger text-white rounded hover:bg-dangerHover">Delete Custom Previews</button>
        </div>
      </div>

    </div>

    <aside className="w-[360px] shrink-0 h-full min-h-0 border-l border-border flex flex-col gap-3 p-3">
      <div className="flex items-center justify-between -mt-2">
        <span className="text-sm font-semibold text-text">Add Media</span>
        <button
          type="button"
          onClick={() => {
            uploads.forEach((u) => dismissedIds.current.add(u.id))
            setUploads([])
          }}
          aria-label="Clear activity"
          className="px-2 py-1 bg-button hover:bg-buttonHover rounded text-xs text-text"
        >
          Clear
        </button>
      </div>
      <div ref={activityRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col gap-2">
        {[...uploads].reverse().map((u) => (
          <div key={u.id} className="bg-primary border border-border rounded p-2">
            <div className="flex items-center gap-2 text-xs text-text mb-1">
              <span className="truncate flex-1" title={u.name}>{shortUrlLabel(u.name)}</span>
              <span className="shrink-0">
                {u.status === 'done' && 'Done'}
                {u.status === 'error' && 'Error'}
                {u.status === 'uploading' && `${u.progress}/${u.total || '?'}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  dismissedIds.current.add(u.id)
                  setUploads((prev) => prev.filter((item) => item.id !== u.id))
                }}
                aria-label={`Dismiss ${u.name}`}
                className="px-1 text-muted hover:text-text"
              >
                ×
              </button>
            </div>
            {(u.status === 'uploading' || u.status === 'done') && (
              <div className="h-2 bg-progressBackground rounded overflow-hidden">
                <div
                  className="h-full bg-progressForeground"
                  style={{ width: `${u.total ? (u.progress / u.total) * 100 : 0}%` }}
                ></div>
              </div>
            )}
            {u.error && <p className="text-[10px] text-danger mt-1">{u.error}</p>}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3">
      <div className="flex justify-center">
        <div className="flex rounded overflow-hidden border border-border">
          <button
            onClick={() => setTarget('preview')}
            className={`px-3 py-1 text-xs ${target === 'preview' ? 'bg-accent text-white' : 'bg-button text-text'}`}
          >
            Preview
          </button>
          <button
            onClick={() => setTarget('banner')}
            className={`px-3 py-1 text-xs ${target === 'banner' ? 'bg-accent text-white' : 'bg-button text-text'}`}
          >
            Banner
          </button>
        </div>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={handleFileSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleFileSelect()
          }
        }}
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          handleDropZone(e)
        }}
        className="flex flex-col items-center justify-center gap-1 p-4 border-2 border-dashed border-border rounded-lg cursor-pointer hover:border-muted transition-colors"
      >
        <i className="fas fa-cloud-upload-alt text-lg text-muted"></i>
        <span className="text-xs text-text text-center">Drag &amp; Drop images, Paste from Clipboard</span>
        <span className="text-xs text-text text-center">
          or <span className="text-accent underline underline-offset-2">Browse</span>
        </span>
        <span className="text-[10px] text-muted">{IMAGE_FORMAT_LABEL}</span>
      </div>

      {dropError && (
        <p className="text-xs text-danger" role="alert">{dropError}</p>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-text">Paste URLs</span>
          {urlInput.trim() && (
            <button
              onClick={handleUrlFetch}
              className="px-3 py-1 bg-accent text-white rounded text-xs hover:bg-accentHover"
            >
              Add Links
            </button>
          )}
        </div>
        <textarea
          ref={urlBoxRef}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onPaste={handleUrlPaste}
          placeholder="One URL per line"
          rows={4}
          className="w-full bg-primary border border-border rounded px-2 py-1 text-xs text-text resize-none overflow-y-auto"
        />
        <label className="flex items-center gap-2 text-xs text-text">
          <input
            type="checkbox"
            checked={sequential}
            onChange={(e) => setSequential(e.target.checked)}
          />
          Download sequentially
        </label>
      </div>
      </div>
    </aside>

      <PreviewLightbox
        previews={validPreviewUrls || []}
        lightboxIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onPrev={() => setLightboxIndex((i) => (i === null ? i : (i - 1 + validPreviewUrls.length) % validPreviewUrls.length))}
        onNext={() => setLightboxIndex((i) => (i === null ? i : (i + 1) % validPreviewUrls.length))}
      />
    </div>
  )
}
