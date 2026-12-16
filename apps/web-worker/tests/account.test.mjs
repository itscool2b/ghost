// Ghost accounts and the Ghost Plus subscription against the compiled Rust Worker: signing in
// with an emailed code, every refusal on the way, entitlements the relay's own check accepts,
// Stripe's Checkout and Customer Portal, and the webhook that is the only thing allowed to
// change a plan. No real service is contacted: Stripe and the mail service are made here, and
// any other request out fails the test.
import assert from "node:assert/strict";
import { createHmac, createPublicKey, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const root = new URL("../", import.meta.url);
const SITE = "https://preview.onghost.dev";
// Every secret is made for this run and never written down.
const made = (bytes = 24) => randomBytes(bytes).toString("base64url");
const PEPPER = made();
const MAIL_KEY = made();
const STRIPE_KEY = made();
const WEBHOOK_SECRET = made();
const pair = generateKeyPairSync("ed25519");
const SIGNING_KEY = `k1:${pair.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url")}`;

/** The mail service: what was sent, and whether it is up. */
const mail = { sent: [], up: true };
/** Stripe, as far as the Worker uses it. */
const stripe = {
  up: true,
  requests: [],
  customers: new Map(),
  byKey: new Map(),
  subscriptions: new Map(),
  charges: new Map(),
  deleted: [],
};
const now = () => Math.floor(Date.now() / 1000);

function subscription(customer, status, extra = {}) {
  return {
    id: `sub_${customer.slice(4)}${stripe.requests.length}`,
    object: "subscription",
    status,
    created: now(),
    customer,
    cancel_at: null,
    cancel_at_period_end: false,
    items: {
      object: "list",
      data: [
        {
          id: "si_1",
          current_period_end: now() + 30 * 86400,
          price: { id: "price_month", recurring: { interval: "month", interval_count: 1 } },
        },
      ],
    },
    ...extra,
  };
}

async function stripeAnswer(request, url) {
  const body = request.method === "POST" ? await request.text() : "";
  const form = Object.fromEntries(new URLSearchParams(body));
  stripe.requests.push({
    method: request.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    form,
    key: request.headers.get("Authorization"),
    version: request.headers.get("Stripe-Version"),
    idempotency: request.headers.get("Idempotency-Key"),
  });
  if (!stripe.up) return new Response("upstream is down", { status: 500 });
  if (request.headers.get("Authorization") !== `Bearer ${STRIPE_KEY}`)
    return Response.json({ error: { message: "Invalid API Key" } }, { status: 401 });
  const { pathname } = url;
  if (request.method === "POST" && pathname === "/v1/customers") {
    const key = request.headers.get("Idempotency-Key");
    const id = stripe.byKey.get(key) ?? `cus_T${stripe.customers.size + 1}`;
    stripe.byKey.set(key, id);
    stripe.customers.set(id, form);
    return Response.json({ id, object: "customer", email: form.email });
  }
  if (request.method === "GET" && pathname === "/v1/prices") {
    const lookup = url.searchParams.get("lookup_keys[]");
    const id = { ghost_plus_monthly: "price_month", ghost_plus_yearly: "price_year" }[lookup];
    return Response.json({ object: "list", data: id ? [{ id, lookup_key: lookup }] : [] });
  }
  if (request.method === "POST" && pathname === "/v1/checkout/sessions")
    return Response.json({
      id: "cs_test_1",
      url: `https://checkout.stripe.com/c/pay/cs_test_1#${form["line_items[0][price]"]}`,
    });
  if (request.method === "POST" && pathname === "/v1/billing_portal/sessions")
    return Response.json({ id: "bps_1", url: "https://billing.stripe.com/p/session/test_1" });
  if (request.method === "GET" && pathname === "/v1/subscriptions")
    return Response.json({
      object: "list",
      data: stripe.subscriptions.get(url.searchParams.get("customer")) ?? [],
    });
  const cancelled = /^\/v1\/subscriptions\/(sub_\w+)$/.exec(pathname);
  if (request.method === "DELETE" && cancelled) {
    for (const list of stripe.subscriptions.values())
      for (const one of list) if (one.id === cancelled[1]) one.status = "canceled";
    return Response.json({ id: cancelled[1], status: "canceled" });
  }
  const charge = /^\/v1\/charges\/(ch_\w+)$/.exec(pathname);
  if (request.method === "GET" && charge)
    return Response.json({ id: charge[1], customer: stripe.charges.get(charge[1]) ?? null });
  const customer = /^\/v1\/customers\/(cus_\w+)$/.exec(pathname);
  if (request.method === "DELETE" && customer) {
    stripe.deleted.push(customer[1]);
    stripe.subscriptions.delete(customer[1]);
    return Response.json({ id: customer[1], deleted: true });
  }
  return Response.json({ error: { message: `no such route ${pathname}` } }, { status: 404 });
}

function options(bindings) {
  return {
    ...convertV4MiniflareOptions({
      modules: [
        { type: "ESModule", path: fileURLToPath(new URL("build/index.js", root)) },
        { type: "CompiledWasm", path: fileURLToPath(new URL("build/index_bg.wasm", root)) },
      ],
      compatibilityDate: "2026-10-26",
      async outboundService(request) {
        const url = new URL(request.url);
        if (url.host === "api.stripe.com") return stripeAnswer(request, url);
        if (url.host === "api.resend.com" && url.pathname === "/emails") {
          const message = await request.json();
          mail.sent.push({ ...message, key: request.headers.get("Authorization") });
          return mail.up
            ? Response.json({ id: "mail_1" })
            : Response.json({ message: "down" }, { status: 503 });
        }
        assert.fail(`the Worker must not reach ${request.url}`);
      },
      d1Databases: { COUNTS: "counts-account-test", SITE: "site-account-test" },
      ratelimits: {
        ADMIN_LIMIT: { namespace_id: "4100", simple: { limit: 150, period: 60 } },
        ACCOUNT_LIMIT: { namespace_id: "4110", simple: { limit: 1000, period: 60 } },
      },
      bindings,
    }),
    cf: false,
    host: "127.0.0.1",
    port: 0,
    telemetry: { enabled: false },
  };
}

/** The schema as D1's exec takes it: one statement a line. */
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

const BINDINGS = {
  ACCOUNTS: "on",
  // The paywall is in the past here, so the free number is the one that will hold after it; the
  // free period before it has a test of its own.
  PAYWALL_FROM: "2026-01-01",
  ACCOUNT_PEPPER: PEPPER,
  PLAN_SIGNING_KEY: SIGNING_KEY,
  PLAN_ENV: "test",
  MAIL_KEY,
  STRIPE_KEY,
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
};

let runtime;
let site;
before(async () => {
  runtime = new Miniflare(options(BINDINGS));
  site = await runtime.getD1Database("SITE");
  await site.exec(statements(await readFile(new URL("site.sql", root), "utf8")));
});
after(async () => runtime?.dispose());

/** A call as the app makes it: JSON, a bearer token, and no Origin. */
const call = (path, { body, token, headers = {}, method, host = SITE, on = runtime } = {}) =>
  on.dispatchFetch(`${host}/api/account/v1/${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** The code the mail service was last asked to send to an address. */
function codeFor(email) {
  const message = mail.sent.findLast((one) => one.to?.[0] === email);
  assert.ok(message, `a code was mailed to ${email}`);
  const code = /^(\d{6}) is your Ghost code$/.exec(message.subject)?.[1];
  assert.ok(code, "the subject carries the code");
  assert.ok(message.text.includes(code));
  return code;
}

/** Signs in an address and answers its session token and account. */
async function signIn(email) {
  assert.equal((await call("start", { body: { email } })).status, 200);
  const answer = await call("verify", { body: { email, code: codeFor(email) } });
  assert.equal(answer.status, 200);
  const body = await answer.json();
  assert.match(body.token, /^[A-Za-z0-9_-]{43}$/);
  return body;
}

/** A webhook as Stripe sends one: the body, signed with the endpoint's secret. */
function webhook(event, { secret = WEBHOOK_SECRET, at = now() } = {}) {
  const body = JSON.stringify(event);
  const signature = createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
  return runtime.dispatchFetch(`${SITE}/api/account/v1/webhook/stripe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Stripe-Signature": `t=${at},v1=${signature}`,
    },
    body,
  });
}

