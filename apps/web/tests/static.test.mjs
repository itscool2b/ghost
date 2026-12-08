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
  // The app is shown as itself: real pictures (Shot.tsx), each with its size and words, the
  // opening's at once and the rest as they near the window. The handoff and the two small
  // drawings are HTML, hidden from assistive technology. No canvas, and nothing waits on a script.
  assert.doesNotMatch(home, /<canvas|<picture/);
  const pictures = [...home.matchAll(/<img ([^>]*)>/g)].map((match) => match[1]);
  assert.equal(pictures.length, 7, "the window and six parts of the app");
  for (const [index, picture] of pictures.entries()) {
    assert.match(
      picture,
      /^src="\/product\/[a-z]+\.webp" width="\d+" height="\d+" alt="[^"]{40,}"/,
    );
    if (index === 0) {
      assert.doesNotMatch(picture, /loading=/, "the opening's picture loads at once");
      // React writes the attribute as it is spelt in JSX; HTML reads attribute names in any case.
      assert.match(picture, /fetchpriority="high"/i);
    } else assert.match(picture, /loading="lazy"/);
  }
  assert.match(home, /<div class="handoff-window" aria-hidden="true">/);
  // The opening is one statement whose words flip in, each in the markup.
  assert.match(home, /<h1 id="hero-title" class="hero-title">/);
  assert.equal(
    (home.match(/<span class="word-in"[^>]*>([^<]+)<\/span>/g) ?? []).length,
    "Every coding agent, in one window.".split(" ").length,
  );
  // Every part of the page is in the markup: the nine agents and any ACP agent, the six parts of
  // the app with their words and pictures, and the twelve entries of the rest.
  assert.equal((home.match(/<li class="agent-chip"/g) ?? []).length, 9);
  assert.equal((home.match(/<li class="agent-chip agent-chip-more"/g) ?? []).length, 1);
  assert.match(home, /<ul class="agent-chips" aria-label="Agents Ghost runs"/);
  assert.equal((home.match(/<article class="feature"/g) ?? []).length, 6);
  assert.equal((home.match(/<li class="more-item">/g) ?? []).length, 12);
  // No label stands over a heading (no eyebrows): every heading of a part opens its column, the
  // download's after its drawing of the wing.
  const titles = home.match(/<h2 [^>]*class="title"/g) ?? [];
  const opening =
    home.match(
      /<div class="(?:wrap center-head|wrap split-head|pair-text)">(?:<svg class="line-wing"[\s\S]*?<\/svg>)?<h2 /g,
    ) ?? [];
  assert.equal(titles.length, 7, "agents, handoff, features, games, remote, download, questions");
  assert.equal(opening.length, titles.length);
  for (const [, head] of home.matchAll(/<h2 [^>]*class="title"[^>]*>([\s\S]*?)<\/h2>/g))
    assert.match(head, /<span class="tone">/, "every heading is two tones");
  // Games and remote access: the pair of cards, their drawings hidden from assistive technology.
  assert.match(home, /<h2 id="games-title" class="title">Make games\. <span class="tone">/);
  assert.match(home, /<div class="gamepane" aria-hidden="true">/);
  assert.match(home, /<div class="phone" aria-hidden="true">/);
  assert.equal((home.match(/<ul class="pair-list">/g) ?? []).length, 2);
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
    "terminal",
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
    /<h1 class="title">This page does not exist\.(?:<!-- -->)? <span class="tone">It may have moved\.<\/span><\/h1>/,
  );
  assert.match(html, /<svg class="line-wing"/);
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
    ["privacy/", "https://onghost.dev/privacy"],
    ["terms/", "https://onghost.dev/terms"],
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

test("the home page tells search engines what the app is, in JSON-LD", async () => {
  const html = await readFile(new URL("index.html", root), "utf8");
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const data = JSON.parse(blocks[0][1]);
  assert.equal(data["@context"], "https://schema.org");
  const byType = Object.fromEntries(data["@graph"].map((node) => [node["@type"], node]));
  assert.deepEqual(Object.keys(byType).sort(), ["Organization", "SoftwareApplication", "WebSite"]);
  const app = byType.SoftwareApplication;
  assert.equal(app.name, "Ghost ADE");
  assert.equal(app.applicationCategory, "DeveloperApplication");
  assert.equal(app.operatingSystem, "Windows, macOS, Linux");
  assert.deepEqual(app.offers, { "@type": "Offer", price: "0", priceCurrency: "USD" });
  assert.equal(app.downloadUrl, "https://onghost.dev/download");
  // It says what the page says, and never a rating the site does not have.
  assert.ok(html.includes(`<meta name="description" content="${app.description}"/>`));
  assert.ok(!("aggregateRating" in app) && !("review" in app));
  // No other page carries it.
  for (const path of ["download", "changelog", "privacy", "terms"]) {
    const page = await readFile(new URL(`${path}/index.html`, root), "utf8");
    assert.doesNotMatch(page, /application\/ld\+json/, path);
  }
});

test("every public page repeats its title and line for X, and the icons are all built", async () => {
  for (const path of ["", "download/", "changelog/", "privacy/", "terms/"]) {
    const html = await readFile(new URL(`${path}index.html`, root), "utf8");
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
    const line = /<meta name="description" content="([^"]+)"\/>/.exec(html)?.[1];
    assert.ok(html.includes(`<meta name="twitter:title" content="${title}"/>`), path);
    assert.ok(html.includes(`<meta name="twitter:description" content="${line}"/>`), path);
    assert.ok(html.includes('<meta name="twitter:image" content="https://onghost.dev/og.jpg"/>'));
    assert.ok(html.includes('<link rel="manifest" href="/manifest.json"/>'), path);
    assert.ok(html.includes('sizes="48x48" href="/favicon-48.png"'), path);
  }
  const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
  assert.equal(manifest.name, "Ghost ADE");
  for (const icon of manifest.icons) {
    const png = await readFile(new URL(icon.src.slice(1), root));
    const size = `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
    assert.equal(size, icon.sizes, icon.src);
  }
  const small = await readFile(new URL("favicon-48.png", root));
  assert.equal(small.readUInt32BE(16), 48);
  assert.equal(small.readUInt32BE(20), 48);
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
