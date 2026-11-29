// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import MediaTab from '../src/components/detail/window/MediaTab.jsx'

const noop = () => {}

const baseProps = {
  game: { record_id: 1 },
  bannerUrl: '',
  bannerMediaStatus: false,
  validPreviewUrls: [],
  previewMediaStatus: false,
  importProgress: { text: '', progress: 0, total: 1 },
  onDownloadBanner: noop,
  onSelectCustomBanner: noop,
  onDeleteBanner: noop,
  onDownloadPreviews: noop,
  onDeletePreviews: noop,
  onDeleteCustomPreviews: noop,
  onRefreshMetadata: noop,
  onResetSortOrder: noop,
  onSaveSortOrder: noop,
  onMediaChanged: noop,
}

const defaultBindings = () => ({
  Shortcuts: { bindings: JSON.stringify({ pasteImage: ['Ctrl+V'] }) },
})

const api = {
  onCustomMediaProgress: noop,
  removeCustomMediaProgressListener: noop,
  getConfig: vi.fn(async () => defaultBindings()),
  onShortcutsChanged: vi.fn(() => noop),
  pasteImageFromClipboard: vi.fn(async () => ({})),
  addCustomPreviewFromUrl: vi.fn(async () => ({ url: 'https://x.test/saved.jpg' })),
  convertAndSaveBannerFromUrl: vi.fn(async () => ({ url: 'https://x.test/banner.jpg' })),
}

beforeAll(() => {
  window.electronAPI = api
})
afterAll(() => {
  delete window.electronAPI
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  api.getConfig.mockImplementation(async () => defaultBindings())
  api.onShortcutsChanged.mockImplementation(() => noop)
  api.pasteImageFromClipboard.mockImplementation(async () => ({}))
  api.addCustomPreviewFromUrl.mockImplementation(async () => ({ url: 'https://x.test/saved.jpg' }))
  api.convertAndSaveBannerFromUrl.mockImplementation(async () => ({ url: 'https://x.test/banner.jpg' }))
})

