import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkVersion,
  inApp,
  lockBlocks,
  lockfileSparesApp,
  newer,
  newestTag,
  parse,
} from "./check-version.mjs";

test("a version is three plain numbers", () => {
  assert.deepEqual(parse("0.2.1\n"), [0, 2, 1]);
  assert.deepEqual(parse("12.0.65535"), [12, 0, 65535]);
  for (const bad of ["0.2", "0.2.1.4", "v0.2.1", "0.02.1", "0.2.1-beta", "0.2.65536", ""])
    assert.equal(parse(bad), null, bad);
  assert.match(checkVersion("0.2", "0.2.0", []).join(), /three plain numbers/);
});

test("newer compares number by number", () => {
  assert.equal(newer([0, 2, 0], [0, 1, 1787]), true, "0.2.0 is newer than the last 0.1 build");
  assert.equal(newer([0, 2, 10], [0, 2, 9]), true);
  assert.equal(newer([0, 3, 0], [0, 2, 9]), true);
  assert.equal(newer([0, 2, 1], [0, 2, 1]), false);
  assert.equal(newer([0, 2, 0], [0, 10, 0]), false);
});

test("a branch that changes the app raises the version", () => {
  assert.equal(inApp("apps/desktop/src/App.tsx"), true);
  assert.equal(inApp("Cargo.lock"), true);
  assert.equal(inApp("apps/web/app/root.tsx"), false);
  assert.equal(inApp("docs/releases.md"), false);
  assert.equal(inApp("Cargo.toml.bak"), false);
  // Tests and the browser checks never ship, so they alone need no new version; what the build
  // runs (the What's new data, the bundling) does ship.
  assert.equal(inApp("apps/desktop/scripts/check-game.mjs"), false);
  assert.equal(inApp("apps/desktop/src/lib/whatsNew.test.ts"), false);
  assert.equal(inApp("apps/desktop/src/components/chat/cards.test.tsx"), false);
  assert.equal(inApp("crates/ghost-drivers/tests/fixtures/acp/hermes/probe.jsonl"), false);
  assert.equal(inApp("apps/desktop/scripts/whats-new.mjs"), true);
  assert.equal(inApp("apps/desktop/scripts/bundle.mjs"), true);
  assert.equal(inApp("apps/desktop/src/lib/whatsNew.ts"), true);
  assert.equal(inApp("crates/ghost-core/src/lib.rs"), true);
  assert.deepEqual(checkVersion("0.17.0", "0.17.0", ["apps/desktop/scripts/check-game.mjs"]), []);

  const unraised = checkVersion("0.2.4", "0.2.4", ["crates/ghost-core/src/lib.rs"]);
  assert.equal(unraised.length, 1);
  assert.match(unraised[0], /0\.2\.5 for a small change or a fix, 0\.3\.0 for a big feature/);
  assert.equal(checkVersion("0.2.3", "0.2.4", ["crates/a.rs"]).length, 1, "lower is refused too");
  assert.deepEqual(checkVersion("0.2.5", "0.2.4", ["crates/a.rs"]), []);
  assert.deepEqual(checkVersion("0.3.0", "0.2.4", ["crates/a.rs"]), []);
  // The website, the docs or the tests alone are not published.
  assert.deepEqual(checkVersion("0.2.4", "0.2.4", ["apps/web/app/x.tsx", "docs/a.md"]), []);
  // Main unreadable (a shallow checkout): the shape only.
  assert.deepEqual(checkVersion("0.2.4", null, null), []);
});

test("pull requests gather into one release until a build is made", () => {
  assert.equal(newestTag(["v0.1.1793", "v0.2.0", "v0.1.9", "nightly"]), "0.2.0");
  assert.equal(newestTag([]), null);
  // main is already above what was published: a pull request may leave VERSION as it is...
  assert.deepEqual(checkVersion("0.3.0", "0.3.0", ["crates/a.rs"], "0.2.0"), []);
  // ...or raise it further, but never lower it.
  assert.deepEqual(checkVersion("0.4.0", "0.3.0", ["crates/a.rs"], "0.2.0"), []);
  assert.equal(checkVersion("0.2.9", "0.3.0", ["crates/a.rs"], "0.2.0").length, 1);
  // main is what was published: the first pull request after it raises VERSION.
  assert.equal(checkVersion("0.3.0", "0.3.0", ["crates/a.rs"], "0.3.0").length, 1);
  assert.equal(checkVersion("0.3.0", "0.3.0", ["crates/a.rs"], null).length, 1);
});

