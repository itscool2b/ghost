// The owner's admin page against the compiled Rust Worker: signing in with a username and password
// made as the owner's are (scripts/admin-login.mjs), every refusal on the way, publishing the
// Terms of Service and the Privacy Policy, the pages and the version installed copies read, and the
// numbers. No production service is contacted: GitHub's and Cloudflare's answers are made here,
// and any other request out fails the test.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import {
  ALPHABET,
  LENGTH,
  loginSecret,
  makePassword,
  makeUsername,
} from "../scripts/admin-login.mjs";

const root = new URL("../", import.meta.url);
const publicRoot = new URL("../web/build/client/", root);
const SITE = "https://onghost.dev";
const USERNAME = "owner-test";
// Made for each run, never written down: the Worker keeps only its salted hash, as it does the
// owner's (`ADMIN_LOGIN`, src/admin.rs).
const PASSWORD = makePassword();
const LOGIN = loginSecret(USERNAME, PASSWORD);
const TOKEN = "t".repeat(40);
/** Today in US Eastern time, the site's clock. */
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const outbound = [];

let runtime;
before(async () => {
  runtime = new Miniflare({
    ...convertV4MiniflareOptions({
      modules: [
        { type: "ESModule", path: fileURLToPath(new URL("build/index.js", root)) },
        { type: "CompiledWasm", path: fileURLToPath(new URL("build/index_bg.wasm", root)) },
      ],
      compatibilityDate: "2026-10-26",
      async outboundService(request) {
        const url = new URL(request.url);
        outbound.push(`${request.method} ${url.host}${url.pathname}`);
        if (url.host === "api.github.com" && url.pathname === "/repos/itscool2b/ghostADE")
          return Response.json({
            stargazers_count: 41,
            forks_count: 5,
            subscribers_count: 3,
            open_issues_count: 2,
          });
        if (url.host === "api.github.com" && url.pathname === "/repos/itscool2b/ghostADE/releases")
          return Response.json([
            {
              tag_name: "v0.16.1",
              published_at: "2026-11-30T05:53:05Z",
              draft: false,
              assets: [
                { name: "Ghost_0.16.1_x64-setup.exe", download_count: 30 },
                { name: "Ghost_0.16.1_x64-setup.exe.sig", download_count: 30 },
                { name: "latest.json", download_count: 900 },
              ],
            },
          ]);
        if (url.host === "api.cloudflare.com" && url.pathname === "/client/v4/graphql") {
          if (request.headers.get("Authorization") !== `Bearer ${TOKEN}`)
            return Response.json({ data: null, errors: [{ message: "Authentication error" }] });
          return Response.json({
            data: {
              viewer: {
                zones: [
                  {
                    httpRequests1dGroups: [
                      {
                        dimensions: { date: today },
                        sum: {
                          requests: 700,
                          pageViews: 66,
                          bytes: 1000000,
                          threats: 1,
                          countryMap: [{ clientCountryName: "US", requests: 500 }],
                        },
                        uniq: { uniques: 71 },
                      },
                    ],
                  },
                ],
              },
            },
            errors: null,
          });
        }
        assert.fail(`the Worker must not reach ${request.url}`);
      },
      d1Databases: { COUNTS: "counts-admin-test", SITE: "site-admin-test" },
      // Enough for this file's own requests in a minute; the last test spends one address's.
      ratelimits: { ADMIN_LIMIT: { namespace_id: "4100", simple: { limit: 150, period: 60 } } },
      bindings: { ADMIN_LOGIN: LOGIN },
    }),
    cf: false,
    host: "127.0.0.1",
    port: 0,
    telemetry: { enabled: false },
  });
  // D1's exec takes one statement a line.
  const statements = (sql) =>
    sql
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join(" ")
      .split(";")
      .map((statement) => statement.split(/\s+/).join(" ").trim())
      .filter(Boolean)
      .map((statement) => `${statement};`)
      .join("\n");
  await (await runtime.getD1Database("COUNTS")).exec(
    statements(await readFile(new URL("schema.sql", root), "utf8")),
  );
  await (await runtime.getD1Database("SITE")).exec(
    statements(await readFile(new URL("site.sql", root), "utf8")),
  );
});
after(async () => runtime?.dispose());