let events = 0;
const event = (type, object) => {
  events += 1;
  return {
    id: `evt_test${events}`,
    object: "event",
    type,
    api_version: "2026-11-18.endive",
    data: { object },
  };
};

const COMPUTER = "A".repeat(22);

/** Checks an entitlement as the relay does (apps/relay/src/plan.ts) and answers its claims. */
function claims(entitlement) {
  const [version, payload, signature] = entitlement.split(".");
  assert.equal(version, "v1");
  const key = createPublicKey(pair.privateKey);
  assert.equal(
    verify(null, Buffer.from(`v1.${payload}`), key, Buffer.from(signature, "base64url")),
    true,
    "the signature is the site's",
  );
  return JSON.parse(Buffer.from(payload, "base64url").toString());
}

test("accounts answer nothing until they are turned on, and nowhere but the site", async () => {
  const off = new Miniflare(options({ ...BINDINGS, ACCOUNTS: "off" }));
  try {
    for (const path of ["start", "me", "webhook/stripe"]) {
      const answer = await call(path, { body: { email: "a@example.com" }, on: off });
      assert.equal(answer.status, 404, path);
    }
    // Nor does a site that sells nothing have a page about a plan: its pages are not there, and
    // say so as any page that is not there does.
    for (const path of ["/plus", "/plus/", "/plus/index.html", "/plus/done", "/plus/done/"]) {
      const answer = await off.dispatchFetch(SITE + path);
      assert.equal(answer.status, 404, path);
      assert.equal(answer.headers.get("cache-control"), "no-store", path);
      const page = await answer.text();
      assert.match(page, /This page does not exist\./, path);
      assert.doesNotMatch(page, /Ghost Plus/, path);
    }
  } finally {
    await off.dispose();
  }
  // With accounts on, the pages Stripe's Checkout comes back to are there.
  for (const [path, words] of [
    ["/plus", /Ghost Plus/],
    ["/plus/done", /Check Settings under Remote access in Ghost for your current plan/],
  ]) {
    const page = await runtime.dispatchFetch(SITE + path);
    assert.equal(page.status, 200, path);
    const html = await page.text();
    assert.match(html, words, path);
    // A return URL alone cannot confirm a charge. Only a signed webhook changes a plan.
    assert.match(html, /Remote access is free for now/, path);
    assert.doesNotMatch(html, /Your payment went through/, path);
  }
  const elsewhere = await call("start", {
    body: { email: "a@example.com" },
    host: "https://o7.codes",
  });
  assert.notEqual(elsewhere.status, 200);
  assert.equal(mail.sent.length, 0);
});

