// Plans in the Workers runtime: entitlements, an account's slots, and what is paused over them.
// Real Durable Objects and sockets, no network. The website that signs entitlements is played
// here with a key made for the run.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const ORIGIN = "https://auracode.test";
const BASE = `${ORIGIN}/api/remote/v1`;
const id = (bytes) => randomBytes(bytes).toString("base64url");
const idOf = (key) =>
  createHash("sha256")
    .update("auracode remote v1 host id")
    .update(Buffer.from(key, "base64url"))
    .digest()
    .subarray(0, 16)
    .toString("base64url");
const hash = (text) => createHash("sha256").update(text).digest("base64url");
/** How an entitlement names a computer (`roomTag` in src/plan.ts). */
const tagOf = (hostId) =>
  createHash("sha256").update(`ghost plan v1 room ${hostId}`).digest("base64url").slice(0, 22);

/** The website's signing key for this run, and one the relay was never told about. */
const site = generateKeyPairSync("ed25519");
const stranger = generateKeyPairSync("ed25519");
const publicKey = (pair) => pair.publicKey.export({ format: "jwk" }).x;
const KEY_ID = "k1";
const now = () => Math.floor(Date.now() / 1000);

/** An entitlement as the website signs one: `v1.<payload>.<signature>`. */
function entitlement(hostId, claims = {}, signer = site) {
  const payload = Buffer.from(
    JSON.stringify({
      env: "test",
      kid: KEY_ID,
      aid: "account-0000000000000001",
      rid: tagOf(hostId),
      plan: "free",
      limit: 3,
      ver: 1,
      iat: now(),
      exp: now() + 3600,
      ...claims,
    }),
  ).toString("base64url");
  const signature = sign(null, Buffer.from(`v1.${payload}`), signer.privateKey).toString(
    "base64url",
  );
  return `v1.${payload}.${signature}`;
}

async function built() {
  return [
    {
      type: "ESModule",
      path: "index.js",
      contents: await readFile(
        fileURLToPath(new URL("../build/index.js", import.meta.url)),
        "utf8",
      ),
    },
  ];
}

/** A relay that counts connections: it has the website's public key. */
async function relayWith(bindings = {}, options = {}) {
  const relay = new Miniflare(
    convertV4MiniflareOptions({
      ...options,
      modules: await built(),
      compatibilityDate: "2026-10-26",
      durableObjects: {
        ROOMS: { className: "Room", useSQLite: true },
        APNS: { className: "Apns", useSQLite: true },
        ACCOUNTS: { className: "Account", useSQLite: true },
      },
      bindings: {
        APP_ORIGIN: ORIGIN,
        APNS_TOPIC: "dev.onghost.mobile",
        APNS_KEY_ID: "",
        APNS_TEAM_ID: "",
        PLAN_ENV: "test",
        PLAN_KEYS: `${KEY_ID}:${publicKey(site)}`,
        ...bindings,
      },
    }),
  );
  await relay.ready;
  return relay;
}

let runtime;
/** The same relay once an account is required of every computer. */
let required;

before(async () => {
  runtime = await relayWith();
  required = await relayWith({ ENFORCE_FROM: "2020-01-01" });
});

after(async () => {
  await runtime?.dispose();
  await required?.dispose();
});

