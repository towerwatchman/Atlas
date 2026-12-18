"use strict";

// Keeps the two copies of owner/repo in package.json in step.
//
// There have to be two. `build.publish` is what electron-builder publishes a
// release to, and it is canonical. `build.extraMetadata.atlasRepo` is what the
// packaged app reads at runtime to decide where to CHECK for updates -- it has
// to exist separately because electron-builder deletes the entire `build` field
// from the package.json it writes into app.asar (see
// `ignoredPackageMetadataProperties` in app-builder-lib/out/fileTransformer.js,
// a hardcoded set that includes "build"). Reading `build.publish` at runtime
// resolves to undefined in every packaged build.
//
// So this script exists because the duplication cannot be removed, only
// policed. Drift between the two is silent in the worst way: the app checks a
// repository nothing is published to, finds no newer release, and reports "up
// to date" forever. Both halves are individually valid; only their
// relationship is wrong, which is exactly what no other check in the tree looks
// at.
//
// THE ONE TIME THEY MAY DIFFER is a handover bridge build, and even then not
// here: that build keeps `extraMetadata` pointing at the NEW repository and
// overrides the publish target on the command line
// (`--config.publish.owner=<old>`), so package.json itself stays consistent and
// this check still passes. If you are about to edit this file to allow a
// mismatch, override the publish target at the call site instead.

const assert = require("assert");
const pkg = require("../package.json");

let checks = 0;
const eq = (actual, expected, message) => {
  assert.strictEqual(actual, expected, message);
  checks += 1;
};
const ok = (condition, message) => {
  assert.ok(condition, message);
  checks += 1;
};

const publish = pkg.build && pkg.build.publish;
const extra = pkg.build && pkg.build.extraMetadata && pkg.build.extraMetadata.atlasRepo;

ok(publish, "package.json build.publish is present");
eq(publish.provider, "github", "build.publish.provider is github");
ok(publish.owner, "build.publish.owner is set");
ok(publish.repo, "build.publish.repo is set");

// The runtime half. Without it a packaged build has no idea where to look and
// falls back to app-update.yml, which is generated from the publish target --
// so a bridge build would check the repo it was uploaded to rather than the one
// it is meant to move users towards.
ok(extra, "package.json build.extraMetadata.atlasRepo is present (the packaged app reads this, not build.publish)");
ok(extra.owner, "extraMetadata.atlasRepo.owner is set");
ok(extra.repo, "extraMetadata.atlasRepo.repo is set");

eq(
  extra.owner,
  publish.owner,
  "extraMetadata.atlasRepo.owner must match build.publish.owner -- the app would otherwise check a different repo than releases are published to",
);
eq(
  extra.repo,
  publish.repo,
  "extraMetadata.atlasRepo.repo must match build.publish.repo -- the app would otherwise check a different repo than releases are published to",
);

// No owner/repo literal may exist anywhere else. This catches a merge or a
// find/replace that resurrects a previous owner in one place but not the
// others; everything downstream (feed URL, About links, release URLs, outbound
// User-Agent) derives from electron/config/appRepo.js and src/utils/appRepo.js.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const FILES_THAT_MUST_NOT_NAME_A_REPO = [
  "electron/main.js",
  "src/utils/links.js",
  "src/utils/releaseUrl.js",
];
for (const relative of FILES_THAT_MUST_NOT_NAME_A_REPO) {
  const source = fs.readFileSync(path.join(root, relative), "utf-8");
  ok(
    !/github\.com\/[A-Za-z0-9-]+\/Atlas/.test(source),
    `${relative} must not hardcode a github.com/<owner>/Atlas URL -- derive it from appRepo`,
  );
  ok(
    !new RegExp(`owner:\\s*['"]${publish.owner}['"]`).test(source),
    `${relative} must not hardcode the repo owner -- derive it from appRepo`,
  );
}

console.log(`check-app-repo: OK (${checks} assertions, ${publish.owner}/${publish.repo})`);
