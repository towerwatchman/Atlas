import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import {
  APP_REPO_OWNER,
  APP_REPO_NAME,
  APP_REPO_URL,
  IS_APP_REPO_CONFIGURED,
} from '../src/utils/appRepo.js'

const require = createRequire(import.meta.url)
const mainAppRepo = require('../electron/config/appRepo.js')
const pkg = require('../package.json')

// Regression suite for the update-feed coupling.
//
// The bug this pins: package.json's `build.publish` (what electron-builder
// publishes TO) and the literal owner/repo passed to autoUpdater.setFeedURL in
// main.js (what the app checks FROM) were independent copies. When they
// disagree the app polls a repository nobody publishes to, finds nothing newer,
// and reports "up to date" indefinitely. Both halves are individually valid, so
// nothing failed -- which is why this file asserts they agree rather than
// asserting either one in isolation.
describe('app update repository', () => {
  it('resolves an owner and repo from package.json', () => {
    expect(IS_APP_REPO_CONFIGURED).toBe(true)
    expect(APP_REPO_OWNER).toBeTruthy()
    expect(APP_REPO_NAME).toBeTruthy()
  })

  // The core contract. If this fails, the app is checking a different
  // repository than the one the release was uploaded to.
  it('derives the same owner/repo in the main process and the renderer', () => {
    expect(mainAppRepo.owner).toBe(APP_REPO_OWNER)
    expect(mainAppRepo.repo).toBe(APP_REPO_NAME)
    expect(mainAppRepo.repoUrl).toBe(APP_REPO_URL)
  })

  it('matches the publish config electron-builder actually uses', () => {
    expect(pkg.build.publish.provider).toBe('github')
    expect(pkg.build.publish.owner).toBe(APP_REPO_OWNER)
    expect(pkg.build.publish.repo).toBe(APP_REPO_NAME)
  })

  // The bug this pins, which `build.publish` alone could not catch:
  // electron-builder DELETES the `build` field from the package.json it writes
  // into app.asar (ignoredPackageMetadataProperties in
  // app-builder-lib/out/fileTransformer.js lists "build"). So a module reading
  // build.publish at runtime resolves to null in every packaged build while
  // passing every test in dev, because dev reads the real file off disk.
  //
  // extraMetadata is deep-assigned into the packaged package.json before that
  // cleanup pass and is not in the ignore set, so it survives. These two tests
  // are the ones that would have failed on the broken version.
  it('carries the runtime copy that survives packaging', () => {
    expect(pkg.build.extraMetadata?.atlasRepo).toMatchObject({
      owner: APP_REPO_OWNER,
      repo: APP_REPO_NAME,
    })
  })

  // Simulates the packaged package.json: `build` gone, `atlasRepo` present.
  // resolvePackagedRepo is the branch that has to carry it on its own.
  it('resolves from extraMetadata alone, as a packaged build must', () => {
    expect(mainAppRepo.resolvePackagedRepo({ owner: 'someone', repo: 'Thing' }))
      .toMatchObject({ owner: 'someone', repo: 'Thing' })
    expect(mainAppRepo.resolvePackagedRepo(undefined)).toBeNull()
    expect(mainAppRepo.resolvePackagedRepo({ owner: 'someone' })).toBeNull()
  })

  // Guards against the whole tree being re-pinned to a previous owner by a
  // stray find/replace or a merge that resurrects an old literal.
  it('carries no owner/repo literal left over from a previous owner', () => {
    expect(APP_REPO_URL).toBe(`https://github.com/${APP_REPO_OWNER}/${APP_REPO_NAME}`)
    expect(JSON.stringify(pkg.build.publish)).not.toMatch(/towerwatchman/i)
  })

  // electron-builder accepts `publish` as an array of providers. An array read
  // as a plain object has no `.provider`, so the resolver would return null and
  // updates would silently disable -- the same class of silent failure, from a
  // config shape that is perfectly legal.
  it('resolves a github provider out of an array publish config', () => {
    const resolved = mainAppRepo.resolveGithubPublishConfig([
      { provider: 's3', bucket: 'nope' },
      { provider: 'github', owner: 'someone', repo: 'Thing' },
    ])
    expect(resolved).toMatchObject({ owner: 'someone', repo: 'Thing' })
  })

  it('returns null rather than a half-built config when nothing is usable', () => {
    expect(mainAppRepo.resolveGithubPublishConfig(null)).toBeNull()
    expect(mainAppRepo.resolveGithubPublishConfig({ provider: 'github' })).toBeNull()
    expect(mainAppRepo.resolveGithubPublishConfig([{ provider: 's3' }])).toBeNull()
  })

  // The User-Agent exists to tell a site operator who is scraping them. A stale
  // URL there points them at someone no longer running the project.
  it('builds the outbound User-Agent from the same repo URL', () => {
    expect(mainAppRepo.userAgent).toBe(`Atlas/1.0 (+${APP_REPO_URL})`)
  })

  it('builds release tag URLs with the v prefix the workflows publish', () => {
    expect(mainAppRepo.releaseTagUrl('0.9.16')).toBe(`${APP_REPO_URL}/releases/tag/v0.9.16`)
    expect(mainAppRepo.releaseTagUrl('v0.9.16')).toBe(`${APP_REPO_URL}/releases/tag/v0.9.16`)
  })
})