/** A call to the admin API as the admin page makes it. */
const call = (path, { body, cookie, origin = SITE, host = SITE, method } = {}) =>
  runtime.dispatchFetch(`${host}/api/admin/${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(origin ? { Origin: origin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const page = (path, headers = {}) =>
  runtime.dispatchFetch(`${SITE}${path}`, {
    headers: { "Accept-Encoding": "identity", ...headers },
  });

/** The session cookie a response set, as the browser would send it back. */
const cookieOf = (response) => {
  const set = response.headers.get("set-cookie") ?? "";
  assert.match(set, /^__Host-ghost-admin=[A-Za-z0-9_-]{43}; /);
  for (const part of ["Path=/", "Secure", "HttpOnly", "SameSite=Strict"])
    assert.ok(set.includes(part), part);
  return set.split(";")[0];
};

let session = null;

test("a made password is long, of every kind and never the same; its secret is a salted hash", () => {
  const made = new Set(Array.from({ length: 200 }, () => makePassword()));
  assert.equal(made.size, 200);
  for (const password of made) {
    assert.equal(password.length, LENGTH);
    assert.ok(
      [...password].every((character) => ALPHABET.includes(character)),
      password,
    );
    for (const kind of [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/]) assert.match(password, kind);
    assert.doesNotMatch(password, /[\s"'`\\]/);
  }
  assert.equal(ALPHABET.length, 76);
  assert.match(makeUsername(), /^owner-[a-km-np-z2-9]{10}$/);
  const [name, salt, hash] = LOGIN.split(" ");
  assert.equal(name, USERNAME);
  assert.match(salt, /^[0-9a-f]{32}$/);
  assert.equal(
    hash,
    createHash("sha256").update(Buffer.from(salt, "hex")).update(PASSWORD).digest("hex"),
  );
  assert.ok(!LOGIN.includes(PASSWORD), "the secret never holds the password");
  // A new salt each time: the same password never gives the same secret twice.
  assert.notEqual(loginSecret(USERNAME, PASSWORD), LOGIN);
});

