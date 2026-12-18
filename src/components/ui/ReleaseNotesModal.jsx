import { useEscapeKey } from '../../hooks/useEscapeKey.js'

// "What's New" modal, shown once after Atlas updates to a version the developer
// wrote release notes for.
//
// Separate component rather than another step bolted onto WelcomeTour: the tour
// explains the UI to a new user and runs once ever, while this explains one
// release to an existing user and runs once per release. They share a trigger
// point (app startup) and nothing else -- different content, different
// lifetime, different persistence key. Folding them together would mean one
// component branching on which of two unrelated jobs it is doing.
//
// Whether it opens at all is decided by shouldShowReleaseNotes() in
// utils/releaseNotes.js, not here. This component renders what it is given.
//
// Sits at z-[2810]: just above WelcomePage (z-[2800]) so that if both are ever
// live at once the newer information is on top, and below the tour overlay.
export default function ReleaseNotesModal({
  open,
  notes,
  showOnStartup = true,
  onToggleShowOnStartup,
  onClose,
}) {
  useEscapeKey(() => onClose?.(), open)

  if (!open || !notes) return null

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[2810] p-4"
      onClick={() => onClose?.()}
      role="presentation"
    >
      <div
        className="bg-secondary border border-border rounded-cardTheme w-full max-w-lg max-h-[90vh] flex flex-col text-text shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="release-notes-title"
      >
        <div className="px-4 py-3 border-b border-border flex items-baseline gap-2 flex-wrap">
          <h2 id="release-notes-title" className="text-lg font-semibold">
            {notes.title}
          </h2>
          {notes.date && (
            <span className="text-xs opacity-50">{notes.date}</span>
          )}
          {/* Marked on the entry by the developer, not inferred. See the
              `critical` field docs in release-notes.json -- it also overrides
              the user's startup-popup preference, so it needs to look like
              something other than a feature announcement. */}
          {notes.critical && (
            <span className="text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded bg-danger text-white">
              Important
            </span>
          )}
        </div>

        {/* min-h-0 is what makes overflow-y-auto work inside a flex column --
            without it the body grows past the container instead of scrolling,
            and a long set of notes pushes the footer off screen. */}
        <div className="px-4 py-4 overflow-y-auto min-h-0">
          <ul className="space-y-2">
            {notes.highlights.map((item, index) => (
              <li key={index} className="flex items-start gap-2 text-sm">
                <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent" />
                <span className="min-w-0 leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>
          {notes.notes && (
            <p className="mt-4 text-xs opacity-70 leading-relaxed whitespace-pre-line">
              {notes.notes}
            </p>
          )}
        </div>

        {/* flex-wrap and the gap: at a narrow window width the checkbox label
            and the button would otherwise collide. This is a desktop app, but
            its window gets dragged narrow. */}
        <div className="px-4 py-2.5 border-t border-border flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs opacity-70 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showOnStartup}
              onChange={(e) => onToggleShowOnStartup?.(e.target.checked)}
            />
            <span>Show release notes after an update</span>
          </label>
          {/* ml-auto so that when the footer wraps at a narrow window width the
              button still sits on the right of its own row rather than
              jumping to the left under the checkbox. */}
          <button
            onClick={() => onClose?.()}
            className="ml-auto px-4 py-1.5 bg-accent hover:bg-accentHover text-white rounded"
            autoFocus
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}
