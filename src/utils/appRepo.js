// Renderer-side mirror of electron/config/appRepo.js.
//
// Why a mirror rather than a shared module: electron/ is CommonJS and src/ is
// ESM bundled by Vite. Importing the main-process copy would drag CommonJS
// interop and the electron/ import tree into the renderer bundle to reach two
// strings. Both files instead derive from the SAME canonical field --
// package.json's `build.publish` -- so there is still exactly one place to
// edit when the project changes hands. See that file's header for why
// `build.publish` is canonical.
//
// Named import, not a default import of the whole file: Vite's JSON plugin
// emits named exports, so only the `build` field is pulled into the bundle
// rather than all of package.json (dependency list, third-party notices, and
// the rest).
import { build } from '../../package.json'

// Mirrors resolveGithubPublishConfig in the main-process copy: electron-builder
// accepts `publish` as an object or an array of providers, and an array read as
// an object yields no provider at all.
function resolveGithubPublishConfig(publish) {
  if (!publish) return null
  const entries = Array.isArray(publish) ? publish : [publish]
  for (const entry of entries) {
    if (entry && entry.provider === 'github' && entry.owner && entry.repo) {
      return entry
    }
  }
  return null
}

const publishConfig = resolveGithubPublishConfig(build?.publish)

export const APP_REPO_OWNER = publishConfig ? String(publishConfig.owner) : null
export const APP_REPO_NAME = publishConfig ? String(publishConfig.repo) : null
export const IS_APP_REPO_CONFIGURED = Boolean(APP_REPO_OWNER && APP_REPO_NAME)

// Falls back to github.com rather than null so the About modal renders a dead
// but harmless link instead of throwing on a malformed package.json. The main
// process is the half that must fail loudly here (it is the one that would
// otherwise poll the wrong feed); the renderer only shows links.
export const APP_REPO_URL = IS_APP_REPO_CONFIGURED
  ? `https://github.com/${APP_REPO_OWNER}/${APP_REPO_NAME}`
  : 'https://github.com'

export default APP_REPO_URL
