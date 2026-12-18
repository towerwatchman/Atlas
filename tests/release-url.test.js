import { describe, it, expect } from 'vitest'
import { releaseUrlFor } from '../src/utils/releaseUrl.js'
import { APP_REPO_URL } from '../src/utils/appRepo.js'

// These assertions are built from APP_REPO_URL rather than a literal
// `https://github.com/<owner>/Atlas/...`. Hardcoding the owner here is what
// made the old version of this file a liability: it pinned the test to one
// owner, so transferring the project turned a correct change into six failing
// assertions and taught whoever hit them to update the literal rather than ask
// whether the derivation was right. What this file is actually contracting is
// the TAG SHAPE -- `/releases/tag/v<version>` -- not who owns the repository.
//
// tests/app-repo.test.js is the file that asserts the owner/repo itself.
describe('releaseUrlFor', () => {
  it('points at the tagged release for the given version', () => {
    expect(releaseUrlFor('0.9.9')).toBe(`${APP_REPO_URL}/releases/tag/v0.9.9`)
  })

  it('keeps the version string untouched in the tag', () => {
    expect(releaseUrlFor('0.9.9-nightly.459')).toBe(
      `${APP_REPO_URL}/releases/tag/v0.9.9-nightly.459`
    )
  })

  // A version that already carries the prefix is normalized, not doubled.
  // app.getVersion() returns package.json's version, which has no prefix, so
  // this cannot fire today -- but `vv1.2.3` is not a tag either release
  // workflow creates, so building it would only produce a 404.
  it('does not double a leading v prefix', () => {
    expect(releaseUrlFor('v1.2.3')).toBe(`${APP_REPO_URL}/releases/tag/v1.2.3`)
  })

  // The tag format is not arbitrary: main.yml tags v$(package.json version)
  // and nightly.yml tags v${base}-nightly.${run_number}. These two cases are
  // the shapes those workflows actually publish.
  it('matches the tag the release workflows publish', () => {
    expect(releaseUrlFor('0.9.9')).toBe(`${APP_REPO_URL}/releases/tag/v0.9.9`)
    expect(releaseUrlFor('0.9.9-nightly.459')).toBe(
      `${APP_REPO_URL}/releases/tag/v0.9.9-nightly.459`
    )
  })

  it('survives a missing version rather than building "undefined"', () => {
    expect(releaseUrlFor(undefined)).toBe(`${APP_REPO_URL}/releases/tag/v`)
  })

  // The derived base must not be the bare fallback. If appRepo could not
  // resolve a publish config it falls back to https://github.com, and every
  // assertion above would still pass while producing URLs that 404 -- a test
  // suite agreeing with itself about nothing.
  it('builds on a real repository URL, not the fallback', () => {
    expect(APP_REPO_URL).not.toBe('https://github.com')
    expect(releaseUrlFor('1.0.0')).toMatch(
      /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/tag\/v1\.0\.0$/
    )
  })
})
