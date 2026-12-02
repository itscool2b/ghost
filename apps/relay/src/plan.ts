/**
 * Plans: how many connections through this relay a Ghost account may hold at once.
 *
 * A connection is a paired browser or iPhone, a bot link or an automation's address. Each is a
 * "slot", named by the computer that holds it: `d:<device id>`, `b:<link id>`, and `p:<pairing
 * id>` for a pairing link still waiting to be opened. An account has a limit (3 without a
 * subscription), counted over every computer signed in to it. Removing a connection frees its
 * slot at once.
 *
 * Who decides what:
 * - The website's Worker says what an account's limit is, in an **entitlement**: a short token it
 *   signs (Ed25519) for one account and one computer, good for an hour. This relay holds only the
 *   public keys, so it needs nothing from the website to check one, and cannot make one.
 * - The `Account` object here, one per account, says which slots are granted. A computer sends
 *   its whole list in the order it wants them kept; what does not fit is "over" and is paused.
 * - The computer is never trusted to count. The app is open source: a limit kept only there is a
 *   limit anyone can patch out. What a patched copy can still do is hand one device's key to
 *   several phones; the relay then serves two sockets for that slot and no more.
 *
 * All of it is off until the owner sets `PLAN_KEYS`. With keys set, a computer that sends an
 * entitlement is counted, and one that sends none is served as before until `ENFORCE_FROM`.
 */
import { DurableObject } from "cloudflare:workers";

export interface PlanEnv {
  readonly ACCOUNTS?: DurableObjectNamespace<Account>;
  /**
   * The keys entitlements are signed with, separated by spaces: `<key id>:<Ed25519 public key,
   * base64url>`. More than one while a key is being replaced. Unset: plans are off.
   */
  readonly PLAN_KEYS?: string;
  /** The deployment an entitlement must be made for (`production`, `preview`): its `env`. */
  readonly PLAN_ENV?: string;
  /** From when a computer needs an entitlement to connect at all, as a date. Unset: never. */
  readonly ENFORCE_FROM?: string;
  /** Tests only: how long past its end an entitlement still counts, in ms (`GRACE_MS`). */
  readonly PLAN_GRACE_MS?: string;
}

/** What the website signed: this account may hold `limit` connections, on this computer too. */
export interface Entitlement {
  /** The account, by an id that says nothing about its owner. */
  readonly aid: string;
  /** The computer it was made for, as `roomTag` names it. */
  readonly rid: string;
  /** The plan's name, for words only (`free`, `plus`). The limit is what counts. */
  readonly plan: string;
  readonly limit: number;
  /**
   * Raised by the website whenever the account's limit changes. An entitlement with a lower
   * number than the account last showed is from before a change, and its limit is not used.
   */
  readonly ver: number;
  /** When it ends, in seconds. */
  readonly exp: number;
}

/**
 * How long past its end an entitlement still counts. The website being down for a while must
 * not cut off a paying person, and the relay cannot tell that from a copy that stopped asking,
 * so the grace is the same for both: three days.
 */
export const GRACE_MS = 72 * 60 * 60 * 1000;
/** Sockets one device's slot is served at once: two tabs, or a page reloading over its old self. */
export const SOCKETS_PER_SLOT = 2;
/** The most slots one computer may list: every device and link of several profiles. */
export const MAX_SLOTS = 256;
const MAX_LIMIT = 1024;
const TOKEN_CHARS = 2048;
const SLOT = /^[dbp]:[A-Za-z0-9_-]{1,64}$/;
const ACCOUNT_ID = /^[A-Za-z0-9_-]{16,64}$/;
const ROOM_TAG = /^[A-Za-z0-9_-]{22}$/;
const ROOM_LABEL = "ghost plan v1 room ";

function bytes(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
      char.charCodeAt(0),
    );
  } catch {
    return null;
  }
}

function base64url(raw: Uint8Array): string {
  return btoa(String.fromCharCode(...raw))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** The signing keys this deployment names, by key id. */
function keys(env: PlanEnv): Map<string, Uint8Array> {
  const found = new Map<string, Uint8Array>();
  for (const entry of (env.PLAN_KEYS ?? "").split(" ")) {
    const at = entry.indexOf(":");
    if (at <= 0) continue;
    const raw = bytes(entry.slice(at + 1));
    if (raw?.length === 32) found.set(entry.slice(0, at), raw);
  }
  return found;
}

/** Whether this relay counts connections at all: only once it has a key to check with. */
export function plansOn(env: PlanEnv): boolean {
  return !!env.ACCOUNTS && !!env.PLAN_ENV && keys(env).size > 0;
}

/** Whether a computer needs an entitlement to connect, now. Never without keys. */
export function enforcing(env: PlanEnv, now = Date.now()): boolean {
  if (!plansOn(env) || !env.ENFORCE_FROM) return false;
  const from = Date.parse(env.ENFORCE_FROM);
  return Number.isFinite(from) && now >= from;
}

export function graceMs(env: PlanEnv): number {
  const given = Number(env.PLAN_GRACE_MS);
  return Number.isFinite(given) && given >= 0 && env.PLAN_GRACE_MS !== undefined ? given : GRACE_MS;
}

/**
 * How an entitlement names a computer: a hash of its id, so the website, which makes
 * entitlements, never has to store the id a browser pairs with.
 */
export async function roomTag(hostId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(ROOM_LABEL + hostId),
  );
  return base64url(new Uint8Array(digest)).slice(0, 22);
}

/**
 * Checks an entitlement for the computer `hostId`: `v1.<payload>.<signature>`, signed by one of
 * this deployment's keys, made for this deployment and this computer, and not past its end by
 * more than the grace. `null` for anything else, whatever is wrong with it.
 */