test("only the owner's username and password sign in", async () => {
  // Only the site and its preview have an admin API.
  assert.equal((await call("state", { host: "https://auracode.test" })).status, 404);
  assert.equal((await call("state", { host: "https://o7.codes" })).status, 404);
  const state = await call("state");
  assert.equal(state.status, 200);
  assert.equal(state.headers.get("cache-control"), "no-store");
  assert.equal(state.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.deepEqual(await state.json(), { signedIn: false, configured: true });

  const owner = { username: USERNAME, password: PASSWORD };
  // A sign-in from anywhere but the admin page itself is refused, before anything is read.
  for (const origin of [
    null,
    "https://evil.example",
    "http://onghost.dev",
    "https://preview.onghost.dev",
  ])
    assert.equal((await call("sign-in", { body: owner, origin })).status, 403, String(origin));
  const notJson = await runtime.dispatchFetch(`${SITE}/api/admin/sign-in`, {
    method: "POST",
    headers: { Origin: SITE, "Content-Type": "text/plain" },
    body: JSON.stringify(owner),
  });
  assert.equal(notJson.status, 403);

  // Anything but both, exactly, is refused without saying which was wrong, and opens nothing.
  for (const [why, body] of [
    ["a wrong password", { username: USERNAME, password: "not the password" }],
    ["the password and a space", { username: USERNAME, password: `${PASSWORD} ` }],
    ["the password in capitals", { username: USERNAME, password: PASSWORD.toUpperCase() }],
    ["another username", { username: "owner", password: PASSWORD }],
    ["the username in capitals", { username: USERNAME.toUpperCase(), password: PASSWORD }],
    ["nothing", {}],
    ["numbers, not words", { username: 1, password: 2 }],
    ["a password longer than any", { username: USERNAME, password: PASSWORD.repeat(20) }],
  ]) {
    const refused = await call("sign-in", { body });
    assert.equal(refused.status, 403, why);
    assert.equal((await refused.json()).error, "That username and password do not match.", why);
    assert.equal(refused.headers.get("set-cookie"), null, why);
  }

  // A username pasted with spaces around it still signs in; the password is taken as typed.
  const signedIn = await call("sign-in", {
    body: { username: `  ${USERNAME} `, password: PASSWORD },
  });
  assert.equal(signedIn.status, 200, await signedIn.clone().text());
  session = cookieOf(signedIn);
  assert.deepEqual(await (await call("state", { cookie: session })).json(), {
    signedIn: true,
    configured: true,
  });

  // Each sign-in is a session of its own; signing out ends that one and no other.
  const second = cookieOf(await call("sign-in", { body: owner }));
  assert.notEqual(second, session);
  const out = await call("sign-out", { body: {}, cookie: second });
  assert.match(out.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal((await (await call("state", { cookie: second })).json()).signedIn, false);
  assert.equal((await (await call("state", { cookie: session })).json()).signedIn, true);
});

test("everything but signing in waits for a session", async () => {
  for (const path of ["legal", "stats", "legal/revision?id=1"])
    assert.equal((await call(path)).status, 401, path);
  for (const path of ["legal", "cloudflare"])
    assert.equal((await call(path, { body: {} })).status, 401, path);
  assert.equal(
    (await call("legal", { cookie: "__Host-ghost-admin=" + "A".repeat(43) })).status,
    401,
  );
});

test("an edit puts the new text on the page at once and keeps the version", async () => {
  const built = await readFile(new URL("terms/index.html", publicRoot));
  // Nothing published: the page is the one built, byte for byte.
  const before = await page("/terms");
  assert.deepEqual(Buffer.from(await before.arrayBuffer()), built);

  const state = await (await call("legal", { cookie: session })).json();
  assert.equal(state.version, "2026-11-29");
  assert.equal(state.documents.terms.builtIn, true);
  assert.deepEqual(await (await page("/api/legal")).json(), {
    version: "2026-11-29",
    date: "November 29, 2026",
  });

  // The same text, as a revision, renders to the very page the site built: the Worker's renderer
  // and the site's agree to the byte.
  const site = await runtime.getD1Database("SITE");
  await site
    .prepare(
      "INSERT INTO legal (doc, body, version, effective, material, published_at) VALUES ('terms', ?1, '2026-11-29', '2026-11-29', 0, 1)",
    )
    .bind(state.documents.terms.body)
    .run();
  const same = await page("/terms");
  assert.equal(same.status, 200);
  assert.deepEqual(Buffer.from(await same.arrayBuffer()), built);
  assert.notEqual(same.headers.get("etag"), before.headers.get("etag"));
  // Its ETag answers a conditional request.
  assert.equal((await page("/terms", { "If-None-Match": same.headers.get("etag") })).status, 304);

  // Refusals say why, and change nothing.
  const publish = (body) => call("legal", { cookie: session, body });
  for (const [why, body, pattern] of [
    ["unchanged", { doc: "terms", body: state.documents.terms.body, material: false }, /Nothing/],
    [
      "a blank",
      {
        doc: "terms",
        body: `${state.documents.terms.body}\n\nWrite to [mailing address].`,
        material: false,
      },
      /blank/,
    ],
    ["empty", { doc: "terms", body: "  ", material: false }, /empty/],
    ["another document", { doc: "cookies", body: "x", material: false }, /Which/],
    [
      "a date in the past",
      { doc: "terms", body: "x", material: true, effective: "2020-01-01" },
      /past/,
    ],
  ]) {
    const refused = await publish(body);
    assert.equal(refused.status, 400, why);
    assert.match((await refused.json()).error, pattern, why);
  }

  const edited = state.documents.terms.body.replace(
    "**Contact:**",
    "**Mailing address:** 1 Test Street, Testville\n\n**Contact:**",
  );
  const published = await publish({ doc: "terms", body: edited, material: false });
  assert.equal(published.status, 200, await published.clone().text());
  const after = await published.json();
  assert.equal(after.version, "2026-11-29", "an edit keeps the version");
  assert.equal(after.documents.terms.builtIn, false);
  const html = await (await page("/terms")).text();
  assert.ok(html.includes("<p><strong>Mailing address:</strong> 1 Test Street, Testville</p>"));
  assert.ok(html.includes('Effective <span data-legal-date="terms">November 29, 2026</span>.'));
  // The page around the text is the one built: its scripts, its policy, its title.
  assert.ok(html.includes("<title>Terms of Service · Ghost</title>"));
  assert.equal((await page("/terms/")).status, 200);
  // The other document is as built.
  assert.deepEqual(
    Buffer.from(await (await page("/privacy")).arrayBuffer()),
    await readFile(new URL("privacy/index.html", publicRoot)),
  );
  assert.deepEqual(await (await page("/api/legal")).json(), {
    version: "2026-11-29",
    date: "November 29, 2026",
  });
});

test("a material change is a new version, effective on its day, for every copy to accept", async () => {
  const state = await (await call("legal", { cookie: session })).json();
  const human = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${today}T12:00:00Z`));
  const body = state.documents.privacy.body;
  // The text must give the day it takes effect.
  const stale = await call("legal", {
    cookie: session,
    body: { doc: "privacy", body: `${body}\n\nA new paragraph.`, material: true, effective: today },
  });
  assert.equal(stale.status, 400);
  assert.match((await stale.json()).error, /Effective date/);

  const dated = body.replace(
    "**Effective date:** November 29, 2026",
    `**Effective date:** ${human}`,
  );
  const published = await call("legal", {
    cookie: session,
    body: {
      doc: "privacy",
      body: `# Privacy Policy\n\n${dated}\n\nA new paragraph.`,
      material: true,
      effective: today,
    },
  });
  assert.equal(published.status, 200, await published.clone().text());
  const after = await published.json();
  const expected = today === "2026-11-29" ? "2026-11-29-2" : today;
  assert.equal(after.version, expected);
  assert.equal(after.documents.privacy.date, human);
  assert.ok(!after.documents.privacy.body.startsWith("# "), "the top heading is left out");
  assert.deepEqual(await (await page("/api/legal")).json(), { version: expected, date: human });
  const html = await (await page("/privacy")).text();
  assert.ok(html.includes(`Effective <span data-legal-date="privacy">${human}</span>.`));
  assert.ok(html.includes("<p>A new paragraph.</p>"));
  // The Terms keep their own day, and the history lists both, newest first.
  assert.equal(after.documents.terms.date, "November 29, 2026");
  assert.deepEqual(
    after.history.slice(0, 2).map((revision) => [revision.doc, revision.material]),
    [
      ["privacy", true],
      ["terms", false],
    ],
  );
  // An earlier revision's text can be read back to publish it again.
  const old = await (
    await call(`legal/revision?id=${after.history[1].id}`, { cookie: session })
  ).json();
  assert.equal(old.doc, "terms");
});