describe('MediaTab upload sidebar', () => {
  it('lays out a main column and a 360px sidebar without a FAB or popover', () => {
    const source = readFileSync('src/components/detail/window/MediaTab.jsx', 'utf8')
    expect(source).toContain('flex-1 min-w-0')
    expect(source).toContain('w-[360px] shrink-0')
    expect(source).not.toMatch(/fab-morph|cardOpen|fixed bottom/)
    render(<MediaTab {...baseProps} />)
    expect(screen.getByText('Paste URLs')).toBeTruthy()
  })

  it('names drag, paste and browse in the upload zone', () => {
    const { container } = render(<MediaTab {...baseProps} />)
    expect(container.textContent).toContain('Drag & Drop images, Paste from Clipboard')
    expect(container.textContent).toContain('or Browse')
    expect(screen.getByText('Browse').className).toContain('underline')
  })

  it('uses one format label for previews and banners', () => {
    render(<MediaTab {...baseProps} />)
    expect(screen.getByText('PNG, JPG, WebP, GIF, BMP, AVIF')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Banner', exact: true }))
    expect(screen.getByText('PNG, JPG, WebP, GIF, BMP, AVIF')).toBeTruthy()
  })

  it('keeps the paste box visible and clears it after Add Links', async () => {
    render(<MediaTab {...baseProps} />)
    const box = screen.getByRole('textbox')
    expect(box.tagName).toBe('TEXTAREA')
    expect(screen.queryByRole('button', { name: 'Add Links' })).toBeNull()

    const lines = ['https://a.test/one.jpg', 'https://b.test/two.jpg']
    fireEvent.change(box, { target: { value: `${lines[0]}\n${lines[1]}` } })
    const add = screen.getByRole('button', { name: 'Add Links' })
    expect(add.parentElement.contains(screen.getByText('Paste URLs'))).toBe(true)

    fireEvent.click(add)
    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(2))
    expect(api.addCustomPreviewFromUrl.mock.calls.map(([, , url]) => url)).toEqual(lines)
    expect(screen.getByRole('textbox').value).toBe('')
    expect(screen.getByText('a.test/one.jpg')).toBeTruthy()
    expect(screen.getByText('b.test/two.jpg')).toBeTruthy()
  })

  it('appends a pasted link with a newline and grows the box', async () => {
    render(<MediaTab {...baseProps} />)
    const box = screen.getByRole('textbox')
    fireEvent.paste(box, { clipboardData: { getData: () => 'https://a.test/one.jpg' } })

    expect(box.value).toBe('https://a.test/one.jpg\n')
    expect(api.addCustomPreviewFromUrl).not.toHaveBeenCalled()
    const source = readFileSync('src/components/detail/window/MediaTab.jsx', 'utf8')
    expect(source).toContain('window.innerHeight * 0.35')

    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))
    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('textbox').value).toBe('')
  })

  it('keeps the Media tab scrollable in a short window and bounds the sidebar', () => {
    const source = readFileSync('src/components/detail/window/MediaTab.jsx', 'utf8')
    expect(source).toContain('flex h-full gap-4 relative min-h-0')
    expect(source).toContain('w-[360px] shrink-0 h-full min-h-0')
    expect(source).toContain('flex items-center justify-between -mt-2')
    expect(source).not.toContain('No activity yet')
    const windowSource = readFileSync('src/components/detail/GameDetailsWindow.jsx', 'utf8')
    expect(windowSource).toContain("overflow-y-auto ${activeTab === 'Media' ? '' : 'pb-24'}")
    expect(windowSource).not.toContain("activeTab === 'Media' ? 'overflow-hidden'")
  })

  it('has Add Media with Clear on the right and centers the Preview/Banner switch', () => {
    render(<MediaTab {...baseProps} />)
    const label = screen.getByText('Add Media')
    const clear = screen.getByRole('button', { name: 'Clear activity' })
    expect(clear.parentElement).toBe(label.parentElement)
    const preview = screen.getByRole('button', { name: 'Preview' })
    expect(preview.parentElement.parentElement.className).toContain('justify-center')
  })

  it('clears all activity rows and keeps them cleared if progress continues', () => {
    let emit = noop
    api.onCustomMediaProgress = (handler) => { emit = handler }
    render(<MediaTab {...baseProps} />)

    act(() => emit({ id: 'p1', url: 'https://a.test/one.jpg', progress: 1, total: 2 }))
    act(() => emit({ id: 'p2', url: 'https://b.test/two.jpg', progress: 1, total: 2 }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear activity' }))
    expect(screen.queryByText('https://a.test/one.jpg')).toBeNull()
    expect(screen.queryByText('https://b.test/two.jpg')).toBeNull()

    act(() => emit({ id: 'p1', url: 'https://a.test/one.jpg', progress: 2, total: 2 }))
    expect(screen.queryByText('https://a.test/one.jpg')).toBeNull()
  })

  it('gives the activity log the remaining height and renders oldest entries at the bottom', () => {
    const source = readFileSync('src/components/detail/window/MediaTab.jsx', 'utf8')
    const css = readFileSync('src/assets/css/main.css', 'utf8')
    expect(source).toContain('flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col gap-2')
    expect(source).toContain('[...uploads].reverse().map')
    expect(css).toMatch(/\.no-scrollbar::-webkit-scrollbar\s*\{[^}]*display:\s*none/)
    expect(source).toContain('activityRef.current.scrollTop = 0')
    const activity = source.indexOf('no-scrollbar flex flex-col gap-2')
    const header = source.indexOf('Add Media</span>')
    const group = source.indexOf('flex flex-col gap-3"')
    expect(header).toBeLessThan(activity)
    expect(activity).toBeLessThan(group)
  })

  it('puts Add Links at the far right of the Paste URLs row', async () => {
    render(<MediaTab {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://a.test/one.jpg' } })
    const add = screen.getByRole('button', { name: 'Add Links' })
    expect(add.parentElement.className).toContain('justify-between')
    expect(add).toBe(add.parentElement.lastElementChild)
  })

  it('defaults to sequential and runs in parallel only when unchecked', async () => {
    const resolvers = []
    api.addCustomPreviewFromUrl.mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)))
    render(<MediaTab {...baseProps} />)
    const toggle = screen.getByLabelText('Download sequentially')
    expect(toggle.checked).toBe(true)

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'https://a.test/one.jpg\nhttps://b.test/two.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))

    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(1))
    await act(async () => resolvers[0]({ url: 'https://x.test/one' }))
    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(2))
    await act(async () => resolvers[1]({ url: 'https://x.test/two' }))

    fireEvent.click(toggle)
    expect(toggle.checked).toBe(false)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'https://a.test/three.jpg\nhttps://b.test/four.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))
    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(4))
    for (const resolve of resolvers.slice(2)) {
      await act(async () => resolve({ url: 'https://x.test/parallel' }))
    }
  })

  it('shows a compact middle-trimmed URL with the full value on hover', async () => {
    render(<MediaTab {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'https://cdn.example.com/gallery/image.png' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))
    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(1))

    expect(screen.getByText('cdn.example.com/gallery/image.png')).toBeTruthy()
    expect(screen.getByTitle('https://cdn.example.com/gallery/image.png')).toBeTruthy()
  })

  it('continues the sequential queue after a failed download', async () => {
    api.addCustomPreviewFromUrl
      .mockImplementationOnce(() => Promise.reject(new Error('bad url')))
      .mockImplementationOnce(async () => ({ url: 'https://x.test/two' }))
    render(<MediaTab {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'https://a.test/fail.jpg\nhttps://b.test/two.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))

    await waitFor(() => expect(api.addCustomPreviewFromUrl).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Error')).toBeTruthy()
    expect(screen.getByText('Done')).toBeTruthy()
  })

  it('dismisses one activity row without clearing the others', async () => {
    render(<MediaTab {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'https://a.test/one.jpg\nhttps://b.test/two.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))
    await waitFor(() => expect(screen.getByText('a.test/one.jpg')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss https://a.test/one.jpg' }))
    expect(screen.queryByText('a.test/one.jpg')).toBeNull()
    expect(screen.getByText('b.test/two.jpg')).toBeTruthy()
  })

  it('keeps a dismissed upload dismissed while progress events continue', () => {
    let emit = noop
    api.onCustomMediaProgress = (handler) => { emit = handler }
    render(<MediaTab {...baseProps} />)

    act(() => emit({ id: 'p1', url: 'https://a.test/one.jpg', progress: 1, total: 2 }))
    expect(screen.getByText('a.test/one.jpg')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Dismiss/ }))
    expect(screen.queryByText('a.test/one.jpg')).toBeNull()

    act(() => emit({ id: 'p1', url: 'https://a.test/one.jpg', progress: 2, total: 2 }))
    expect(screen.queryByText('a.test/one.jpg')).toBeNull()
  })

  it('fetches only the first pasted line when Banner is selected', async () => {
    render(<MediaTab {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Banner', exact: true }))
    const box = screen.getByRole('textbox')
    fireEvent.change(box, { target: { value: 'https://a.test/first.jpg\nhttps://b.test/second.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Links' }))

    await waitFor(() => expect(api.convertAndSaveBannerFromUrl).toHaveBeenCalledTimes(1))
    expect(api.convertAndSaveBannerFromUrl.mock.calls[0][2]).toBe('https://a.test/first.jpg')
    expect(api.addCustomPreviewFromUrl).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox').value).toBe('')
  })

  it('pastes a clipboard image on the bound shortcut and logs the activity', async () => {
    render(<MediaTab {...baseProps} />)
    fireEvent.keyDown(document, { key: 'v', ctrlKey: true })

    await waitFor(() => expect(api.pasteImageFromClipboard).toHaveBeenCalledTimes(1))
    expect(api.pasteImageFromClipboard).toHaveBeenCalledWith(1, expect.any(String))
    expect(screen.getByText('Clipboard image')).toBeTruthy()
  })

  it('leaves the clipboard shortcut to a focused textarea', () => {
    render(<MediaTab {...baseProps} />)
    const box = screen.getByRole('textbox')
    box.focus()
    fireEvent.keyDown(box, { key: 'v', ctrlKey: true })

    expect(api.pasteImageFromClipboard).not.toHaveBeenCalled()
  })

  it('ignores an unbound combo', () => {
    render(<MediaTab {...baseProps} />)
    fireEvent.keyDown(document, { key: 'a', ctrlKey: true })

    expect(api.pasteImageFromClipboard).not.toHaveBeenCalled()
  })

  it('marks the clipboard row as error when the paste invoke rejects', async () => {
    api.pasteImageFromClipboard.mockImplementationOnce(() => Promise.reject(new Error('no image')))
    render(<MediaTab {...baseProps} />)
    fireEvent.keyDown(document, { key: 'v', ctrlKey: true })

    await waitFor(() => expect(screen.getByText('Error')).toBeTruthy())
    expect(screen.getByText('no image')).toBeTruthy()
  })

  it('refreshes the preview grid after a successful clipboard paste', async () => {
    const onMediaChanged = vi.fn()
    render(<MediaTab {...baseProps} onMediaChanged={onMediaChanged} />)
    fireEvent.keyDown(document, { key: 'v', ctrlKey: true })

    await waitFor(() => expect(onMediaChanged).toHaveBeenCalledTimes(1))
  })

  it('uses a rebound shortcut from the broadcast bindings', async () => {
    let emitShortcuts = noop
    api.onShortcutsChanged.mockImplementationOnce((handler) => { emitShortcuts = handler; return noop })
    render(<MediaTab {...baseProps} />)
    act(() => emitShortcuts({ Shortcuts: { bindings: JSON.stringify({ pasteImage: ['Ctrl+Shift+V'] }) } }))

    fireEvent.keyDown(document, { key: 'v', ctrlKey: true })
    await act(async () => {})
    expect(api.pasteImageFromClipboard).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'v', ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(api.pasteImageFromClipboard).toHaveBeenCalledTimes(1))
  })

  it('fills the progress bar when a zero-total upload finishes', () => {
    let emit = noop
    api.onCustomMediaProgress = (handler) => { emit = handler }
    const { container } = render(<MediaTab {...baseProps} />)
    act(() => emit({ id: 'p1', url: 'https://a.test/one.jpg', progress: 0, total: 0 }))
    act(() => emit({ id: 'p1', url: 'https://a.test/one.jpg', progress: 2, total: 2, done: true }))

    expect(container.querySelector('.bg-progressForeground').style.width).toBe('100%')
  })

  it('marks the clipboard row as error when the IPC returns a failure', async () => {
    api.pasteImageFromClipboard.mockImplementationOnce(async () => ({ success: false, error: 'No image on clipboard' }))
    render(<MediaTab {...baseProps} />)
    fireEvent.keyDown(document, { key: 'v', ctrlKey: true })

    await waitFor(() => expect(screen.getByText('Error')).toBeTruthy())
    expect(screen.getByText('No image on clipboard')).toBeTruthy()
  })
})
