// The owner's admin page against the compiled Rust Worker: signing in with a passkey (a real P-256
// key made here, signing as an authenticator would), every refusal on the way, publishing the
// Terms of Service and the Privacy Policy, the pages and the version installed copies read, and the
// numbers. No production service is contacted: GitHub's and Cloudflare's answers are made here,
// and any other request out fails the test.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const root = new URL("../", import.meta.url);
const publicRoot = new URL("../web/build/client/", root);
const SITE = "https://onghost.dev";
const SETUP_CODE = "a test setup code that is long enough";
const SETUP_SECRET = [
  createHash("sha256").update(SETUP_CODE).digest("hex"),
  Math.floor(Date.now() / 1000) + 3600,
].join(":");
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
        if (url.host === "api.github.com" && url.pathname === "/repos/itscool2b/ghost")
          return Response.json({
            stargazers_count: 41,
            forks_count: 5,
            subscribers_count: 3,
            open_issues_count: 2,
          });
        if (url.host === "api.github.com" && url.pathname === "/repos/itscool2b/ghost/releases")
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
      bindings: { ADMIN_SETUP: SETUP_SECRET },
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

const sha = (data) => createHash("sha256").update(data).digest();
const b64 = (data) => Buffer.from(data).toString("base64url");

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

/** A passkey, as an authenticator holds it: a P-256 key and its ID. */
const passkey = () => ({
  id: randomBytes(16),
  keys: generateKeyPairSync("ec", { namedCurve: "P-256" }),
  count: 0,
});

const authenticatorData = (rp, flags, count, credential) => {
  const head = Buffer.alloc(5);
  head[0] = flags;
  head.writeUInt32BE(count, 1);
  const parts = [sha(rp), head];
  if (credential) {
    const length = Buffer.alloc(2);
    length.writeUInt16BE(credential.length);
    // An AAGUID of zeros, the ID, and a stand-in for the COSE key the site does not read.
    parts.push(Buffer.alloc(16), length, credential, Buffer.from([0xa5, 0x01, 0x02]));
  }
  return Buffer.concat(parts);
};

const clientData = (type, challenge, origin = SITE) =>
  Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

/** Makes `key` with the options the Worker gave, as the browser's create() would answer. */
const register = (key, options, { origin = SITE, flags = 0x45 } = {}) => ({
  id: b64(key.id),
  clientData: b64(clientData("webauthn.create", options.challenge, origin)),
  authenticatorData: b64(authenticatorData(options.rp.id, flags, 0, key.id)),
  publicKey: b64(key.keys.publicKey.export({ type: "spki", format: "der" })),
  algorithm: -7,
});

/** Answers a sign-in challenge with `key`, as the browser's get() would. */
const answer = (key, options, { origin = SITE, flags = 0x05, count } = {}) => {
  key.count = count ?? key.count + 1;
  const data = authenticatorData(options.rpId, flags, key.count, null);
  const client = clientData("webauthn.get", options.challenge, origin);
  const signature = sign("sha256", Buffer.concat([data, sha(client)]), key.keys.privateKey);
  return {
    id: b64(key.id),
    clientData: b64(client),
    authenticatorData: b64(data),
    signature: b64(signature),
  };
};

const owner = passkey();
let session = null;