test("a code is mailed to any address, and neither it nor the address is kept", async () => {
  for (const [why, request, status] of [
    ["not an address", { body: { email: "nobody" } }, 400],
    ["two recipients", { body: { email: "a@example.com,b@example.com" } }, 400],
    ["no address", { body: {} }, 400],
    ["a page's request", { body: { email: "a@example.com" }, headers: { Origin: SITE } }, 403],
    [
      "not JSON",
      { body: { email: "a@example.com" }, headers: { "Content-Type": "text/plain" } },
      415,
    ],
    ["a GET", { method: "GET" }, 404],
  ]) {
    const answer = await call("start", request);
    assert.equal(answer.status, status, why);
  }
  assert.equal(mail.sent.length, 0, "nothing was mailed for a refused request");

  const answer = await call("start", { body: { email: "  First@Example.com " } });
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { sent: true, minutes: 10 });
  const [message] = mail.sent;
  assert.deepEqual(message.to, ["first@example.com"]);
  assert.equal(message.key, `Bearer ${MAIL_KEY}`);
  const code = codeFor("first@example.com");
  // The table holds an HMAC of each, under the Worker's pepper.
  const rows = (await site.prepare("SELECT * FROM account_codes").all()).results;
  assert.equal(rows.length, 1);
  const kept = JSON.stringify(rows);
  assert.ok(!kept.includes(code) && !kept.includes("first@example.com"));
  assert.equal(rows[0].code_hash.length, 64);
  // No account exists until the code is typed.
  assert.equal((await site.prepare("SELECT * FROM accounts").all()).results.length, 0);
});

