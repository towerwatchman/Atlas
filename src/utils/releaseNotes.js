// Release-note lookup and the rule for whether the "What's New" modal opens.
//
// Kept as pure functions in utils rather than inside the modal component so the
// decision can be tested without rendering anything. The gating rule is the
// part worth testing: it has four inputs and a wrong answer is either a popup
// that will not go away or a release whose notes nobody ever sees.
//
// Notes are BUNDLED (release-notes.json is imported, not fetched). That is a
// deliberate trade against reading the GitHub release body at runtime:
//   - works offline and on first launch, with no network round trip;
//   - cannot drift from the binary it describes, because it ships inside it;
//   - the notes are reviewable in the pull request that bumps the version,
//     which is where a reviewer can actually catch a wrong claim.
// The cost is that notes cannot be edited after a release is cut. For a desktop
// app that ships a build per release, that is the correct side of the trade:
// an edit means a new build anyway.
import notesByVersion from '../../release-notes.json'

// localStorage, matching WELCOME_SEEN_KEY and WELCOME_TOUR_SEEN_KEY. Per-install
// rather than per-config on purpose: config.ini is synced or hand-copied between
// machines by some users, and "I already read this" is a property of the screen
// in front of you, not of the configuration.
export const RELEASE_NOTES_SEEN_KEY = 'atlasReleaseNotesSeenVersion'

// Normalizes a version for use as a lookup key. app.getVersion() returns
// package.json's version with no prefix, so the strip is defensive rather than
// load-bearing -- but a key written as "v0.9.17" by someone editing the JSON by
// hand is the obvious mistake to absorb rather than to silently not match.
export function normalizeVersionKey(version) {
  return String(version ?? '').trim().replace(/^v+/i, '')
}

// The notes for one version, or null. Returns null for anything malformed
// rather than a partial object: a modal with a title and no bullets is worse
// than no modal, and "the dev wrote notes" has to mean "there is something to
// read".
export function getReleaseNotes(version, source = notesByVersion) {
  const key = normalizeVersionKey(version)
  if (!key) return null
  // Underscore keys are documentation inside the JSON file (_README), not
  // versions. Excluded here rather than by trusting that no version can start
  // with an underscore, so the file can carry more metadata later.
  if (key.startsWith('_')) return null

  const entry = source?.[key]
  if (!entry || typeof entry !== 'object') return null

  const highlights = Array.isArray(entry.highlights)
    ? entry.highlights.map((h) => String(h ?? '').trim()).filter(Boolean)
    : []
  if (highlights.length === 0) return null

  return {
    version: key,
    title: String(entry.title || '').trim() || `What's New in ${key}`,
    date: String(entry.date || '').trim() || null,
    highlights,
    notes: String(entry.notes || '').trim() || null,
    critical: entry.critical === true,
  }
}

// Every version in the file that has usable notes, newest-first by file order
// reversed. Used by the About modal's "Release notes" view so the notes remain
// reachable after they have been dismissed -- without this, switching the
// startup popup off would make the dev's notes unreadable, which defeats the
// point of having written them.
export function listReleaseNotes(source = notesByVersion) {
  return Object.keys(source || {})
    .filter((key) => !key.startsWith('_'))
    .map((key) => getReleaseNotes(key, source))
    .filter(Boolean)
    .reverse()
}

export function readSeenVersion(storage) {
  try {
    return storage?.getItem(RELEASE_NOTES_SEEN_KEY) || null
  } catch {
    // Private mode / disabled storage. Treated as "nothing seen": the modal may
    // reappear next launch, which is a far smaller problem than throwing during
    // startup.
    return null
  }
}

export function markSeenVersion(version, storage) {
  try {
    storage?.setItem(RELEASE_NOTES_SEEN_KEY, normalizeVersionKey(version))
  } catch {
    // Best-effort, as above.
  }
}

/**
 * Whether the "What's New" modal should open for this launch.
 *
 * The rules, and why each one is there:
 *
 *  - No notes for the running version -> no modal. This is the default state of
 *    the file and therefore the default behaviour: a release with nothing worth
 *    saying interrupts nobody.
 *
 *  - Already acknowledged this exact version -> no modal. Keyed to the version
 *    string, not a boolean, so the next version with notes shows again without
 *    anything having to be reset.
 *
 *  - First run -> no modal, but the version is still marked seen by the caller.
 *    A user installing Atlas for the first time has nothing to catch up on;
 *    "what changed" is meaningless to them, and it would be their THIRD modal
 *    after the welcome page and the age prompt. Marking it seen stops it
 *    ambushing them on second launch instead.
 *
 *  - Startup popup switched off -> no modal, UNLESS the entry is marked
 *    critical. A user who turned this off has said they do not want release
 *    announcements, and that is honoured. A data migration or a removed feature
 *    is not an announcement, and the people who switched the popup off are
 *    exactly the people who would otherwise be blindsided. `critical` is
 *    documented in release-notes.json as a fire alarm, not a loudspeaker.
 */
export function shouldShowReleaseNotes({
  version,
  seenVersion,
  isFirstRun = false,
  enabled = true,
  source = notesByVersion,
}) {
  const notes = getReleaseNotes(version, source)
  if (!notes) return false
  if (isFirstRun) return false
  if (normalizeVersionKey(seenVersion) === notes.version) return false
  if (!enabled && !notes.critical) return false
  return true
}

export default notesByVersion
