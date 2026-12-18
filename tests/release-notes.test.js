import { describe, it, expect } from 'vitest'
import {
  RELEASE_NOTES_SEEN_KEY,
  getReleaseNotes,
  listReleaseNotes,
  markSeenVersion,
  normalizeVersionKey,
  readSeenVersion,
  shouldShowReleaseNotes,
} from '../src/utils/releaseNotes.js'

// A stand-in for release-notes.json. The real file is deliberately NOT used as
// the fixture: it changes every release, so asserting against it would make
// this suite fail on a correct change to the notes and pass on a broken change
// to the logic.
const FIXTURE = {
  _README: ['documentation, not a version'],
  '1.0.0': { highlights: ['First real release'] },
  '1.1.0': {
    title: 'Custom title',
    date: '2026-02-01',
    highlights: ['One', 'Two'],
    notes: 'Extra paragraph.',
  },
  '1.2.0': { highlights: ['Breaking change'], critical: true },
  // A version the dev added with no usable content. Must behave as if absent,
  // not as an empty modal.
  '1.3.0': { title: 'Nothing to say', highlights: [] },
  '1.4.0': { highlights: ['  ', ''] },
}

const makeStorage = (initial = {}) => {
  const data = { ...initial }
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v) },
    data,
  }
}

describe('normalizeVersionKey', () => {
  it('strips a v prefix so a hand-written key still matches', () => {
    expect(normalizeVersionKey('v1.2.3')).toBe('1.2.3')
    expect(normalizeVersionKey('1.2.3')).toBe('1.2.3')
    expect(normalizeVersionKey('  1.2.3  ')).toBe('1.2.3')
  })

  it('returns an empty string for nothing rather than "undefined"', () => {
    expect(normalizeVersionKey(undefined)).toBe('')
    expect(normalizeVersionKey(null)).toBe('')
  })
})

describe('getReleaseNotes', () => {
  it('returns the entry for an exact version match', () => {
    const notes = getReleaseNotes('1.0.0', FIXTURE)
    expect(notes).toMatchObject({ version: '1.0.0', highlights: ['First real release'] })
  })

  it('defaults the title to the version when none is given', () => {
    expect(getReleaseNotes('1.0.0', FIXTURE).title).toBe("What's New in 1.0.0")
  })

  it('keeps a custom title, date and paragraph', () => {
    expect(getReleaseNotes('1.1.0', FIXTURE)).toMatchObject({
      title: 'Custom title',
      date: '2026-02-01',
      highlights: ['One', 'Two'],
      notes: 'Extra paragraph.',
      critical: false,
    })
  })

  it('returns null for a version with no entry', () => {
    expect(getReleaseNotes('9.9.9', FIXTURE)).toBeNull()
  })

  // The whole feature rests on "no notes means no popup". An entry that exists
  // but has nothing readable in it has to count as no notes, or a developer who
  // adds a stub key ships an empty modal to every user.
  it('treats an entry with no usable highlights as absent', () => {
    expect(getReleaseNotes('1.3.0', FIXTURE)).toBeNull()
    expect(getReleaseNotes('1.4.0', FIXTURE)).toBeNull()
  })

  it('ignores underscore-prefixed documentation keys', () => {
    expect(getReleaseNotes('_README', FIXTURE)).toBeNull()
  })

  it('reads the critical flag only when it is exactly true', () => {
    expect(getReleaseNotes('1.2.0', FIXTURE).critical).toBe(true)
    expect(getReleaseNotes('1.0.0', FIXTURE).critical).toBe(false)
  })
})

describe('listReleaseNotes', () => {
  it('lists only versions with usable notes, newest first', () => {
    expect(listReleaseNotes(FIXTURE).map((n) => n.version)).toEqual([
      '1.2.0', '1.1.0', '1.0.0',
    ])
  })

  // The shipped file must parse and must not be accidentally empty of
  // structure -- it is imported at module load, so a syntax error there breaks
  // the renderer bundle rather than just this feature.
  it('reads the real release-notes.json without throwing', () => {
    expect(() => listReleaseNotes()).not.toThrow()
  })
})

describe('shouldShowReleaseNotes', () => {
  const base = { source: FIXTURE, seenVersion: null, isFirstRun: false, enabled: true }

  it('shows notes for a version that has them and has not been seen', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.0.0' })).toBe(true)
  })

  // The default state of the file, and the behaviour that was asked for: a
  // release the developer wrote nothing for interrupts nobody.
  it('shows nothing when the running version has no notes', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '9.9.9' })).toBe(false)
  })

  it('shows nothing once that exact version has been acknowledged', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.0.0', seenVersion: '1.0.0' })).toBe(false)
  })

  // Keyed to the version string rather than a boolean, so the next release with
  // notes shows without anything being reset.
  it('shows again for a newer version after an older one was acknowledged', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.1.0', seenVersion: '1.0.0' })).toBe(true)
  })

  it('matches a seen version written with a v prefix', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.0.0', seenVersion: 'v1.0.0' })).toBe(false)
  })

  it('shows nothing on a first run, even when notes exist', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.0.0', isFirstRun: true })).toBe(false)
  })

  it('shows nothing when the user switched the startup popup off', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.0.0', enabled: false })).toBe(false)
  })

  // The one override. A user who opted out has opted out of announcements, not
  // out of being told their data is about to be migrated.
  it('shows a critical entry even with the startup popup off', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.2.0', enabled: false })).toBe(true)
  })

  // Critical is an override for the preference, NOT for having already read it.
  // Otherwise a critical release becomes a modal the user cannot dismiss.
  it('does not re-show a critical entry that was already acknowledged', () => {
    expect(shouldShowReleaseNotes({
      ...base, version: '1.2.0', seenVersion: '1.2.0', enabled: false,
    })).toBe(false)
  })

  it('does not show a critical entry on a first run either', () => {
    expect(shouldShowReleaseNotes({ ...base, version: '1.2.0', isFirstRun: true })).toBe(false)
  })
})

describe('seen-version persistence', () => {
  it('round-trips through storage under the documented key', () => {
    const storage = makeStorage()
    markSeenVersion('1.1.0', storage)
    expect(storage.data[RELEASE_NOTES_SEEN_KEY]).toBe('1.1.0')
    expect(readSeenVersion(storage)).toBe('1.1.0')
  })

  it('normalizes on write so a v-prefixed version compares equal later', () => {
    const storage = makeStorage()
    markSeenVersion('v2.0.0', storage)
    expect(readSeenVersion(storage)).toBe('2.0.0')
  })

  // Disabled or throwing storage must not take the app down during startup --
  // this runs inside the boot path, before anything is on screen.
  it('survives storage that throws rather than failing startup', () => {
    const hostile = {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
    }
    expect(readSeenVersion(hostile)).toBeNull()
    expect(() => markSeenVersion('1.0.0', hostile)).not.toThrow()
    expect(readSeenVersion(undefined)).toBeNull()
  })

  // With unreadable storage every launch looks like "never seen", so the gate
  // must still be the notes themselves. A repeating modal is tolerable; a crash
  // or a modal for a version with no notes is not.
  it('still gates on notes existing when nothing can be read back', () => {
    expect(shouldShowReleaseNotes({
      source: FIXTURE, version: '9.9.9', seenVersion: null, enabled: true,
    })).toBe(false)
  })
})
