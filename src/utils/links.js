// The project's outbound URLs, in one place.
//
// These live in utils rather than beside the About modal that renders them.
// The modal is one consumer; releaseUrl.js is another, and a util importing a
// React component to reach a string would drag the component and its whole
// import tree into everything downstream. Components depend on utils, not the
// other way round.
//
// The GitHub URLs are DERIVED from APP_REPO_URL, not written out. They used to
// be three separate literals naming the owner and repo, which meant handing the
// project to a new owner required finding every one of them -- and a missed one
// points users at a stranger's repository to file bugs. See src/utils/appRepo.js
// for where the owner/repo actually comes from (package.json `build.publish`,
// the same field electron-builder publishes releases with).
import { APP_REPO_URL } from './appRepo.js'

export const LINKS = {
  steamCurator:
    'https://store.steampowered.com/curator/44473903-Atlas-Game-Manager/',
  github: APP_REPO_URL,
  discord: 'https://discord.gg/3rQhnq65U',
  // Stub: the GitHub wiki hasn't been created yet. Kept here as the single
  // place to update once the real help/docs destination exists.
  helpWiki: `${APP_REPO_URL}/wiki`,
  issues: `${APP_REPO_URL}/issues`,
}

export default LINKS