test("the numbers: the site's counts, Cloudflare's traffic with the owner's token, and GitHub's", async () => {
  const counts = await runtime.getD1Database("COUNTS");
  await counts
    .prepare(
      "INSERT INTO daily (day, event, platform, version, n) VALUES (?1, 'download', 'windows-x64', '0.16.1', 7), (?1, 'ran', 'windows-x64', '0.16.1', 20), (?1, 'installed', 'macos-arm64', '0.16.1', 2)",
    )
    .bind(today)
    .run();
  let stats = await (await call("stats", { cookie: session })).json();
  assert.equal(stats.days.length, 90);
  assert.equal(stats.days.at(-1), today);
  assert.equal(stats.site.download.at(-1), 7);
  assert.equal(stats.site.ran.at(-1), 20);
  assert.equal(stats.site.installed.at(-1), 2);
  assert.deepEqual(stats.site.totals, { download: 7, ran: 20, installed: 2 });
  assert.deepEqual(stats.site.downloads_by_system, [{ name: "windows-x64", n: 7 }]);
  assert.equal(stats.cloudflare, false);
  assert.equal(stats.traffic, null);
  assert.equal(stats.github.stars, 41);
  assert.deepEqual(stats.github.releases[0], {
    tag: "v0.16.1",
    published: "2026-11-30T05:53:05Z",
    files: 30,
    checks: 900,
  });
  assert.ok(!outbound.some((line) => line.includes("cloudflare")), "no token, no request");

  // A token Cloudflare does not take is not kept; one it takes is, and is never shown again.
  const wrong = await call("cloudflare", { cookie: session, body: { token: "w".repeat(40) } });
  assert.equal(wrong.status, 400);
  assert.equal(
    (await call("cloudflare", { cookie: session, body: { token: "not a token" } })).status,
    400,
  );
  const kept = await call("cloudflare", { cookie: session, body: { token: TOKEN } });
  assert.deepEqual(await kept.json(), { cloudflare: true });
  stats = await (await call("stats", { cookie: session })).json();
  assert.equal(stats.cloudflare, true);
  assert.equal(stats.traffic.page_views.at(-1), 66);
  assert.equal(stats.traffic.visitors.at(-1), 71);
  assert.deepEqual(stats.traffic.countries, [{ name: "US", n: 500 }]);
  assert.ok(!JSON.stringify(stats).includes(TOKEN), "the token is never sent back");
  // GitHub was asked once: the answer is kept a while.
  assert.equal(
    outbound.filter((line) => line === "GET api.github.com/repos/itscool2b/ghostADE").length,
    1,
  );

  // Forgetting the token stops the reads.
  assert.deepEqual(
    await (await call("cloudflare", { cookie: session, body: { token: null } })).json(),
    {
      cloudflare: false,
    },
  );
  assert.equal((await (await call("stats", { cookie: session })).json()).traffic, null);
});

test("the admin page itself is never stored or indexed", async () => {
  const response = await page("/admin");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(await response.text(), /This page needs JavaScript/);
});

test("an address that asks too often waits a minute, and nobody else does", async () => {
  const from = (address) =>
    runtime.dispatchFetch(`${SITE}/api/admin/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: SITE, "CF-Connecting-IP": address },
      body: JSON.stringify({ username: USERNAME, password: "a wrong guess" }),
    });
  let throttled = 0;
  for (let index = 0; index < 160; index += 1)
    if ((await from("203.0.113.7")).status === 429) throttled += 1;
  assert.ok(throttled > 0, "the address is held back");
  // Another address, the owner's, is not.
  assert.notEqual((await from("198.51.100.4")).status, 429);
  assert.equal((await call("state", { cookie: session })).status, 200);
});