export async function verifyEntitlement(
  env: PlanEnv,
  token: string,
  hostId: string,
  now = Date.now(),
): Promise<Entitlement | null> {
  if (!plansOn(env) || token.length > TOKEN_CHARS) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const [, payload = "", signature = ""] = parts;
  const body = bytes(payload);
  const signed = bytes(signature);
  if (!body || signed?.length !== 64) return null;
  let claims: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    claims = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const { env: made, kid, aid, rid, plan, limit, ver, exp } = claims;
  if (made !== env.PLAN_ENV || typeof kid !== "string") return null;
  const key = keys(env).get(kid);
  if (!key) return null;
  if (typeof aid !== "string" || !ACCOUNT_ID.test(aid)) return null;
  if (typeof rid !== "string" || !ROOM_TAG.test(rid)) return null;
  if (typeof plan !== "string" || plan.length > 32) return null;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT)
    return null;
  if (typeof ver !== "number" || !Number.isInteger(ver) || ver < 0) return null;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return null;
  if (now > exp * 1000 + graceMs(env)) return null;
  if (rid !== (await roomTag(hostId))) return null;
  try {
    const verifier = await crypto.subtle.importKey("raw", key, { name: "Ed25519" }, false, [
      "verify",
    ]);
    const ok = await crypto.subtle.verify(
      "Ed25519",
      verifier,
      signed,
      new TextEncoder().encode(`v1.${payload}`),
    );
    return ok ? { aid, rid, plan, limit, ver, exp } : null;
  } catch {
    return null;
  }
}

/** A computer's list of slots, as it sent it: only well-formed names, each once, in order. */
export function slotsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value.slice(0, MAX_SLOTS))
    if (typeof entry === "string" && SLOT.test(entry)) seen.add(entry);
  return [...seen];
}

/** What a claim answers: the account's limit and how the computer's list fared against it. */
export interface Claim {
  readonly limit: number;
  /** Slots granted over the whole account, this computer's included. */
  readonly used: number;
  /** This computer's slots that are served, in the order it listed them. */
  readonly allowed: string[];
  /** This computer's slots over the limit: kept by the computer, paused here. */
  readonly over: string[];
  /** Other computers of the account that hold slots: how many each, and when it last claimed. */
  readonly others: { readonly rid: string; readonly used: number; readonly at: number }[];
  /** The entitlement was from before a change of plan: the account's newer limit was used. */
  readonly stale: boolean;
}

interface Held {
  readonly slots: string[];
  readonly at: number;
}

/**
 * One account's granted slots, by computer. Every claim is one call, and a Durable Object runs
 * its calls one at a time, so two computers cannot both take the last slot.
 */
export class Account extends DurableObject<PlanEnv> {
  /**
   * A computer's whole list, in the order it wants its slots kept. The list replaces what that
   * computer held: a slot it no longer lists is free at once. Other computers keep what they
   * hold, and this one takes what is left, from the top of its list.
   *
   * `free` names other computers of the account whose slots are given up first: a copy of Ghost
   * that was reinstalled has a new id, and what the old one held would otherwise wait out the
   * thirty days until its room forgets.
   */
  async claim(input: {
    rid: string;
    slots: string[];
    limit: number;
    ver: number;
    now: number;
    free?: string[];
  }): Promise<Claim> {
    const rooms = (await this.ctx.storage.get<Record<string, Held>>("rooms")) ?? {};
    const last = (await this.ctx.storage.get<{ ver: number; limit: number }>("plan")) ?? null;
    // The newest entitlement any computer has shown decides the limit.
    const stale = last !== null && input.ver < last.ver;
    const limit = stale ? last.limit : input.limit;
    for (const rid of input.free ?? []) if (rid !== input.rid) delete rooms[rid];
    const others = Object.entries(rooms).filter(([rid]) => rid !== input.rid);
    const held = others.reduce((sum, [, room]) => sum + room.slots.length, 0);
    const quota = Math.max(0, limit - held);
    const allowed = input.slots.slice(0, quota);
    const over = input.slots.slice(quota);
    if (allowed.length > 0) rooms[input.rid] = { slots: allowed, at: input.now };
    else delete rooms[input.rid];
    await this.ctx.storage.put({
      rooms,
      plan: stale ? last : { ver: input.ver, limit: input.limit },
    });
    return {
      limit,
      used: held + allowed.length,
      allowed,
      over,
      others: others
        .filter(([, room]) => room.slots.length > 0)
        .map(([rid, room]) => ({ rid, used: room.slots.length, at: room.at })),
      stale,
    };
  }

  /** A computer's room forgot everything, or its account changed: what it held is free. */
  async release(rid: string): Promise<void> {
    const rooms = (await this.ctx.storage.get<Record<string, Held>>("rooms")) ?? {};
    if (!Object.hasOwn(rooms, rid)) return;
    delete rooms[rid];
    if (Object.keys(rooms).length === 0) await this.ctx.storage.delete("rooms");
    else await this.ctx.storage.put("rooms", rooms);
  }
}

/** What a paused bot link is told in place of an answer. Nothing was done on the computer. */
export function pausedText(limit: number): string {
  return `Nothing was done: this link is paused. The computer's Ghost plan allows ${limit} ${limit === 1 ? "connection" : "connections"} at once, and this one is over that. Tell your person: in Ghost, under Settings, Remote access, they can remove a connection they no longer use or get more.`;
}

/** What a link is told while its computer's account is not signed in. */
export const SIGNED_OUT_TEXT =
  "Nothing was done: this computer's Ghost account is signed out, so its links are paused. Tell your person to sign in to Ghost, under Settings, Remote access.";
