import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** A download button goes through the site's counter (app/counted.ts). */
const counted = (url) =>
  url.replace(
    /^https:\/\/github\.com\/itscool2b\/(?:ghost|o7|auracode)\/releases\/download\//,
    "/get/",
  );

const root = new URL("../build/client/", import.meta.url);
/** The committed catalog: `{ release: null }` until installers are published, then one release. */
const { release } = JSON.parse(
  await readFile(new URL("../app/release-catalog.json", import.meta.url), "utf8"),
);

/**
 * The Worker that serves the site embeds this folder and refuses a build it cannot plan
 * (apps/web-worker/src/manifest.rs, `walk` and `mime`). That check runs only in the deploy's Wasm
 * build, so its rules are mirrored here: #126's first build failed there on a chunk Vite had named
 * `__changelog-….js`.
 */
test("every built file is one the website Worker accepts", async () => {
  const served = /\.(?:js|css|json|txt|md|xml|svg|png|jpe?g|webp|ico|woff2?)$|(?:^|\/)index\.html$/;
  const folder = fileURLToPath(root);
  const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .filter((path) => path !== "_headers" && path !== "__spa-fallback.html");
  assert.ok(files.length > 20 && files.length <= 1024, `${files.length} files`);
  for (const path of files) {
    assert.ok(
      path.split("/").every((part) => part !== "" && !/^[._]/.test(part)),
      `${path}: no part of a path may start with "." or "_"`,
    );
    assert.match(path, /^[A-Za-z0-9/_.-]+$/, `${path}: unsupported character`);
    assert.ok(path !== "api" && !path.startsWith("api/"), `${path}: reserved for the relay`);
    assert.match(path, served, `${path}: unsupported file type`);
  }
});
test("public pages are prerendered dark, whole without JavaScript", async () => {
  for (const path of [
    "",
    "download/",
    "privacy/",
    "terms/",
    "changelog/",
    "plus/",
    "plus/done/",
    "third-party-notices/",
    "404/",
  ]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    // The site is always dark: pinned on the root, so the shared tokens never turn light, and
    // the browser is told the page has one scheme.
    assert.match(html, /<html[^>]*data-theme="dark"/, path);
    assert.match(html, /<meta name="color-scheme" content="dark"/, path);
    assert.doesNotMatch(html, /prefers-color-scheme: light/, path);
    assert.match(html, /<main/);
    assert.match(html, /<h1/);
  }
  // The remote page wears the paired computer's own theme, so nothing is pinned there.
  const remote = await readFile(new URL("remote/index.html", root), "utf8");
  assert.doesNotMatch(remote, /<html[^>]*data-theme=/);
  assert.match(remote, /<meta name="color-scheme" content="dark light"/);
  const downloads = await readFile(new URL("download/index.html", root), "utf8");
  // Beside its title the page has a drawing made by hand, with the wing's symbol it flies.
  assert.match(
    downloads,
    /<div class="page-art" aria-hidden="true"><svg class="sprite"[^>]*><defs><symbol id="wing-line"/,
  );
  assert.match(downloads, /<span class="boil sketch download-sketch" data-boil="always"/);
  assert.match(downloads, /macOS/);
  assert.match(downloads, /Windows/);
  assert.match(downloads, /Linux/);
  if (release) {
    // Published: every installer is linked beside its checksum, and nothing says otherwise.
    assert.equal(release.downloads.length, 6);
    for (const download of release.downloads) {
      assert.ok(downloads.includes(`href="${counted(download.url)}"`), download.file);
      assert.ok(downloads.includes(download.sha256), download.file);
      assert.match(
        download.url,
        /^https:\/\/(github\.com\/itscool2b\/(?:ghost|o7|auracode)\/releases\/download|download\.onghost\.dev)\//,
      );
    }
    assert.ok(downloads.includes(`href="${release.checksums_url}"`));
    assert.doesNotMatch(downloads, /Not published|Installer coming soon/);
    // A build without an updater signature says it never updates itself; one with it says it
    // does. Either way, without a publisher's signature the page says how each system treats it.
    const never = /These installers are unsigned and do not update themselves/;
    const itself = /Once installed, Ghost updates itself/;
    if (release.signed) assert.doesNotMatch(downloads, never);
    else assert.match(downloads, never);
    if (release.publisher_signed === true) {
      assert.doesNotMatch(downloads, /Run anyway/);
      assert.doesNotMatch(downloads, itself);
    } else {
      if (release.signed) assert.match(downloads, itself);
      assert.match(downloads, /Run anyway/);
      assert.match(downloads, /Open Anyway/);
      assert.match(downloads, /sudo apt install/);
    }
  } else {
    assert.match(downloads, /Not published/);
    assert.doesNotMatch(downloads, /href="[^"]+\.(exe|dmg)"/);
    assert.doesNotMatch(downloads, /These installers are unsigned/);
    assert.doesNotMatch(downloads, /Ghost updates itself/);
  }
  const home = await readFile(new URL("index.html", root), "utf8");
  // The app is shown as itself: real pictures (Features.tsx), each with its size and words,
  // loading as they near the window. The opening's window and every drawing are HTML,
  // hidden from assistive technology. No canvas, and nothing waits on a script.
  assert.doesNotMatch(home, /<canvas|<picture/);
  const pictures = [...home.matchAll(/<img ([^>]*)>/g)].map((match) => match[1]);
  assert.equal(pictures.length, 6, "six parts of the app, each a real picture of it");
  for (const picture of pictures) {
    assert.match(
      picture,
      /^(?:class="[a-z-]+" )?src="\/product\/[a-z]+\.webp" width="\d+" height="\d+" alt="[^"]{40,}"/,
    );
    assert.match(picture, /loading="lazy"/);
  }
  assert.match(home, /<div class="handoff-window" aria-hidden="true">/);
  // The opening is one statement whose words flip in, each in the markup.
  const statement = home.match(/<h1 id="hero-title" class="hero-title serif">([\s\S]*?)<\/h1>/);
  assert.ok(statement, "the opening's statement");
  assert.equal(
    (statement[1].match(/<span class="word-in"[^>]*>([^<]+)<\/span>/g) ?? []).length,
    "Every coding agent, one ecosystem.".split(" ").length,
  );
  // Nothing on the page stands on a field of colour (owner, 8 December 2026: "too corny"): no
  // plate, and nothing that floods or blends one.
  assert.doesNotMatch(home, /class="[^"]*\bplate\b/);
  assert.doesNotMatch(home, /plate-flood|data-flood|data-blend/);
  // The opening's window stands on the page itself, and the wing drawn by hand rests on its top
  // edge, still until the chat changes hands.
  assert.match(
    home,
    /<div class="hero-tilt"><div class="hero-perch"><span class="boil boil-wing" data-boil="always"/,
  );
  // The agents are a list of ten bands, the nine and any ACP agent, each a card in its agent's own
  // theme and a disclosure in one group, the first open: the strip works without scripts. Each
  // has a spot of its agent's colour at its foot and another beside the words for its colours.
  assert.match(home, /<ul class="spectrum" aria-label="Agents Ghost runs">/);
  const bands = [...home.matchAll(/<li class="hue themed" data-stage="([a-z-]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(bands, [
    "claude-code",
    "codex",
    "pi",
    "antigravity",
    "cursor",
    "grok",
    "opencode",
    "oh-my-pi",
    "hermes",
    "generic",
  ]);
  assert.equal(
    (
      home.match(/<span class="hue-name">[^<]+<\/span><i class="spot" aria-hidden="true"><\/i>/g) ??
      []
    ).length,
    10,
  );
  assert.equal(
    (home.match(/<p class="hue-colours"><i class="spot" aria-hidden="true"><\/i>/g) ?? []).length,
    10,
  );
  assert.equal((home.match(/<details name="agent"/g) ?? []).length, 10);
  assert.equal((home.match(/<details name="agent" open="">/g) ?? []).length, 1);
  assert.match(home, /<span class="hue-name">Any agent that speaks ACP<\/span>/);
  assert.doesNotMatch(home, /role="tab"/);
  // Every part of the page is in the markup: eight parts of the app in the viewer, each a
  // disclosure with its words and a picture or a drawing, the first open; the eight entries of the
  // rest, each with a glyph drawn by hand; the handoff as a thread in two parts, its chat drawn and
  // hidden from assistive technology, with a drawing made by hand under each part's words; three
  // things that stay yours with their drawings; the band of facts (said elsewhere, so hidden from
  // assistive technology) and nine questions under a drawing of their own.
  const parts = [...home.matchAll(/<details class="feat" data-id="([a-z]+)" name="feature"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(parts, [
    "browser",
    "terminal",
    "changes",
    "worktrees",
    "project",
    "environment",
    "memory",
    "dashboard",
  ]);
  assert.equal((home.match(/<details class="feat"[^>]* open="">/g) ?? []).length, 1);
  assert.equal((home.match(/<li class="more-item"/g) ?? []).length, 8);
  assert.equal((home.match(/<span class="boil more-glyph" data-boil="hover"/g) ?? []).length, 8);
  assert.equal((home.match(/<article class="thread-part"/g) ?? []).length, 2);
  assert.equal((home.match(/<div class="thread-stage" data-reveal="card">/g) ?? []).length, 2);
  assert.equal(
    (home.match(/<span class="boil sketch thread-sketch" data-boil="always"/g) ?? []).length,
    2,
  );
  assert.equal((home.match(/<ol class="beats mini" aria-hidden="true">/g) ?? []).length, 2);
  assert.doesNotMatch(home, /cinematic/);
  assert.equal((home.match(/<article class="trust-card"/g) ?? []).length, 3);
  assert.equal(
    (home.match(/<div class="trust-art" data-zone="" aria-hidden="true">/g) ?? []).length,
    3,
  );
  // The close is a statement on the page, and beside it the wing drawn by hand with the nine
  // agents flying after it, each a spot of its own colour, in each of the drawing's three takes.
  assert.match(home, /<div class="close" data-scroll=""><div class="close-text">/);
  assert.match(home, /<div class="close-art"><span class="boil boil-wing" data-boil="always"/);
  const flight = /<div class="close-art">([\s\S]*?)<\/div>/.exec(home)?.[1] ?? "";
  const flock = [...flight.matchAll(/<path class="dot" data-stage="([a-z-]+)"/g)].map(
    (match) => match[1],
  );
  assert.equal(flock.length, 27);
  assert.deepEqual(
    [...new Set(flock)],
    bands.filter((agent) => agent !== "generic"),
  );
  // Each system's glyph is drawn by hand too.
  assert.equal((home.match(/<span class="boil get-glyph" data-boil="hover"/g) ?? []).length, 3);
  assert.match(
    home,
    /<div class="wrap center-head"><span class="boil sketch faq-sketch" data-boil="always"/,
  );
  assert.match(home, /<div class="band" data-scroll="" aria-hidden="true">/);
  assert.equal((home.match(/<details class="faq-item"/g) ?? []).length, 9);
  assert.equal(
    (home.match(/<details/g) ?? []).length,
    28,
    "the menu, ten agents, eight parts, nine questions",
  );
  // No label stands over a heading (no eyebrows): from the start of each part to its heading there
  // is only markup, the hairline that opens a section included.
  const headings = [...home.matchAll(/<h2 /g)].map((match) => match.index);
  assert.equal(
    headings.length,
    8,
    "agents, features, handoff, games, remote, trust, questions and the download",
  );
  for (const at of headings) {
    const start = Math.max(home.lastIndexOf("<section", at), home.lastIndexOf("<article", at));
    assert.equal(
      home
        .slice(start, at)
        .replace(/<[^>]*>/g, "")
        .trim(),
      "",
      home.slice(at, at + 60),
    );
  }
  // Headings are in one ink: a second sentence is a line of its own, never a second colour.
  assert.doesNotMatch(home, /class="[^"]*\btone\b/);
  assert.match(
    home,
    /<h2 id="games-title" class="title" data-reveal="words">.*?<span class="title-line">/,
  );
  // Games and remote access: a part each, its drawing made by hand standing on the page and hidden
  // from assistive technology.
  assert.equal(
    (home.match(/<div class="scene-art" data-reveal="card" data-scroll="">/g) ?? []).length,
    2,
  );
  assert.equal(
    (
      home.match(
        /<span class="boil scene-drawing" data-boil="always" data-reveal="" data-zone="" aria-hidden="true">/g,
      ) ?? []
    ).length,
    2,
  );
  assert.equal((home.match(/<ul class="spec">/g) ?? []).length, 2);
});
/**
 * The app drawn on the site wears the desktop's own palette, Ghost (base.css, --m-*): each value
 * is copied from packages/ui/src/graphite/tokens.css, so a default that changes there fails here
 * until the copy follows. The site stands on that palette's page colour too.
 */