test("the code signs in once; wrong ones run out; three an hour", async () => {
  const email = "first@example.com";
  const code = codeFor(email);
  const wrong = code === "000000" ? "000001" : "000000";
  for (const body of [
    { email, code: wrong },
    { email: "other@example.com", code },
    { email, code: "12345" },
    { email },
  ]) {
    const answer = await call("verify", { body });
    assert.ok([400, 401].includes(answer.status), JSON.stringify(body));
    assert.equal((await answer.json()).token, undefined);
  }
  // The right code still works after one wrong try, with spaces as people type them.
  const answer = await call("verify", {
    body: { email, code: `${code.slice(0, 3)} ${code.slice(3)}` },
  });
  assert.equal(answer.status, 200);
  const signed = await answer.json();
  assert.equal(signed.account.email, email);
  assert.match(signed.account.id, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual([signed.plan, signed.limit, signed.billing.status], ["free", 2, "none"]);
  // The site says when the free number became what it is, and that payments are set up.
  assert.equal(signed.paywallFrom, Date.parse("2026-01-01") / 1000);
  assert.equal(signed.billing.available, true);
  // Used up: the same code opens nothing again.
  assert.equal((await call("verify", { body: { email, code } })).status, 401);
  // The session is kept as a hash.
  const sessions = (await site.prepare("SELECT * FROM account_sessions").all()).results;
  assert.equal(sessions.length, 1);
  assert.ok(!JSON.stringify(sessions).includes(signed.token));

  // Five wrong tries void the codes an address has out, the right one included.
  const tried = "tries@example.com";
  assert.equal((await call("start", { body: { email: tried } })).status, 200);
  const right = codeFor(tried);
  const miss = right === "111111" ? "222222" : "111111";
  for (let attempt = 0; attempt < 5; attempt += 1)
    assert.equal((await call("verify", { body: { email: tried, code: miss } })).status, 401);
  assert.equal((await call("verify", { body: { email: tried, code: right } })).status, 401);

  // Tries are counted before anything is compared, so arriving together buys no extra ones:
  // of twelve requests at once, all with the right code, at most five are compared at all.
  const rush = "rush@example.com";
  assert.equal((await call("start", { body: { email: rush } })).status, 200);
  const rushed = await Promise.all(
    Array.from({ length: 12 }, () =>
      call("verify", { body: { email: rush, code: codeFor(rush) } }),
    ),
  );
  const opened = rushed.filter((one) => one.status === 200).length;
  assert.ok(opened >= 1 && opened <= 5, `${opened} of 12 at once signed in`);
  // Codes asked for together cannot each find room for one more: three are sent, not six.
  const flood = "flood@example.com";
  const asked = await Promise.all(
    Array.from({ length: 6 }, () => call("start", { body: { email: flood } })),
  );
  assert.equal(asked.filter((one) => one.status === 200).length, 3);
  assert.equal(asked.filter((one) => one.status === 429).length, 3);

  // An address is sent three codes an hour, and a code the mail service did not take is not
  // one of them.
  const many = "many@example.com";
  mail.up = false;
  assert.equal((await call("start", { body: { email: many } })).status, 502);
  mail.up = true;
  for (let sent = 0; sent < 3; sent += 1)
    assert.equal((await call("start", { body: { email: many } })).status, 200);
  const fourth = await call("start", { body: { email: many } });
  assert.equal(fourth.status, 429);
  // The newest of the three still signs in.
  assert.equal((await call("verify", { body: { email: many, code: codeFor(many) } })).status, 200);
});

test("a session is needed, and is exactly the token that was given", async () => {
  const { token } = await signIn("session@example.com");
  assert.equal((await call("me", { token })).status, 200);
  for (const [why, request] of [
    ["no token", {}],
    ["a made-up token", { token: "A".repeat(43) }],
    ["a cut token", { token: token.slice(0, 42) }],
    ["a cookie instead", { headers: { Cookie: `session=${token}` } }],
    ["Basic", { headers: { Authorization: `Basic ${token}` } }],
  ]) {
    assert.equal((await call("me", request)).status, 401, why);
    assert.equal((await call("portal", { ...request, body: {} })).status, 401, why);
    assert.equal(
      (await call("entitlement", { ...request, body: { computer: COMPUTER } })).status,
      401,
      why,
    );
  }
  // A page cannot use a token it somehow holds.
  assert.equal((await call("me", { token, headers: { Origin: SITE } })).status, 403);
  // Signing out ends that session and no other.
  const other = await signIn("session@example.com");
  assert.equal((await call("signout", { token, body: {} })).status, 200);
  assert.equal((await call("me", { token })).status, 401);
  assert.equal((await call("me", { token: other.token })).status, 200);
});

test("an entitlement is what the relay checks, for up to five computers", async () => {
  const { token, account } = await signIn("computers@example.com");
  for (const computer of [undefined, "short", `${"A".repeat(21)}!`, "A".repeat(23)])
    assert.equal(
      (await call("entitlement", { token, body: { computer } })).status,
      400,
      String(computer),
    );
  const answer = await call("entitlement", { token, body: { computer: COMPUTER, name: "Desk" } });
  assert.equal(answer.status, 200);
  const body = await answer.json();
  assert.deepEqual([body.plan, body.limit], ["free", 2]);
  const said = claims(body.entitlement);
  assert.deepEqual(
    { ...said, iat: 0, exp: 0 },
    {
      env: "test",
      kid: "k1",
      aid: account.id,
      rid: COMPUTER,
      plan: "free",
      limit: 2,
      // The first entitlement records the plan and limit it says, which raises the version once.
      ver: 2,
      iat: 0,
      exp: 0,
    },
  );
  assert.equal(said.exp - said.iat, 3600);
  assert.ok(Math.abs(said.iat - now()) < 60);
  assert.equal(body.expires, said.exp);
  // The same computer again is the same computer, renamed.
  await call("entitlement", { token, body: { computer: COMPUTER, name: "Desk\u0007top" } });
  const tag = (letter) => letter.repeat(22);
  for (const letter of ["B", "C", "D", "E"])
    assert.equal(
      (await call("entitlement", { token, body: { computer: tag(letter) } })).status,
      200,
    );
  const sixth = await call("entitlement", { token, body: { computer: tag("F") } });
  assert.equal(sixth.status, 409);
  assert.match((await sixth.json()).error, /five computers/);
  const listed = await (await call("me", { token })).json();
  assert.equal(listed.computers.length, 5);
  assert.ok(listed.computers.some((one) => one.rid === COMPUTER && one.name === "Desktop"));
  // Taking one off frees its place.
  const freed = await call("forget", { token, body: { computer: tag("B") } });
  assert.equal((await freed.json()).computers.length, 4);
  assert.equal((await call("entitlement", { token, body: { computer: tag("F") } })).status, 200);
});

test("Checkout opens for an account's own Stripe customer, as Stripe takes it", async () => {
  const { token, account } = await signIn("buyer@example.com");
  for (const interval of [undefined, "week", "monthly"])
    assert.equal((await call("checkout", { token, body: { interval } })).status, 400);
  assert.equal((await call("portal", { token, body: {} })).status, 409);
  stripe.requests.length = 0;
  const answer = await call("checkout", { token, body: { interval: "year" } });
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), {
    url: "https://checkout.stripe.com/c/pay/cs_test_1#price_year",
  });
  const made = stripe.requests.find((one) => one.path === "/v1/customers");
  assert.deepEqual(made.form, {
    email: "buyer@example.com",
    "metadata[ghost_account]": account.id,
  });
  assert.equal(made.idempotency, `ghost-customer-${account.id}`);
  const session = stripe.requests.find((one) => one.path === "/v1/checkout/sessions");
  assert.deepEqual(session.form, {
    mode: "subscription",
    customer: "cus_T1",
    client_reference_id: account.id,
    "line_items[0][price]": "price_year",
    "line_items[0][quantity]": "1",
    success_url: `${SITE}/plus/done`,
    cancel_url: `${SITE}/plus`,
    "subscription_data[metadata][ghost_account]": account.id,
    integration_identifier: "ghost_plus_desktop_qkzvhwtr",
  });
  // Every request names the key and the API version, and none names a payment method.
  for (const request of stripe.requests) {
    assert.equal(request.key, `Bearer ${STRIPE_KEY}`);
    assert.equal(request.version, "2026-11-18.endive");
    assert.ok(!JSON.stringify(request.form).includes("payment_method_types"));
  }
  // A second time: the same customer, not a new one.
  stripe.requests.length = 0;
  assert.equal((await call("checkout", { token, body: { interval: "month" } })).status, 200);
  assert.equal(stripe.requests.filter((one) => one.path === "/v1/customers").length, 0);
  // Stripe down: nothing opens, and the app is told nothing was charged.
  stripe.up = false;
  const down = await call("checkout", { token, body: { interval: "month" } });
  stripe.up = true;
  assert.equal(down.status, 502);
  assert.match((await down.json()).error, /Nothing was charged/);
});