/** A socket with its messages queued, so a test reads them in order. */
function reader(socket) {
  const queue = [];
  const waiting = [];
  const push = (item) => {
    const next = waiting.shift();
    if (next) next(item);
    else queue.push(item);
  };
  socket.addEventListener("message", (event) => push({ data: event.data }));
  socket.addEventListener("close", (event) => {
    push({ closed: { code: event.code } });
    try {
      socket.close(event.code, "closing");
    } catch {
      // Already closed from this side.
    }
  });
  socket.accept();
  const next = () => {
    const late = new Error("no message within 3s");
    return new Promise((resolve, reject) => {
      const item = queue.shift();
      if (item) return resolve(item);
      const timer = setTimeout(() => reject(late), 3000);
      waiting.push((value) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  };
  return {
    send: (text) => socket.send(text),
    close: (code = 1000) => socket.close(code, "done"),
    async message() {
      const item = await next();
      assert.ok("data" in item, `socket closed (${item.closed?.code}) instead of a message`);
      return item.data;
    },
    /** The next message that starts with `kind`, as parsed JSON after the letter. */
    async said(kind) {
      for (;;) {
        const text = await this.message();
        if (text.startsWith(kind)) return JSON.parse(text.slice(kind.length));
      }
    },
    async closing() {
      for (;;) {
        const item = await next();
        if (item.closed) return item.closed.code;
      }
    },
    async quiet(ms = 150) {
      await new Promise((resolve) => setTimeout(resolve, ms));
      assert.deepEqual(queue, [], "unexpected messages");
    },
  };
}

const upgrade = (path, headers, on) =>
  on.dispatchFetch(`${BASE}/${path}`, { headers: { Upgrade: "websocket", ...headers } });

/** A computer's socket, with the entitlement it shows when it has one. Its `f` is read here. */
async function host(hostId, key, plan, on = runtime) {
  const response = await upgrade(
    `host/${hostId}`,
    { Authorization: `Bearer ${key}`, ...(plan ? { "Ghost-Plan": plan } : {}) },
    on,
  );
  assert.equal(response.status, 101);
  const desk = reader(response.webSocket);
  assert.equal(await desk.message(), 'f{"plan":1}');
  return desk;
}

/** A browser's socket and the id the computer knows it by. */
async function browser(hostId, desk, on = runtime) {
  const response = await upgrade(`client/${hostId}`, { Origin: ORIGIN }, on);
  assert.equal(response.status, 101);
  const page = reader(response.webSocket);
  assert.equal(await page.message(), "h1");
  const opened = await desk.message();
  assert.match(opened, /^o[A-Za-z0-9_-]{16}$/);
  return { page, cid: opened.slice(1) };
}

const call = (hostId, link, body, on = runtime) =>
  on.dispatchFetch(`${BASE}/mcp/${hostId}/${link.id}.${link.token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const toolCall = (name = "list_chats") => ({
  jsonrpc: "2.0",
  id: 7,
  method: "tools/call",
  params: { name, arguments: {} },
});
const link = () => ({ id: id(8), token: id(32) });
const links = (...all) =>
  `l${JSON.stringify(all.map((one) => ({ id: one.id, hash: hash(one.token), full: false, v: 1, hook: one.hook === true })))}`;
const slots = (list, free, was) =>
  `s${JSON.stringify({ slots: list, ...(free ? { free } : {}), ...(was ? { was } : {}) })}`;
/** A socket the relay ended for its plan says why, then that it is over. */
async function ended(page, why) {
  assert.equal(await page.message(), `n${why}`);
  assert.equal(await page.message(), "x");
}
/** A new computer: its key and its id. */
const computer = () => {
  const key = id(32);
  return { key, hostId: idOf(key) };
};
const account = () => `account-${id(12)}`;

test("health says whether connections are counted, and whether an account is required", async () => {
  const counted = await (await runtime.dispatchFetch(`${BASE}/health`)).json();
  assert.equal(counted.plans, true);
  assert.equal(counted.enforcing, false);
  const needed = await (await required.dispatchFetch(`${BASE}/health`)).json();
  assert.equal(needed.plans, true);
  assert.equal(needed.enforcing, true);
});

test("a computer that shows no entitlement is served as before, until one is required", async () => {
  const { key, hostId } = computer();
  const desk = await host(hostId, key);
  // Its browsers are accepted as they always were, with no slot named.
  const { page, cid } = await browser(hostId, desk);
  desk.send(`a${cid}`);
  desk.send(`m${cid} sealed`);
  assert.equal(await page.message(), "msealed");
  // Its bot links are served.
  const bot = link();
  desk.send(links(bot));
  await desk.quiet(100);
  const answered = call(hostId, bot, toolCall());
  const asked = await desk.said("b");
  assert.equal(asked.tool, "list_chats");
  desk.send(`b${JSON.stringify({ rid: asked.rid, text: "No chats.", error: false })}`);
  assert.equal((await (await answered).json()).result.isError, false);
  // It has nothing to claim with.
  desk.send(slots(["d:one"]));
  assert.deepEqual(await desk.said("s"), { error: "no_entitlement" });
});

test("an entitlement that does not check out counts for nothing", async () => {
  const { key, hostId } = computer();
  const other = computer();
  const refused = {
    "signed by a key the relay was never given": entitlement(hostId, {}, stranger),
    "made for another deployment": entitlement(hostId, { env: "production" }),
    "under a key id the relay does not know": entitlement(hostId, { kid: "k9" }),
    "made for another computer": entitlement(other.hostId),
    "past its end by more than the grace": entitlement(hostId, { exp: now() - 73 * 3600 }),
    "with a limit that is no count": entitlement(hostId, { limit: -1 }),
    "with a limit that is not whole": entitlement(hostId, { limit: 2.5 }),
    "with no account": entitlement(hostId, { aid: "" }),
    "changed after it was signed": entitlement(hostId).replace(/\.[^.]+$/, `.${id(64)}`),
    "not a token": "v1.e30",
    empty: "",
  };
  for (const [why, plan] of Object.entries(refused)) {
    // Where an account is required, the computer is turned away before any room wakes.
    const turned = await upgrade(
      `host/${hostId}`,
      { Authorization: `Bearer ${key}`, ...(plan ? { "Ghost-Plan": plan } : {}) },
      required,
    );
    // The status is the answer here: its body says "account_required", which the app reads.
    assert.equal(turned.status, 426, why);
  }
  // Where none is required yet it connects, uncounted, and a bad one sent later changes nothing.
  const desk = await host(hostId, key, refused["made for another deployment"]);
  desk.send(slots(["d:one"]));
  assert.deepEqual(await desk.said("s"), { error: "no_entitlement" });
  desk.send(`e${refused["signed by a key the relay was never given"]}`);
  assert.deepEqual(await desk.said("s"), { error: "entitlement" });
  // One a little past its end still counts: the website may be down, and the person paid.
  const late = await upgrade(
    `host/${hostId}`,
    { Authorization: `Bearer ${key}`, "Ghost-Plan": entitlement(hostId, { exp: now() - 3600 }) },
    required,
  );
  assert.equal(late.status, 101);
  reader(late.webSocket).close();
  // The wrong key for the id is still the first refusal, whatever entitlement comes with it.
  const taken = await upgrade(
    `host/${hostId}`,
    { Authorization: `Bearer ${id(32)}`, "Ghost-Plan": entitlement(hostId) },
    required,
  );
  assert.equal(taken.status, 401);
});

test("an account is granted its limit of connections, in the order the computer lists them", async () => {
  const { key, hostId } = computer();
  const aid = account();
  const desk = await host(hostId, key, entitlement(hostId, { aid }));
  const served = link();
  const over = link();
  const hook = { ...link(), hook: true };
  desk.send(links(served, over, hook));
  desk.send(slots(["d:phone", "d:laptop", `b:${served.id}`, `b:${over.id}`, `b:${hook.id}`]));
  const claim = await desk.said("s");
  assert.equal(claim.plan, "free");
  assert.equal(claim.limit, 3);
  assert.equal(claim.used, 3);
  assert.deepEqual(claim.allowed, ["d:phone", "d:laptop", `b:${served.id}`]);
  assert.deepEqual(claim.over, [`b:${over.id}`, `b:${hook.id}`]);
  assert.deepEqual(claim.others, []);
  assert.equal(claim.stale, false);

  // A granted link's call reaches the computer.
  const answered = call(hostId, served, toolCall());
  const asked = await desk.said("b");
  desk.send(`b${JSON.stringify({ rid: asked.rid, text: "No chats.", error: false })}`);
  assert.equal((await (await answered).json()).result.content[0].text, "No chats.");

  // A link over the limit still says what it is, and is told why nothing is done.
  const hello = await call(hostId, over, { jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(hello.status, 200);
  assert.equal((await hello.json()).result.serverInfo.name, "ghost");
  const listed = await call(hostId, over, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.ok((await listed.json()).result.tools.length > 0);
  const paused = await (await call(hostId, over, toolCall())).json();
  assert.equal(paused.result.isError, true);
  assert.match(paused.result.content[0].text, /^Nothing was done: this link is paused\./);
  assert.match(paused.result.content[0].text, /allows 3 connections at once/);
  // An automation over the limit starts nothing: 409, with why.
  const fired = await runtime.dispatchFetch(`${BASE}/hook/${hostId}/${hook.id}.${hook.token}`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(fired.status, 409);
  assert.match((await fired.json()).text, /this link is paused/);
  // Neither reached the computer.
  await desk.quiet(150);

  // Removing a connection frees its slot at once: the next in the list takes it.
  desk.send(slots(["d:phone", `b:${served.id}`, `b:${over.id}`, `b:${hook.id}`]));
  const again = await desk.said("s");
  assert.deepEqual(again.allowed, ["d:phone", `b:${served.id}`, `b:${over.id}`]);
  assert.deepEqual(again.over, [`b:${hook.id}`]);
  const now = call(hostId, over, toolCall());
  const reached = await desk.said("b");
  desk.send(`b${JSON.stringify({ rid: reached.rid, text: "No chats.", error: false })}`);
  assert.equal((await (await now).json()).result.isError, false);
});

test("a browser is served only as a device the account granted", async () => {
  const { key, hostId } = computer();
  const desk = await host(hostId, key, entitlement(hostId, { aid: account(), limit: 1 }));
  desk.send(slots(["d:phone", "d:tablet"]));
  assert.deepEqual((await desk.said("s")).allowed, ["d:phone"]);

  // The granted device's socket is accepted and carries its sealed traffic.
  const phone = await browser(hostId, desk);
  desk.send(`a${phone.cid} d:phone`);
  desk.send(`m${phone.cid} sealed`);
  assert.equal(await phone.page.message(), "msealed");

  // A device over the limit, one the computer never listed, and no name at all: each ends.
  for (const named of [" d:tablet", " d:stranger", "", " b:not-a-socket", " nonsense"]) {
    const { page, cid } = await browser(hostId, desk);
    desk.send(`a${cid}${named}`);
    await ended(page, "paused");
    assert.equal(await desk.message(), `c${cid}`, named);
  }
  // The granted one was not disturbed.
  desk.send(`m${phone.cid} still`);
  assert.equal(await phone.page.message(), "mstill");

  // When its slot goes, its socket ends: it is told, not left on a line nobody answers.
  desk.send(slots(["d:tablet", "d:phone"]));
  await ended(phone.page, "paused");
  // The computer hears which socket went, and how its list fared.
  const heard = [await desk.message(), await desk.message()].sort();
  assert.equal(heard[0], `c${phone.cid}`);
  assert.deepEqual(JSON.parse(heard[1].slice(1)).allowed, ["d:tablet"]);
});

test("a pairing link holds a slot, which the device it becomes takes over", async () => {
  const { key, hostId } = computer();
  const desk = await host(hostId, key, entitlement(hostId, { aid: account(), limit: 3 }));
  desk.send(slots(["d:phone", "p:link"]));
  assert.deepEqual((await desk.said("s")).allowed, ["d:phone", "p:link"]);
  const { page, cid } = await browser(hostId, desk);
  desk.send(`a${cid} p:link`);
  desk.send(`m${cid} paired`);
  assert.equal(await page.message(), "mpaired");
  // Paired: the computer lists the new device in the link's place and says which link it was,
  // so the socket the link was opened on is the device's from here on.
  desk.send(slots(["d:phone", "d:new"], undefined, { "p:link": "d:new" }));
  assert.deepEqual((await desk.said("s")).allowed, ["d:phone", "d:new"]);
  desk.send(`m${cid} carries-on`);
  assert.equal(await page.message(), "mcarries-on");
  await desk.quiet(100);
  // A list that drops a link without saying what it became ends the link's socket.
  desk.send(slots(["d:phone", "d:new", "p:other"]));
  await desk.said("s");
  const other = await browser(hostId, desk);
  desk.send(`a${other.cid} p:other`);
  await desk.quiet(100);
  desk.send(slots(["d:phone", "d:new"]));
  await ended(other.page, "paused");
  assert.equal(await desk.message(), `c${other.cid}`);
  await desk.said("s");
  // Only a pairing link can be said to have become a device: nothing else is carried over.
  desk.send(slots(["d:phone"], undefined, { "d:new": "d:phone" }));
  await ended(page, "paused");
  assert.equal(await desk.message(), `c${cid}`);
  await desk.said("s");
  // With no slot free there is no pairing: a third link is over, so its socket is not served.
  desk.send(slots(["d:phone", "d:new", "d:third", "p:another"]));
  assert.deepEqual((await desk.said("s")).over, ["p:another"]);
  const late = await browser(hostId, desk);
  desk.send(`a${late.cid} p:another`);
  await ended(late.page, "paused");
});

test("one device is served two sockets and no more", async () => {
  const { key, hostId } = computer();
  const desk = await host(hostId, key, entitlement(hostId, { aid: account() }));
  desk.send(slots(["d:phone"]));
  await desk.said("s");
  const first = await browser(hostId, desk);
  desk.send(`a${first.cid} d:phone`);
  // Opened a moment apart, so which is oldest is not in doubt.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const second = await browser(hostId, desk);
  desk.send(`a${second.cid} d:phone`);
  await desk.quiet(100);
  await new Promise((resolve) => setTimeout(resolve, 10));
  // A third takes the oldest one's place, whoever holds the key.
  const third = await browser(hostId, desk);
  desk.send(`a${third.cid} d:phone`);
  await ended(first.page, "replaced");
  assert.equal(await desk.message(), `c${first.cid}`);
  desk.send(`m${second.cid} two`);
  desk.send(`m${third.cid} three`);
  assert.equal(await second.page.message(), "mtwo");
  assert.equal(await third.page.message(), "mthree");
});

test("the limit is the account's, over every computer signed in to it", async () => {
  const aid = account();
  const home = computer();
  const work = computer();
  const homeDesk = await host(home.hostId, home.key, entitlement(home.hostId, { aid }));
  const workDesk = await host(work.hostId, work.key, entitlement(work.hostId, { aid }));
  homeDesk.send(slots(["d:a", "d:b"]));
  assert.equal((await homeDesk.said("s")).used, 2);
  // The second computer takes what is left, and is told who holds the rest.
  workDesk.send(slots(["d:c", "d:d", "d:e"]));
  const second = await workDesk.said("s");
  assert.deepEqual(second.allowed, ["d:c"]);
  assert.deepEqual(second.over, ["d:d", "d:e"]);
  assert.equal(second.used, 3);
  assert.equal(second.others.length, 1);
  assert.equal(second.others[0].rid, tagOf(home.hostId));
  assert.equal(second.others[0].used, 2);
  // The first drops one: the slot is free for the other, which claims it with its next list.
  homeDesk.send(slots(["d:a"]));
  assert.equal((await homeDesk.said("s")).used, 2);
  workDesk.send(slots(["d:c", "d:d", "d:e"]));
  assert.deepEqual((await workDesk.said("s")).allowed, ["d:c", "d:d"]);

  // Two computers reaching for the last slot at the same moment: one gets it.
  const racing = account();
  const one = computer();
  const two = computer();
  const oneDesk = await host(one.hostId, one.key, entitlement(one.hostId, { aid: racing }));
  const twoDesk = await host(two.hostId, two.key, entitlement(two.hostId, { aid: racing }));
  oneDesk.send(slots(["d:1", "d:2", "d:3"]));
  twoDesk.send(slots(["d:4", "d:5", "d:6"]));
  const [a, b] = await Promise.all([oneDesk.said("s"), twoDesk.said("s")]);
  assert.equal(a.allowed.length + b.allowed.length, 3);

  // Another account is its own count.
  const elsewhere = computer();
  const elseDesk = await host(
    elsewhere.hostId,
    elsewhere.key,
    entitlement(elsewhere.hostId, { aid: account() }),
  );
  elseDesk.send(slots(["d:x", "d:y", "d:z"]));
  assert.equal((await elseDesk.said("s")).allowed.length, 3);
});

test("a reinstalled Ghost can free what its old self still holds", async () => {
  const aid = account();
  const old = computer();
  const oldDesk = await host(old.hostId, old.key, entitlement(old.hostId, { aid }));
  oldDesk.send(slots(["d:a", "d:b", "d:c"]));
  assert.equal((await oldDesk.said("s")).used, 3);
  oldDesk.close();
  await oldDesk.closing();
  // The same computer after a reinstall: a new key, so a new id, and nothing left to claim.
  const fresh = computer();
  const desk = await host(fresh.hostId, fresh.key, entitlement(fresh.hostId, { aid }));
  desk.send(slots(["d:new"]));
  const stuck = await desk.said("s");
  assert.deepEqual(stuck.over, ["d:new"]);
  assert.equal(stuck.others[0].rid, tagOf(old.hostId));
  // "Free them": the old computer's slots go, and this one's list fits.
  desk.send(slots(["d:new"], [tagOf(old.hostId)]));
  const freed = await desk.said("s");
  assert.deepEqual(freed.allowed, ["d:new"]);
  assert.deepEqual(freed.others, []);
  // Only a computer of the same account can free them: another account's tag names nothing.
  const outsider = computer();
  const outDesk = await host(
    outsider.hostId,
    outsider.key,
    entitlement(outsider.hostId, { aid: account() }),
  );
  outDesk.send(slots(["d:x"], [tagOf(fresh.hostId)]));
  await outDesk.said("s");
  desk.send(slots(["d:new"]));
  assert.deepEqual((await desk.said("s")).allowed, ["d:new"]);
});

test("a change of plan reaches the connections at once, and an old entitlement cannot undo it", async () => {
  const { key, hostId } = computer();
  const aid = account();
  const plus = entitlement(hostId, { aid, plan: "plus", limit: 25, ver: 1 });
  const desk = await host(hostId, key, plus);
  desk.send(slots(["d:a", "d:b", "d:c", "d:d", "d:e"]));
  assert.equal((await desk.said("s")).allowed.length, 5);
  const kept = await browser(hostId, desk);
  desk.send(`a${kept.cid} d:a`);
  const extra = await browser(hostId, desk);
  desk.send(`a${extra.cid} d:e`);
  await desk.quiet(100);

  // The subscription ended: the website's next entitlement says 3. The relay claims the list it
  // already has by itself, so a copy that never sends its list again keeps nothing extra.
  desk.send(`e${entitlement(hostId, { aid, plan: "free", limit: 3, ver: 2 })}`);
  await ended(extra.page, "paused");
  const heard = [await desk.message(), await desk.message()].sort();
  assert.equal(heard[0], `c${extra.cid}`);
  const down = JSON.parse(heard[1].slice(1));
  assert.equal(down.plan, "free");
  assert.equal(down.limit, 3);
  assert.deepEqual(down.allowed, ["d:a", "d:b", "d:c"]);
  assert.deepEqual(down.over, ["d:d", "d:e"]);
  desk.send(`m${kept.cid} still`);
  assert.equal(await kept.page.message(), "mstill");

  // Showing the old entitlement again, which is still within its hour, changes nothing: the
  // account has seen a newer one.
  desk.send(`e${plus}`);
  const replayed = await desk.said("s");
  assert.equal(replayed.stale, true);
  assert.equal(replayed.limit, 3);
  assert.deepEqual(replayed.allowed, ["d:a", "d:b", "d:c"]);
  // And on a new socket.
  desk.close();
  await desk.closing();
  const back = await host(hostId, key, plus);
  back.send(slots(["d:a", "d:b", "d:c", "d:d", "d:e"]));
  const still = await back.said("s");
  assert.equal(still.stale, true);
  assert.deepEqual(still.over, ["d:d", "d:e"]);
  // Upgrading again is a newer entitlement, and everything resumes.
  back.send(`e${entitlement(hostId, { aid, plan: "plus", limit: 25, ver: 3 })}`);
  assert.equal((await back.said("s")).allowed.length, 5);
});

test("signing in to another account moves the computer's connections to it", async () => {
  const { key, hostId } = computer();
  const first = account();
  const second = account();
  const desk = await host(hostId, key, entitlement(hostId, { aid: first }));
  desk.send(slots(["d:a", "d:b", "d:c"]));
  assert.equal((await desk.said("s")).used, 3);
  // The other account starts from nothing granted, until the computer sends its list.
  desk.send(`e${entitlement(hostId, { aid: second, limit: 2 })}`);
  await desk.quiet(100);
  const page = await browser(hostId, desk);
  desk.send(`a${page.cid} d:a`);
  await ended(page.page, "paused");
  assert.equal(await desk.message(), `c${page.cid}`);
  desk.send(slots(["d:a", "d:b", "d:c"]));
  const moved = await desk.said("s");
  assert.deepEqual(moved.allowed, ["d:a", "d:b"]);
  // What it held in the first account is free there for that account's other computers.
  const other = computer();
  const otherDesk = await host(other.hostId, other.key, entitlement(other.hostId, { aid: first }));
  otherDesk.send(slots(["d:x", "d:y", "d:z"]));
  assert.equal((await otherDesk.said("s")).allowed.length, 3);
});

test("once an account is required, a computer whose entitlement lapsed has its links paused", async () => {
  // No grace here, so an entitlement that ends in a moment has lapsed after it.
  const strict = await relayWith({ ENFORCE_FROM: "2020-01-01", PLAN_GRACE_MS: "0" });
  try {
    const { key, hostId } = computer();
    const desk = await host(
      hostId,
      key,
      entitlement(hostId, { aid: account(), exp: now() + 1 }),
      strict,
    );
    const bot = link();
    desk.send(links(bot));
    desk.send(slots([`b:${bot.id}`, "d:phone"]));
    assert.equal((await desk.said("s")).allowed.length, 2);
    await new Promise((resolve) => setTimeout(resolve, 2100));
    // The computer stopped asking the website for a new one: nothing of its is served.
    const paused = await (await call(hostId, bot, toolCall(), strict)).json();
    assert.equal(paused.result.isError, true);
    assert.match(paused.result.content[0].text, /Ghost account is signed out/);
    const { page, cid } = await browser(hostId, desk, strict);
    desk.send(`a${cid} d:phone`);
    await ended(page, "signed_out");
    assert.equal(await desk.message(), `c${cid}`);
    // A new entitlement, and it is all back.
    desk.send(`e${entitlement(hostId, { aid: account() })}`);
    desk.send(slots([`b:${bot.id}`, "d:phone"]));
    assert.equal((await desk.said("s")).allowed.length, 2);
    const answered = call(hostId, bot, toolCall(), strict);
    const asked = await desk.said("b");
    desk.send(`b${JSON.stringify({ rid: asked.rid, text: "No chats.", error: false })}`);
    assert.equal((await (await answered).json()).result.isError, false);
  } finally {
    await strict.dispose();
  }
});

test("a room that starts again, as after it slept, still knows what it is granted", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ghost-relay-plan-"));
  const { key, hostId } = computer();
  const aid = account();
  const served = link();
  const over = link();
  const run = async (work) => {
    const relay = await relayWith({}, { resourcePersistencePath: folder });
    try {
      await work(relay);
    } finally {
      await relay.dispose();
    }
  };
  try {
    await run(async (relay) => {
      const desk = await host(hostId, key, entitlement(hostId, { aid, limit: 1 }), relay);
      desk.send(links(served, over));
      desk.send(slots([`b:${served.id}`, `b:${over.id}`]));
      assert.deepEqual((await desk.said("s")).over, [`b:${over.id}`]);
      desk.close();
      await desk.closing();
    });
    await run(async (relay) => {
      // The computer is away. What the room and the account stored still decides.
      const paused = await (await call(hostId, over, toolCall(), relay)).json();
      assert.match(paused.result.content[0].text, /this link is paused/);
      const away = await (await call(hostId, served, toolCall(), relay)).json();
      assert.match(away.result.content[0].text, /the computer is not reachable/);
      // And the account still counts the slot, for a second computer of it.
      const other = computer();
      const desk = await host(
        other.hostId,
        other.key,
        entitlement(other.hostId, { aid, limit: 1 }),
        relay,
      );
      desk.send(slots(["d:a"]));
      assert.deepEqual((await desk.said("s")).over, ["d:a"]);
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