test("the first passkey takes the setup code, and the code is spent once it exists", async () => {
  // Only the site and its preview have an admin API.
  assert.equal((await call("state", { host: "https://auracode.test" })).status, 404);
  assert.equal((await call("state", { host: "https://o7.codes" })).status, 404);
  const state = await call("state");
  assert.equal(state.status, 200);
  assert.equal(state.headers.get("cache-control"), "no-store");
  assert.equal(state.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.deepEqual(await state.json(), { signedIn: false, canSetUp: true });

  // A change from anywhere but the admin page itself is refused, before anything is read.
  for (const origin of [
    null,
    "https://evil.example",
    "http://onghost.dev",
    "https://preview.onghost.dev",
  ])
    assert.equal(
      (await call("setup", { body: { code: SETUP_CODE }, origin })).status,
      403,
      String(origin),
    );
  const notJson = await runtime.dispatchFetch(`${SITE}/api/admin/setup`, {
    method: "POST",
    headers: { Origin: SITE, "Content-Type": "text/plain" },
    body: JSON.stringify({ code: SETUP_CODE }),
  });
  assert.equal(notJson.status, 403);

  // A wrong code is refused and counted.
  const wrong = await call("setup", { body: { code: "not the code" } });
  assert.equal(wrong.status, 403);
  assert.match((await wrong.json()).error, /setup code/);

  const options = await (await call("setup", { body: { code: `  ${SETUP_CODE}\n` } })).json();
  assert.deepEqual(options.rp, { id: "onghost.dev", name: "Ghost admin" });
  assert.equal(options.user.id, b64("ghost-owner"));
  assert.match(options.challenge, /^[A-Za-z0-9_-]{43}$/);

  // The browser's answer must be for this site, by a person verified, with a key the site takes.
  // Each try uses its challenge up, refused or not, so each takes a fresh one.
  for (const [why, build] of [
    ["another origin", (fresh) => register(owner, fresh, { origin: "https://evil.example" })],
    ["nobody verified", (fresh) => register(owner, fresh, { flags: 0x41 })],
    ["another key type", (fresh) => ({ ...register(owner, fresh), algorithm: -257 })],
    [
      "an ID not the authenticator's",
      (fresh) => ({ ...register(owner, fresh), id: b64(randomBytes(16)) }),
    ],
  ]) {
    const fresh = await (await call("setup", { body: { code: SETUP_CODE } })).json();
    assert.equal((await call("register", { body: build(fresh) })).status, 400, why);
  }
  // A challenge answers once: the one just refused cannot be answered again.
  const once = await (await call("setup", { body: { code: SETUP_CODE } })).json();
  assert.equal(
    (await call("register", { body: { ...register(owner, once), algorithm: -257 } })).status,
    400,
  );
  assert.equal((await call("register", { body: register(owner, once) })).status, 400);

  const made = await call("register", {
    body: register(owner, await (await call("setup", { body: { code: SETUP_CODE } })).json()),
  });
  assert.equal(made.status, 200, await made.clone().text());
  session = cookieOf(made);
  assert.deepEqual(await (await call("state", { cookie: session })).json(), {
    signedIn: true,
    canSetUp: false,
    passkeys: 1,
  });

  // The code no longer opens anything.
  const again = await call("setup", { body: { code: SETUP_CODE } });
  assert.equal(again.status, 409);
});

test("a passkey signs in once per challenge, with its own signature and a count that moves on", async () => {
  const challenge = async () => (await call("challenge", { body: {} })).json();
  let options = await challenge();
  assert.equal(options.rpId, "onghost.dev");
  assert.deepEqual(options.allow, [b64(owner.id)]);

  // Another key's signature is not the owner's.
  const stranger = { ...passkey(), id: owner.id };
  const forged = await call("sign-in", { body: answer(stranger, options) });
  assert.equal(forged.status, 403);
  assert.equal(forged.headers.get("set-cookie"), null);
  // That challenge is used up, whatever happened.
  const reused = await call("sign-in", { body: answer(owner, options) });
  assert.equal(reused.status, 403);

  options = await challenge();
  const signedIn = await call("sign-in", { body: answer(owner, options) });
  assert.equal(signedIn.status, 200, await signedIn.clone().text());
  const second = cookieOf(signedIn);
  assert.notEqual(second, session);
  assert.equal((await call("state", { cookie: second })).status, 200);

  // A count that goes back is a copied passkey.
  options = await challenge();
  const copied = await call("sign-in", { body: answer(owner, options, { count: 1 }) });
  assert.equal(copied.status, 403);
  assert.match((await copied.json()).error, /copied/);

  // A sign-in from the preview's origin, or without the person verified, is refused.
  options = await challenge();
  assert.equal(
    (
      await call("sign-in", {
        body: answer(owner, options, { origin: "https://preview.onghost.dev" }),
      })
    ).status,
    403,
  );
  options = await challenge();
  assert.equal(
    (await call("sign-in", { body: answer(owner, options, { flags: 0x01 }) })).status,
    403,
  );

  // Signing out ends that session and no other.
  const out = await call("sign-out", { body: {}, cookie: second });
  assert.match(out.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal((await (await call("state", { cookie: second })).json()).signedIn, false);
  assert.equal((await (await call("state", { cookie: session })).json()).signedIn, true);
});

test("everything but signing in waits for a session", async () => {
  for (const path of ["legal", "stats", "legal/revision?id=1"])
    assert.equal((await call(path)).status, 401, path);
  for (const path of ["legal", "cloudflare", "passkey"])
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
    outbound.filter((line) => line === "GET api.github.com/repos/itscool2b/ghost").length,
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
    runtime.dispatchFetch(`${SITE}/api/admin/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: SITE, "CF-Connecting-IP": address },
      body: JSON.stringify({ code: "a wrong code" }),
    });
  let throttled = 0;
  for (let index = 0; index < 160; index += 1)
    if ((await from("203.0.113.7")).status === 429) throttled += 1;
  assert.ok(throttled > 0, "the address is held back");
  // Another address, the owner's, is not.
  assert.notEqual((await from("198.51.100.4")).status, 429);
  assert.equal((await call("state", { cookie: session })).status, 200);
});
