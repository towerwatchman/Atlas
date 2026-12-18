// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ReleaseNotesModal from '../src/components/ui/ReleaseNotesModal.jsx'

// Render contract for the "What's New" modal. The gating rule is tested in
// tests/release-notes.test.js; this file covers only what the component does
// with what it is handed -- including the two cases where it must render
// nothing, because `open` and `notes` arrive from different places in App.jsx
// and can briefly disagree.
const NOTES = {
  version: '1.1.0',
  title: 'What\u2019s New in 1.1.0',
  date: '2026-02-01',
  highlights: ['Faster imports', 'Fixed banner art'],
  notes: 'Your library will be reindexed once on first launch.',
  critical: false,
}

describe('ReleaseNotesModal', () => {
  it('renders the title, date, every highlight and the paragraph', () => {
    render(<ReleaseNotesModal open notes={NOTES} onClose={() => {}} />)
    expect(screen.getByText('What\u2019s New in 1.1.0')).toBeTruthy()
    expect(screen.getByText('2026-02-01')).toBeTruthy()
    expect(screen.getByText('Faster imports')).toBeTruthy()
    expect(screen.getByText('Fixed banner art')).toBeTruthy()
    expect(screen.getByText(/reindexed once on first launch/)).toBeTruthy()
  })

  it('renders nothing when closed', () => {
    const { container } = render(
      <ReleaseNotesModal open={false} notes={NOTES} onClose={() => {}} />
    )
    expect(container.firstChild).toBeNull()
  })

  // `notes` is resolved asynchronously from the running version, so open=true
  // with notes=null is reachable for a render. Returning null rather than
  // throwing is what keeps that from being a white screen on startup.
  it('renders nothing when open but handed no notes', () => {
    const { container } = render(
      <ReleaseNotesModal open notes={null} onClose={() => {}} />
    )
    expect(container.firstChild).toBeNull()
  })

  it('reports dismissal so the version can be marked seen', () => {
    const onClose = vi.fn()
    render(<ReleaseNotesModal open notes={NOTES} onClose={onClose} />)
    fireEvent.click(screen.getByText('Got it'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('reports the checkbox state so it can be persisted to config', () => {
    const onToggle = vi.fn()
    render(
      <ReleaseNotesModal
        open
        notes={NOTES}
        showOnStartup
        onToggleShowOnStartup={onToggle}
        onClose={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('checkbox'))
    expect(onToggle).toHaveBeenCalledWith(false)
  })

  it('reflects the stored preference rather than always appearing checked', () => {
    render(
      <ReleaseNotesModal open notes={NOTES} showOnStartup={false} onClose={() => {}} />
    )
    expect(screen.getByRole('checkbox').checked).toBe(false)
  })

  // The badge is the only visual difference between an announcement and
  // something the user has to act on, and a critical entry is the one thing
  // that bypasses their startup preference -- so it has to be visible.
  it('marks a critical entry and leaves an ordinary one unmarked', () => {
    const { unmount } = render(
      <ReleaseNotesModal open notes={{ ...NOTES, critical: true }} onClose={() => {}} />
    )
    expect(screen.getByText('Important')).toBeTruthy()
    unmount()

    render(<ReleaseNotesModal open notes={NOTES} onClose={() => {}} />)
    expect(screen.queryByText('Important')).toBeNull()
  })

  it('omits the date and paragraph rows when the entry has neither', () => {
    render(
      <ReleaseNotesModal
        open
        notes={{ ...NOTES, date: null, notes: null }}
        onClose={() => {}}
      />
    )
    expect(screen.queryByText('2026-02-01')).toBeNull()
    expect(screen.queryByText(/reindexed/)).toBeNull()
    expect(screen.getByText('Faster imports')).toBeTruthy()
  })

  it('closes on Escape', () => {
    const onClose = vi.fn()
    render(<ReleaseNotesModal open notes={NOTES} onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  // Clicking inside must not dismiss: the checkbox and any selected text sit
  // inside the panel, and a stray click landing on the backdrop handler would
  // close the modal mid-interaction and mark the version read.
  it('does not close on a click inside the panel', () => {
    const onClose = vi.fn()
    render(<ReleaseNotesModal open notes={NOTES} onClose={onClose} />)
    fireEvent.click(screen.getByText('Faster imports'))
    expect(onClose).not.toHaveBeenCalled()
  })
})