test("the drawn app wears the desktop's Ghost palette", async () => {
  const site = await readFile(new URL("../app/styles/base.css", import.meta.url), "utf8");
  const tokens = await readFile(
    new URL("../../../packages/ui/src/graphite/tokens.css", import.meta.url),
    "utf8",
  );
  const first = (css, name) => new RegExp(`^\\s*${name}:\\s*([^;]+);`, "m").exec(css)?.[1];
  const same = {
    "--m-ink": "--g-fg-1",
    "--m-on-ink": "--g-on-light",
    "--m-window": "--g-window",
    "--m-surface": "--g-glass-layer",
    "--m-raised": "--g-glass-pop",
    "--m-code": "--g-code-bg",
    "--m-line": "--g-line",
    "--m-rim": "--g-glass-rim",
    "--m-rim-strong": "--g-glass-rim-strong",
    "--m-fg-3": "--g-fg-3",
    "--m-fill": "--g-glass-control",
    "--m-fill-hover": "--g-glass-control-hover",
    "--m-card": "--g-glass-card",
    "--m-selected": "--g-glass-selected",
    "--m-paper-ink": "--g-fg-1",
    "--m-green": "--g-green",
    "--m-red": "--g-red",
    "--m-add-bg": "--g-diff-add-line",
    "--m-del-bg": "--g-diff-del-line",
    "--m-amber": "--g-warning",
    "--m-amber-bg": "--g-warning-tint",
    "--s-green": "--g-green",
    "--s-red": "--g-red",
    "--s-bg": "--g-bg",
  };
  for (const [ours, theirs] of Object.entries(same)) {
    assert.ok(first(tokens, theirs), theirs);
    assert.equal(first(site, ours), first(tokens, theirs), `${ours} is the desktop's ${theirs}`);
  }
  // The ink as channels, for the site's own alphas.
  const channels = (hex) =>
    [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(" ");
  assert.equal(first(site, "--m-k"), channels(first(tokens, "--g-fg-1")));
});
/**
 * The agent stage wears each agent's own dark theme, and any ACP agent wears Ghost (base.css,
 * [data-stage]). The colours are copied from the desktop (packages/ui/src/graphite/themes.css and
 * tokens.css), so a theme that changes there fails here until the copy follows.
 */
test("the agent stage wears each agent's dark theme as the desktop does", async () => {
  const graphite = new URL("../../../packages/ui/src/graphite/", import.meta.url);
  const site = await readFile(new URL("../app/styles/base.css", import.meta.url), "utf8");
  const themes = await readFile(new URL("themes.css", graphite), "utf8");
  const tokens = await readFile(new URL("tokens.css", graphite), "utf8");
  /** The custom properties set in the first block whose selector is `selector`. */
  const block = (css, selector) => {
    const start = css.indexOf(`\n${selector} {`);
    assert.ok(start >= 0, selector);
    const body = css.slice(start, css.indexOf("\n}", start));
    return Object.fromEntries(
      [...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name, value]),
    );
  };
  const roles = {
    "--st-window": "--g-window",
    "--st-bg": "--g-bg",
    "--st-1": "--g-surface-1",
    "--st-2": "--g-surface-2",
    "--st-line": "--g-line",
    "--st-ink": "--g-fg-1",
    "--st-mid": "--g-fg-2",
    "--st-soft": "--g-fg-3",
    "--st-accent": "--g-primary",
    "--st-selected": "--g-selected",
  };
  const stages = {
    "claude-code": block(themes, ':root[data-palette="claude"][data-theme="dark"]'),
    codex: block(themes, ':root[data-palette="codex"][data-theme="dark"]'),
    pi: block(themes, ':root[data-palette="pi"][data-theme="dark"]'),
    antigravity: block(themes, ':root[data-palette="antigravity"][data-theme="dark"]'),
    cursor: block(themes, ':root[data-palette="cursor"][data-theme="dark"]'),
    grok: block(themes, ':root[data-palette="grok"][data-theme="dark"]'),
    opencode: block(themes, ':root[data-palette="opencode"][data-theme="dark"]'),
    "oh-my-pi": block(themes, ':root[data-palette="oh_my_pi"][data-theme="dark"]'),
    hermes: block(themes, ':root[data-palette="hermes"][data-theme="dark"]'),
    generic: block(tokens, ":root"),
  };
  for (const [stage, desktop] of Object.entries(stages)) {
    const ours = block(site, `[data-stage="${stage}"]`);
    for (const [role, token] of Object.entries(roles))
      assert.equal(ours[role], desktop[token], `${stage}: ${role} is the desktop's ${token}`);
  }
  // The page's colours are those same accents, one each (base.css, --c-*): a spot is its agent's.
  const colours = {
    clay: "claude-code",
    ice: "codex",
    amber: "pi",
    lavender: "antigravity",
    periwinkle: "cursor",
    bone: "grok",
    phosphor: "opencode",
    pink: "oh-my-pi",
    gold: "hermes",
  };
  const page = block(site, ":root");
  for (const [name, stage] of Object.entries(colours))
    assert.equal(
      page[`--c-${name}`],
      block(site, `[data-stage="${stage}"]`)["--st-accent"],
      `--c-${name} is ${stage}'s colour`,
    );
});
test("every picture of the app is in the build at the size the page gives it", async () => {
  const sizes = JSON.parse(
    await readFile(new URL("../app/product-images.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(Object.keys(sizes).sort(), [
    "browser",
    "changes",
    "dashboard",
    "environment",
    "project",
    "window",
  ]);
  for (const [name, size] of Object.entries(sizes))
    assert.deepEqual(webpSize(await readFile(new URL(`product/${name}.webp`, root))), size, name);
  const home = await readFile(new URL("index.html", root), "utf8");
  for (const [, name, width, height] of home.matchAll(
    /<img src="\/product\/([a-z]+)\.webp" width="(\d+)" height="(\d+)"/g,
  ))
    assert.deepEqual({ width: Number(width), height: Number(height) }, sizes[name], name);
});
test("the changelog page lists every pull request in CHANGELOG.md, newest first", async () => {
  const source = await readFile(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
  const merged = [...source.matchAll(/^- .+ \(\[#(\d+)\]\(https:[^)]+\)\)\s*$/gm)].map((match) =>
    Number(match[1]),
  );
  assert.ok(merged.length > 100, "CHANGELOG.md was read");
  const html = await readFile(new URL("changelog/index.html", root), "utf8");
  // Each links its pull request in the public repository. React splits "#" and the number into
  // two text nodes.
  const shown = [
    ...html.matchAll(
      /<a class="change-pull" href="https:\/\/github\.com\/itscool2b\/ghost\/pull\/(\d+)"><span class="sr-only">Pull request <\/span>#(?:<!-- -->)?(\d+)<\/a>/g,
    ),
  ].map((match) => {
    assert.equal(match[1], match[2]);
    return Number(match[1]);
  });
  assert.deepEqual(shown, merged);
  const days = [...source.matchAll(/^## (\d{4}-\d{2}-\d{2})\s*$/gm)].map((match) => match[1]);
  assert.deepEqual(
    [...html.matchAll(/<time dateTime="(\d{4}-\d{2}-\d{2})"/gi)].map((match) => match[1]),
    days,
  );
});
test("every page links the public repository from its header, menu and footer", async () => {
  for (const path of [
    "",
    "download/",
    "privacy/",
    "terms/",
    "changelog/",
    "plus/",
    "plus/done/",
    "third-party-notices/",
    "404/",
  ]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    const links = html.match(/href="https:\/\/github\.com\/itscool2b\/ghost"/g) ?? [];
    assert.ok(links.length >= 3, `${path}: ${links.length} links to the repository`);
    assert.match(
      html,
      /<a class="nav-github" href="https:\/\/github\.com\/itscool2b\/ghost">[\s\S]*?GitHub<\/a>/,
      path,
    );
  }
});
test("static CSP authorizes only the emitted inline framework scripts", async () => {
  const headers = await readFile(new URL("_headers", root), "utf8");
  assert.match(headers, /frame-ancestors 'none'/);
  assert.doesNotMatch(headers, /script-src[^;]*'unsafe-inline'/);
  // No page may be framed, by anything: no rule lifts the global X-Frame-Options, and every
  // frame-ancestors is 'none'.
  assert.match(headers, /^\/\*\n(?: {2}.*\n)* {2}X-Frame-Options: DENY\n/);
  assert.doesNotMatch(headers, /^ {2}! /m);
  for (const [, ancestors] of headers.matchAll(/frame-ancestors ([^;\n]*)/g))
    assert.equal(ancestors, "'none'");
  // The site loads no third-party script or frame, and frames nothing itself.
  const policy = /^ {2}Content-Security-Policy: (default-src [^\n]*)$/m.exec(headers)?.[1];
  assert.match(policy, /; frame-src 'none';/);
  assert.match(policy, /script-src 'self'(?: 'sha256-[A-Za-z0-9+/]+=*')*;/);
  assert.doesNotMatch(headers, /https?:\/\//);
  assert.ok(headers.split("\n").every((line) => line.length <= 2000));
  for (const path of [
    "",
    "download/",
    "privacy/",
    "terms/",
    "changelog/",
    "remote/",
    "plus/",
    "plus/done/",
    "third-party-notices/",
    "404/",
  ]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!/\bsrc\s*=/.test(match[1]) && match[2])
        assert.ok(
          headers.includes(`'sha256-${createHash("sha256").update(match[2]).digest("base64")}'`),
          path,
        );
    }
  }
});

test("the Ghost Plus pages say what the plan is and are linked from no other page", async () => {
  const plus = await readFile(new URL("plus/index.html", root), "utf8");
  // The numbers the site's Worker enforces (apps/web-worker/src/account.rs).
  assert.match(plus, /2 at once/);
  assert.match(plus, /25 at once/);
  assert.match(plus, /\$5/);
  assert.match(plus, /\$48 a year/);
  // Beside its title, the connections drawn by hand.
  assert.match(plus, /<span class="boil sketch plus-sketch" data-boil="always"/);
  const done = await readFile(new URL("plus/done/index.html", root), "utf8");
  assert.match(done, /<meta name="robots" content="noindex, nofollow"/);
  // They are served only where accounts are on, so no page that is always served leads to one.
  for (const path of ["", "download/", "privacy/", "terms/", "changelog/", "404/"]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    assert.doesNotMatch(html, /href="\/plus\b/, path);
  }
  const headers = await readFile(new URL("_headers", root), "utf8");
  assert.match(headers, /^\/plus\/done\*\n {2}X-Robots-Tag: noindex, nofollow$/m);
});

test("the app needs no account; remote access needs a free one, made in the app", async () => {
  // The account pages are not built. Sign-in, sync and the account service were removed.
  for (const path of ["signin", "signup", "account", "verify-device"])
    await assert.rejects(access(new URL(`${path}/index.html`, root)), path);
  for (const path of ["", "download/", "privacy/", "terms/", "changelog/", "404/"]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    assert.doesNotMatch(html, /href="\/(?:signin|signup|account|verify-device)\b/, path);
    assert.doesNotMatch(html, /href="auracode:/, path);
    // The changelog is the project's history, so only its own chrome is held to the wording.
    const text = path === "changelog/" ? html.replace(/<main[\s\S]*<\/main>/, "") : html;
    assert.doesNotMatch(text, /Sign in|Sign up|Create (?:your |an )?account|[Ii]nvit/, path);
    assert.doesNotMatch(text, /open.source|Choose a plan|Subscribe now/i, path);
  }
  const home = await readFile(new URL("index.html", root), "utf8");
  assert.match(home, /free/);
  // The app itself needs no account; remote access needs a free Ghost account, made in the app
  // (docs/accounts.md). The page never says there is no account at all.
  assert.match(home, /The desktop app is free, MIT licensed, and needs no account\./);
  assert.match(home, /Remote access needs a free Ghost account, made in the app\./);
  assert.doesNotMatch(home, /There is no Ghost account|without an account/);
  // What will cost something is said before it does (owner, 1 December 2026): remote access is
  // free for now, and when and past how many connections that ends.
  assert.match(home, /Is remote access free\?/);
  assert.match(
    home,
    /From late January or early February 2027, more than 2 connections at once will need a paid plan\./,
  );
  const privacy = await readFile(new URL("privacy/index.html", root), "utf8");
  assert.match(privacy, /There is no Ghost account, no sign-in, and no payment/);
  assert.match(privacy, /BASH\.AI LLC/);
  const terms = await readFile(new URL("terms/index.html", root), "utf8");
  assert.match(terms, /Governing law and venue/);
  // No blank of the drafts is published.
  assert.doesNotMatch(
    terms + privacy,
    /\[(mailing address|phone number|effective date|DMCA agent)/,
  );
  // The line under each title gives the date the document itself gives: the Terms' line once
  // stayed a day behind its text.
  for (const [name, page] of [
    ["terms", terms],
    ["privacy", privacy],
  ]) {
    const stated = /<strong>Effective date:<\/strong> ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(page)?.[1];
    assert.ok(stated, `${name} states its effective date`);
    assert.ok(
      page.includes(`Effective <span data-legal-date="${name}">${stated}</span>.`),
      `${name}'s title line says ${stated}`,
    );
    // The markers the site's Worker puts an edited text and its date in place by: each once, the
    // text's holder last of its tag's attributes, and no div of its own inside it.
    assert.equal(page.split(` data-legal="${name}">`).length, 2, `${name} marks its text once`);
    assert.equal(
      page.split(` data-legal-date="${name}">`).length,
      2,
      `${name} marks its date once`,
    );
    const held = page.split(` data-legal="${name}">`)[1].split("</div>")[0];
    assert.doesNotMatch(held, /<div/, `${name}'s text holds no div`);
  }
});
test("third-party notices are emitted, shown in the site's frame and linked from every footer", async () => {
  const text = await readFile(new URL("third-party-notices.txt", root), "utf8");
  assert.match(text, /react-router/);
  assert.doesNotMatch(text, /SQLCipher|openssl-src/);
  const page = await readFile(new URL("third-party-notices/index.html", root), "utf8");
  // A page of the site's own, as Privacy and Terms are: its bar, its title, its foot.
  assert.match(page, /<body class="site">/);
  assert.match(page, /<h1 class="page-title">Third-party notices\.<\/h1>/);
  assert.match(page, /<footer/);
  // The notice text, word for word, in the markup.
  const shown = /<pre class="notices">([\s\S]*?)<\/pre>/.exec(page)?.[1];
  const decode = (html) =>
    html
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&#x27;", "'")
      .replaceAll("&amp;", "&");
  assert.equal(decode(shown ?? ""), text);
  const home = await readFile(new URL("index.html", root), "utf8");
  assert.match(home, /<a href="\/third-party-notices">Notices<\/a>/);
  const headers = await readFile(new URL("_headers", root), "utf8");
  assert.match(
    headers,
    /\/third-party-notices\*\n {2}Content-Security-Policy: frame-ancestors 'none'/,
  );
});

test("the remote page is a tool of its own, never cached, framed or indexed", async () => {
  const html = await readFile(new URL("remote/index.html", root), "utf8");
  // It fills the screen: no site header or footer around it.
  assert.doesNotMatch(html, /class="site-nav"|<footer/);
  assert.match(html, /<main id="main" class="remote">/);
  // Without JavaScript nothing can be opened or sealed, and the page says so.
  assert.match(html, /<noscript><p>This page needs JavaScript/);
  assert.match(html, /<meta name="robots" content="noindex"\/>/);
  assert.match(html, /<meta name="referrer" content="no-referrer"\/>/);
  const headers = await readFile(new URL("_headers", root), "utf8");
  assert.match(
    headers,
    /\n\/remote\*\n {2}Cache-Control: no-store\n {2}X-Robots-Tag: noindex, nofollow\n/,
  );
  assert.match(headers, /\n\/remote\*\n {2}Content-Security-Policy: frame-ancestors 'none'\n/);
  // The page talks to the relay on this site and nowhere else.
  const connect = /connect-src ([^;]*);/.exec(headers)?.[1];
  assert.equal(
    connect,
    "'self' wss://onghost.dev wss://preview.onghost.dev wss://o7.codes wss://auracode.si",
  );
});

test("a page that is not there says so, on the site's own page", async () => {
  const html = await readFile(new URL("404/index.html", root), "utf8");
  assert.match(html, /<title>Page not found · Ghost<\/title>/);
  assert.match(html, /<meta name="robots" content="noindex"\/>/);
  assert.match(
    html,
    /<h1 class="title">This page does not exist\.(?:<!-- -->)? <span class="title-line">It may have moved\.<\/span><\/h1>/,
  );
  assert.match(html, /<span class="boil boil-wing" data-boil="always"/);
  assert.match(html, /<a class="btn btn-primary btn-lg" href="\/">Go home<\/a>/);
  assert.match(html, /<a class="btn btn-quiet btn-lg" href="\/download">Download Ghost<\/a>/);
  // The site's bar and foot are round it, as on any page.
  assert.match(html, /<header class="site-nav">/);
  assert.match(html, /<footer/);
  // It is never indexed or framed; the Worker serves it with status 404 (apps/web-worker).
  const headers = await readFile(new URL("_headers", root), "utf8");
  assert.match(headers, /\n\/404\*\n {2}X-Robots-Tag: noindex\n/);
  assert.match(headers, /\n\/404\*\n {2}Content-Security-Policy: frame-ancestors 'none'\n/);
});

test("link previews show the app, and each page gives its own title, line and address", async () => {
  // The card: the opening in miniature, a 1200x630 JPEG (scripts/product-images.mjs).
  const card = await readFile(new URL("og.jpg", root));
  assert.deepEqual(jpegSize(card), { width: 1200, height: 630 });
  for (const [path, address] of [
    ["", "https://onghost.dev/"],
    ["download/", "https://onghost.dev/download"],
    ["changelog/", "https://onghost.dev/changelog"],
  ]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    assert.match(html, /<meta property="og:image" content="https:\/\/onghost\.dev\/og\.jpg"\/>/);
    assert.match(html, /<meta property="og:image:width" content="1200"\/>/);
    assert.match(html, /<meta property="og:image:height" content="630"\/>/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image"\/>/);
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
    const line = /<meta name="description" content="([^"]+)"\/>/.exec(html)?.[1];
    assert.ok(title && line, path);
    assert.ok(html.includes(`<meta property="og:title" content="${title}"/>`), path);
    assert.ok(html.includes(`<meta property="og:description" content="${line}"/>`), path);
    assert.ok(html.includes(`<meta property="og:url" content="${address}"/>`), path);
    assert.ok(html.includes(`<link rel="canonical" href="${address}"/>`), path);
  }
});

test("search engines get the site's pages and nothing else", async () => {
  const robots = await readFile(new URL("robots.txt", root), "utf8");
  assert.equal(robots, "User-agent: *\nAllow: /\n\nSitemap: https://onghost.dev/sitemap.xml\n");
  const sitemap = await readFile(new URL("sitemap.xml", root), "utf8");
  const listed = [...sitemap.matchAll(/<loc>https:\/\/onghost\.dev\/([^<]*)<\/loc>/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(listed, ["", "download", "changelog", "privacy", "terms"]);
  // Each is a page the site builds, served to everyone and indexed.
  for (const path of listed) {
    const html = await readFile(new URL(`${path ? `${path}/` : ""}index.html`, root), "utf8");
    assert.doesNotMatch(html, /<meta name="robots"/, path);
  }
});

/** A WebP's width and height, from its header (VP8, VP8L or VP8X). */
function webpSize(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  const kind = bytes.toString("ascii", 12, 16);
  if (kind === "VP8X")
    return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (kind === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  assert.equal(kind, "VP8 ");
  return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

/** A JPEG's width and height, from its first frame header. */
function jpegSize(bytes) {
  assert.equal(bytes.readUInt16BE(0), 0xffd8);
  for (let at = 2; at < bytes.length; ) {
    const marker = bytes.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker))
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error("no frame header");
}