/** A small lockfile in pnpm's shape: the package manager's document, then the project's. */
const lockfile = ({ web = "", desktop = "", packages = "", snapshots = "", overrides = "" } = {}) =>
  `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.15.0
        version: 12.15.0

packages:

  'pnpm@12.15.0':
    resolution: {integrity: sha512-pnpm}

snapshots:

  'pnpm@12.15.0': {}

---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

overrides:
  ws: 8.23.0
${overrides}
importers:

  .:
    devDependencies:
      vitest:
        specifier: 5.0.5
        version: 5.0.5

  apps/desktop:
    dependencies:
      react:
        specifier: 19.3.1
        version: 19.3.1
${desktop}
  apps/web:
    dependencies:
      react:
        specifier: 19.3.1
        version: 19.3.1
${web}
packages:

  react@19.3.1:
    resolution: {integrity: sha512-react}

  vitest@5.0.5:
    resolution: {integrity: sha512-vitest}
${packages}
snapshots:

  react@19.3.1: {}

  vitest@5.0.5:
    dependencies:
      tinyexec: 1.3.1
${snapshots}`;

const FONT = {
  importer: `      '@fontsource-variable/source-serif-4':
        specifier: 5.3.2
        version: 5.3.2
`,
  package: `
  '@fontsource-variable/source-serif-4@5.3.2':
    resolution: {integrity: sha512-font}
`,
  snapshot: `
  '@fontsource-variable/source-serif-4@5.3.2': {}
`,
};

test("a lockfile that moved only for the website does not change the app", () => {
  const blocks = lockBlocks(lockfile());
  assert.ok(blocks.has("2\nimporters\napps/web"), "a workspace is a block of its own");
  assert.ok(blocks.has("2\nsnapshots\nvitest@5.0.5"), "and so is a package entry");
  assert.ok(blocks.has("1\nsnapshots\n'pnpm@12.15.0'"), "in either document");
  assert.match(blocks.get("2\noverrides"), /ws: 8\.23\.0/, "the rest is kept whole");

  assert.equal(lockfileSparesApp(lockfile(), lockfile()), true);
  // The website gains a font: its workspace changes, and a package entry comes.
  const font = lockfile({ web: FONT.importer, packages: FONT.package, snapshots: FONT.snapshot });
  assert.equal(lockfileSparesApp(lockfile(), font), true);
  assert.equal(lockfileSparesApp(font, lockfile()), true, "and goes again");
  // The same dependency in the app's workspace is the app's.
  const mine = lockfile({
    desktop: FONT.importer,
    packages: FONT.package,
    snapshots: FONT.snapshot,
  });
  assert.equal(lockfileSparesApp(lockfile(), mine), false);
  // A package the app may resolve to reads differently: the app's.
  const moved = lockfile().replace("tinyexec: 1.3.1", "tinyexec: 1.3.2");
  assert.equal(lockfileSparesApp(lockfile(), moved), false);
  const rebuilt = lockfile().replace("sha512-react", "sha512-other");
  assert.equal(lockfileSparesApp(lockfile(), rebuilt), false);
  // So is what holds for every workspace, and the tooling's own versions.
  assert.equal(lockfileSparesApp(lockfile(), lockfile({ overrides: "  undici: 7.30.1\n" })), false);
  const tooling = lockfile().replace("version: 5.0.5", "version: 5.0.6");
  assert.equal(lockfileSparesApp(lockfile(), tooling), false);
  const manager = lockfile().replaceAll("12.15.0", "12.16.0");
  assert.equal(lockfileSparesApp(lockfile(), manager), false);
  // Windows line endings are the same file.
  assert.equal(lockfileSparesApp(lockfile(), font.replaceAll("\n", "\r\n")), true);
});