test("only a signed webhook changes a plan, and Stripe's own list decides what it becomes", async () => {
  const { token, account } = await signIn("payer@example.com");
  assert.equal((await call("checkout", { token, body: { interval: "month" } })).status, 200);
  const customer = (
    await site
      .prepare("SELECT stripe_customer FROM accounts WHERE id = ?1")
      .bind(account.id)
      .first()
  ).stripe_customer;
  assert.match(customer, /^cus_T\d+$/);
  const plan = async () => {
    const me = await (await call("me", { token })).json();
    return [me.plan, me.limit, me.billing.status];
  };

  // Not Stripe's: no signature, another secret, an old one, a body changed after signing.
  stripe.subscriptions.set(customer, [subscription(customer, "active")]);
  const created = event("customer.subscription.created", { id: "sub_1", customer });
  const unsigned = await runtime.dispatchFetch(`${SITE}/api/account/v1/webhook/stripe`, {
    method: "POST",
    body: JSON.stringify(created),
  });
  assert.equal(unsigned.status, 400);
  assert.equal((await webhook(created, { secret: made() })).status, 400);
  assert.equal((await webhook(created, { at: now() - 3600 })).status, 400);
  const body = JSON.stringify(created);
  const signature = createHmac("sha256", WEBHOOK_SECRET).update(`${now()}.${body}`).digest("hex");
  const altered = await runtime.dispatchFetch(`${SITE}/api/account/v1/webhook/stripe`, {
    method: "POST",
    headers: { "Stripe-Signature": `t=${now()},v1=${signature}` },
    body: body.replace("sub_1", "sub_2"),
  });
  assert.equal(altered.status, 400);
  assert.deepEqual(await plan(), ["free", 2, "none"], "nothing unsigned changed anything");

  // Stripe's: the customer's subscriptions are read, and the plan is what they say.
  const taken = await webhook(created);
  assert.equal(taken.status, 200);
  assert.deepEqual(await taken.json(), { received: true, handled: true });
  assert.deepEqual(await plan(), ["plus", 25, "active"]);
  const entitled = await (
    await call("entitlement", { token, body: { computer: COMPUTER } })
  ).json();
  const said = claims(entitled.entitlement);
  assert.deepEqual([said.plan, said.limit, said.ver], ["plus", 25, 2]);
  // Paying twice is refused, and the portal now opens.
  assert.equal((await call("checkout", { token, body: { interval: "year" } })).status, 409);
  const portal = await call("portal", { token, body: {} });
  assert.deepEqual(await portal.json(), { url: "https://billing.stripe.com/p/session/test_1" });

  // The same event again is not acted on twice.
  stripe.requests.length = 0;
  assert.deepEqual(await (await webhook(created)).json(), { received: true, handled: false });
  assert.equal(stripe.requests.length, 0);
  // An event's own words are not believed: this one claims a cancellation Stripe does not list.
  const lie = event("customer.subscription.deleted", { id: "sub_1", customer, status: "canceled" });
  assert.equal((await webhook(lie)).status, 200);
  assert.deepEqual(await plan(), ["plus", 25, "active"]);
  // An event this site does not act on, and one for a customer it does not know: taken, unused.
  for (const other of [
    event("customer.created", { id: "cus_x" }),
    event("invoice.paid", { id: "in_1", customer: "cus_stranger" }),
  ])
    assert.deepEqual(await (await webhook(other)).json(), { received: true, handled: false });

  // A payment fails: Stripe retries, and the limit holds for now, with the day it ends.
  stripe.subscriptions.set(customer, [subscription(customer, "past_due")]);
  await webhook(event("invoice.payment_failed", { id: "in_2", customer }));
  const failing = await (await call("me", { token })).json();
  assert.deepEqual([failing.plan, failing.billing.status], ["plus", "past_due"]);
  assert.ok(Math.abs(failing.billing.graceEnds - (now() + 7 * 86400)) < 120);
  // A week later Stripe has said nothing new, and the limit drops by time alone. The next
  // entitlement says so with a higher version, so the one signed during the week is older.
  const during = claims(
    (await (await call("entitlement", { token, body: { computer: COMPUTER } })).json()).entitlement,
  );
  assert.deepEqual([during.plan, during.ver], ["plus", said.ver]);
  await site
    .prepare("UPDATE accounts SET past_due_since = ?2 WHERE id = ?1")
    .bind(account.id, now() - 7 * 86400 - 60)
    .run();
  const lapsed = claims(
    (await (await call("entitlement", { token, body: { computer: COMPUTER } })).json()).entitlement,
  );
  assert.deepEqual([lapsed.plan, lapsed.limit], ["free", 2]);
  assert.ok(lapsed.ver > during.ver, "the version rose though Stripe said nothing");
  // Paid again.
  stripe.subscriptions.set(customer, [subscription(customer, "active")]);
  await webhook(event("invoice.paid", { id: "in_3", customer }));
  assert.deepEqual(await plan(), ["plus", 25, "active"]);
  const repaid = claims(
    (await (await call("entitlement", { token, body: { computer: COMPUTER } })).json()).entitlement,
  );
  assert.deepEqual([repaid.plan, repaid.limit], ["plus", 25]);
  assert.ok(repaid.ver > lapsed.ver);

  // Stripe cannot be reached while a webhook is handled: Stripe is asked to send it again, and
  // the retry is acted on.
  stripe.subscriptions.set(customer, [
    subscription(customer, "active", { cancel_at_period_end: true }),
  ]);
  const ending = event("customer.subscription.updated", { id: "sub_1", customer });
  stripe.up = false;
  assert.equal((await webhook(ending)).status, 503);
  stripe.up = true;
  assert.deepEqual(await (await webhook(ending)).json(), { received: true, handled: true });
  const cancelling = await (await call("me", { token })).json();
  assert.equal(cancelling.plan, "plus", "cancelled in the portal runs to the period's end");
  assert.ok(cancelling.billing.cancelAt > now());

  // A dispute names only a charge. Its customer is looked up, the subscription is cancelled at
  // Stripe, and the plan ends at once.
  stripe.charges.set("ch_disputed", customer);
  stripe.requests.length = 0;
  const dispute = event("charge.dispute.created", { id: "du_1", charge: "ch_disputed" });
  assert.deepEqual(await (await webhook(dispute)).json(), { received: true, handled: true });
  assert.ok(
    stripe.requests.some(
      (one) => one.method === "DELETE" && one.path.startsWith("/v1/subscriptions/"),
    ),
    "the subscription was cancelled at Stripe",
  );
  assert.deepEqual(await plan(), ["free", 2, "canceled"]);
  const after = claims(
    (await (await call("entitlement", { token, body: { computer: COMPUTER } })).json()).entitlement,
  );
  assert.deepEqual([after.plan, after.limit], ["free", 2]);
  assert.ok(after.ver > repaid.ver, "an entitlement from before the change is older");
  // A part refund leaves a plan alone; a full one ends it.
  stripe.subscriptions.set(customer, [subscription(customer, "active")]);
  await webhook(event("charge.refunded", { id: "ch_1", customer, refunded: false }));
  assert.deepEqual(await plan(), ["plus", 25, "active"]);
  await webhook(event("charge.refunded", { id: "ch_1", customer, refunded: true }));
  assert.deepEqual(await plan(), ["free", 2, "canceled"]);
});

