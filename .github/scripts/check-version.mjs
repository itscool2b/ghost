// `VERSION` is the version Ghost is published as: three numbers, `major.minor.patch`, chosen by the
// pull request that changes the app (owner, 23 November 2026). A big feature raises the minor
// number and sets the patch to 0 (0.2.4 to 0.3.0); a small change or a fix raises the patch
// (0.2.4 to 0.2.5). Every published version must be newer than the last, or installed copies
// would never be offered it (docs/developing-in-ghost.md, "Version").
//
//   node .github/scripts/check-version.mjs [folder]   the format, and against main when the
//                                                      branch changes the app (pnpm lint)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** What ends up in the app: a change to any of these is published, so it needs a new version. */
export const APP_PATHS = [
  "apps/desktop/",
  "crates/",
  "packages/ui/",
  "Cargo.toml",
  "Cargo.lock",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "rust-toolchain.toml",
  ".cargo/",
];

const SHAPE = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/u;

/** The three numbers of a version, or null when it is not three plain numbers. */
export function parse(version) {
  const parts = SHAPE.exec(version.trim());
  if (!parts || parts.slice(1).some((part) => Number(part) > 65535)) return null;
  return parts.slice(1).map(Number);
}

/** Whether `a` is a newer version than `b`. */
export function newer(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** Whether a changed path is part of the app. */
export function inApp(path) {
  if (NOT_SHIPPED.some((pattern) => pattern.test(path))) return false;
  return APP_PATHS.some((app) => (app.endsWith("/") ? path.startsWith(app) : path === app));
}

/**
 * Inside the app's folders but never shipped: its tests, and the browser checks CI runs against it.
 * A change to these alone needs no new version, as docs/developing-in-ghost.md ("Version") says of
 * the tests. Scripts the build runs (the What's new data, the bundling) are the app's.
 */
export const NOT_SHIPPED = [
  /^apps\/desktop\/scripts\/check-[^/]+\.mjs$/u,
  /^(?:apps\/desktop|packages\/ui)\/.+\.test\.(?:ts|tsx|mts|mjs|js)$/u,
  /^crates\/[^/]+\/tests\//u,
];

/**
 * Workspaces that are no part of the app: the website, its Worker, the relay and the design lab.
 * What they depend on is in the one lockfile, but is never published with the app.
 */
export const NOT_APP_WORKSPACES = ["apps/web", "apps/web-worker", "apps/relay", "apps/design-lab"];

/**
 * A pnpm lockfile as its blocks: each workspace under `importers` and each entry under `packages`
 * and `snapshots` by its name, and every other part (the settings, the overrides) whole. The file
 * holds two documents, the package manager's own and the project's; a block's key says which.
 */
export function lockBlocks(text) {
  const blocks = new Map();
  let document = 0;
  let section = "";
  let key = "0";
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    if (line === "---") {
      document += 1;
      section = "";
      key = `${document}`;
    } else if (/^\S/u.test(line)) {
      section = line.replace(/:.*$/u, "");
      key = `${document}\n${section}`;
    } else if (
      (section === "importers" || section === "packages" || section === "snapshots") &&
      /^ {2}\S/u.test(line)
    ) {
      key = `${document}\n${section}\n${line.slice(2).replace(/:(?: .*)?$/u, "")}`;
    }
    blocks.set(key, `${blocks.get(key) ?? ""}${line}\n`);
  }
  return blocks;
}

/**
 * Whether a change to the lockfile leaves the app's own dependencies as they were: every workspace
 * but those that are no part of the app reads the same, and so does every package entry that is
 * still there. Entries may only come or go, which is what a dependency of the website alone does:
 * whatever the app resolves to is reached from blocks that did not change.
 */
export function lockfileSparesApp(before, after) {
  const was = lockBlocks(before);
  const is = lockBlocks(after);
  for (const key of new Set([...was.keys(), ...is.keys()])) {
    const [, section, name] = key.split("\n");
    if (section === "importers" && NOT_APP_WORKSPACES.includes(name)) continue;
    const entry = section === "packages" || section === "snapshots";
    if (entry && name !== undefined && !(was.has(key) && is.has(key))) continue;
    if (was.get(key) !== is.get(key)) return false;
  }
  return true;
}

/**
 * What is wrong with `version`, given main's version, the paths this branch changed (null when
 * main could not be read: only the shape is checked then), and the newest published version
 * (null when none is known). A build is made when a piece of work is finished, not on every
 * merge, so several pull requests gather into one release: once main's VERSION is above the last
 * published one, a pull request may leave it, or raise it further when it is a bigger change than
 * what was raised.
 */
export function checkVersion(version, mainVersion, changed, published = null) {
  const mine = parse(version);
  if (!mine)
    return [
      `VERSION is ${JSON.stringify(version.trim())}: it must be three plain numbers, like 0.2.1`,
    ];
  if (mainVersion === null || changed === null) return [];
  const main = parse(mainVersion);
  if (!main) return [];
  const app = changed.filter(inApp);
  if (app.length === 0 || newer(mine, main)) return [];
  const gathering =
    published !== null && parse(published) !== null && newer(main, parse(published));
  if (gathering && !newer(main, mine)) return [];
  const [major, minor, patch] = main;
  return [
    `This branch changes the app (${app.slice(0, 3).join(", ")}${app.length > 3 ? ", ..." : ""}) but VERSION is not newer than main's ${main.join(".")}. ` +
      `Raise it: ${major}.${minor}.${patch + 1} for a small change or a fix, ${major}.${minor + 1}.0 for a big feature.`,
  ];
}

function git(folder, ...args) {
  const run = spawnSync("git", args, { cwd: folder, encoding: "utf8" });
  return run.status === 0 ? run.stdout : null;
}

/** The newest of `tags` (`v0.2.0` and so on), as a version, or null. */
export function newestTag(tags) {
  let best = null;
  for (const tag of tags) {
    const version = parse(tag.replace(/^v/u, ""));
    if (version && (best === null || newer(version, best))) best = version;
  }
  return best === null ? null : best.join(".");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const folder = resolve(process.argv[2] ?? ".");
  const version = readFileSync(resolve(folder, "VERSION"), "utf8");
  // Against main where it can be read: a shallow checkout (CI) checks the shape only, and the
  // Publish workflow refuses an unraised version when it is merged.
  const base = git(folder, "merge-base", "origin/main", "HEAD")?.trim() || null;
  const onMain = base !== null && git(folder, "rev-parse", "HEAD")?.trim() === base;
  const mainVersion = base && !onMain ? git(folder, "show", "origin/main:VERSION") : null;
  let changed =
    base && !onMain
      ? (git(folder, "diff", "--name-only", base, "HEAD") ?? "").split("\n").filter(Boolean)
      : null;
  // One lockfile serves every workspace: a change to it that only moves what the website (or
  // another workspace that is no part of the app) depends on is not a change to the app.
  if (changed?.includes("pnpm-lock.yaml")) {
    const before = git(folder, "show", `${base}:pnpm-lock.yaml`);
    const after = git(folder, "show", "HEAD:pnpm-lock.yaml");
    if (before !== null && after !== null && lockfileSparesApp(before, after))
      changed = changed.filter((path) => path !== "pnpm-lock.yaml");
  }
  const published = newestTag(
    (git(folder, "tag", "--list", "v*") ?? "").split("\n").filter(Boolean),
  );
  const problems = checkVersion(version, mainVersion, changed, published);
  if (problems.length > 0) {
    console.error(`VERSION needs fixing:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`VERSION is ${version.trim()}.`);
}
