"use strict";

// The GitHub repository Atlas checks for its own updates, derived from ONE
// place.
//
// Two independent copies of owner/repo used to exist: `build.publish` in
// package.json, which electron-builder reads when it PUBLISHES a release, and
// a literal object passed to autoUpdater.setFeedURL() in main.js, which the
// app reads when it LOOKS FOR one. Nothing kept the two in step, and the
// failure mode is silent in the worst way: the app polls a repository nobody
// publishes to, finds no newer release, and reports "up to date" forever. No
// test catches it, because each half is individually valid -- they are only
// wrong relative to each other.
//
// `build.publish` is the canonical half because electron-builder cannot
// operate without it being correct. A wrong value there fails the release run
// loudly, at build time, in CI. Deriving the update feed from it means the app
// can only ever check the repository the running build was actually published
// to.
//
// Consequence worth knowing before the next handoff: transferring the project
// to a different owner is a one-line edit to package.json's `build.publish`.
// Do not reintroduce an owner/repo literal anywhere else in the tree. The
// renderer has its own small mirror of this module (src/utils/appRepo.js)
// because it cannot require() CommonJS out of electron/; both read the same
// canonical field.

const pkg = require("../../package.json");

// electron-builder accepts `publish` as an object OR an array of providers
// (one build can publish to several). Resolve the github entry out of either
// shape rather than assuming the object form -- an array would otherwise read
// as a provider-less object and silently disable updates.
function resolveGithubPublishConfig(publish) {
  if (!publish) return null;
  const entries = Array.isArray(publish) ? publish : [publish];
  for (const entry of entries) {
    if (entry && entry.provider === "github" && entry.owner && entry.repo) {
      return entry;
    }
  }
  return null;
}

const publishConfig = resolveGithubPublishConfig(pkg?.build?.publish);

// Deliberately null rather than a hardcoded fallback when the config is
// missing or malformed. A fallback would be a second literal -- the exact
// thing this module exists to eliminate -- and would hide a broken
// package.json behind updates that quietly point at the wrong place. Callers
// check for null and log; see configureAppUpdateBranch in main.js.
const owner = publishConfig ? String(publishConfig.owner) : null;
const repo = publishConfig ? String(publishConfig.repo) : null;

// True only when a feed can actually be built. main.js uses this to decide
// whether to call setFeedURL at all, so a misconfigured package.json produces
// one clear log line instead of an exception during app startup.
const isConfigured = Boolean(owner && repo);

const repoUrl = isConfigured ? `https://github.com/${owner}/${repo}` : null;

// The release page for a tag. The `v` prefix matches what the release
// workflows create: main.yml tags v$(package.json version) and nightly.yml
// tags v${base}-nightly.${run_number}.
function releaseTagUrl(version) {
  if (!isConfigured) return null;
  const tag = String(version ?? "").trim().replace(/^v+/i, "");
  return `${repoUrl}/releases/tag/v${tag}`;
}

// The User-Agent Atlas sends on outbound scraping/API requests. It carries the
// project URL so a site operator who sees the traffic can find out what it is
// and who to contact -- which is the whole point of putting a URL in a UA, and
// is why it has to move with the repo rather than stay pinned to whoever
// happened to write the code.
const userAgent = `Atlas/1.0 (+${repoUrl || "https://github.com"})`;

module.exports = {
  resolveGithubPublishConfig,
  owner,
  repo,
  isConfigured,
  repoUrl,
  releaseTagUrl,
  userAgent,
};