test("deleting an account takes a fresh code, ends the subscription and removes every row", async () => {
  const email = "leaving@example.com";
  const { token, account } = await signIn(email);
  await call("checkout", { token, body: { interval: "month" } });
  await call("entitlement", { token, body: { computer: COMPUTER } });
  const customer = (
    await site
      .prepare("SELECT stripe_customer FROM accounts WHERE id = ?1")
      .bind(account.id)
      .first()
  ).stripe_customer;
  // The session alone is not enough, and neither is a wrong code.
  assert.equal((await call("delete", { token, body: {} })).status, 400);
  assert.equal((await call("start", { body: { email } })).status, 200);
  const code = codeFor(email);
  const wrong = code === "000000" ? "000001" : "000000";
  assert.equal((await call("delete", { token, body: { code: wrong } })).status, 401);
  // Stripe cannot be reached: nothing is deleted.
  stripe.up = false;
  assert.equal((await call("delete", { token, body: { code } })).status, 502);
  stripe.up = true;
  assert.equal((await call("me", { token })).status, 200);
  // The code was used by the try that reached Stripe's door, so a new one is asked for.
  assert.equal((await call("start", { body: { email } })).status, 200);
  const gone = await call("delete", { token, body: { code: codeFor(email) } });
  assert.equal(gone.status, 200);
  assert.deepEqual(await gone.json(), { deleted: true });
  assert.ok(stripe.deleted.includes(customer));
  assert.equal((await call("me", { token })).status, 401);
  for (const table of ["accounts", "account_sessions", "account_computers"]) {
    const column = table === "accounts" ? "id" : "account_id";
    const left = await site
      .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?1`)
      .bind(account.id)
      .first();
    assert.equal(left.n, 0, table);
  }
  // The address can open a new account, which is a new one.
  const again = await signIn(email);
  assert.notEqual(again.account.id, account.id);
  assert.deepEqual([again.plan, again.billing.canManage], ["free", false]);
});

test("before the paywall a free account holds the Plus number, and payments can be off", async () => {
  // No date given, and no Stripe key: accounts work, the free account is generous, and the
  // site says there is nothing to buy.
  const { PAYWALL_FROM: _paywall, STRIPE_KEY: _stripe, ...rest } = BINDINGS;
  for (const [label, bindings] of [
    ["no date", rest],
    ["a date to come", { ...rest, PAYWALL_FROM: "2099-01-01" }],
  ]) {
    const free = new Miniflare(options(bindings));
    try {
      const db = await free.getD1Database("SITE");
      await db.exec(statements(await readFile(new URL("site.sql", root), "utf8")));
      const email = `free-${label.replace(/ /g, "-")}@example.com`;
      assert.equal((await call("start", { body: { email }, on: free })).status, 200, label);
      const signed = await (
        await call("verify", { body: { email, code: codeFor(email) }, on: free })
      ).json();
      assert.deepEqual([signed.plan, signed.limit, signed.freeLimit], ["free", 25, 2], label);
      assert.equal(signed.billing.available, false, label);
      const entitled = await (
        await call("entitlement", { token: signed.token, body: { computer: COMPUTER }, on: free })
      ).json();
      assert.deepEqual([entitled.plan, entitled.limit], ["free", 25], label);
      assert.equal(claims(entitled.entitlement).limit, 25, label);
      // Nothing to buy: Checkout says so instead of opening.
      const checkout = await call("checkout", {
        token: signed.token,
        body: { interval: "month" },
        on: free,
      });
      assert.equal(checkout.status, 503, label);
    } finally {
      await free.dispose();
    }
  }
});
