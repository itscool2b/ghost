/**
 * The remote-sessions relay. A desktop keeps one outbound WebSocket here (its "host" socket);
 * paired browsers, Ghost for iPhone and bots reach it through this Worker, so the desktop opens no
 * port.
 *
 * - A browser's traffic, and the iPhone app's, is sealed end to end between it and the desktop
 *   (docs/remote-sessions.md). The relay forwards opaque text and cannot read or forge it.
 * - A bot speaks MCP over HTTPS, so its calls are readable here in passing. The relay turns each
 *   tool call into one request to the desktop, which checks the bot's token itself.
 * - A desktop's notifications for Ghost for iPhone go to Apple from here. The desktop seals what
 *   they say; the relay wraps that in fixed outer words and signs for Apple with its one secret,
 *   Apple's push key (`APNS_KEY`), which the owner sets. Without it the relay sends none.
 *
 * One Durable Object per desktop holds its sockets. Its only stored state is the hash of the
 * desktop's key, the hashes of its bot tokens and when its recent notifications went out, by a
 * hash of each phone's address. One more, `Apns`, signs for the whole relay and keeps the token
 * it signs with.
 */
import { DurableObject } from "cloudflare:workers";
import {
  Account,
  type Claim,
  type Entitlement,
  enforcing,
  graceMs,
  type PlanEnv,
  pausedText,
  plansOn,
  SIGNED_OUT_TEXT,
  SOCKETS_PER_SLOT,
  slotsOf,
  verifyEntitlement,
} from "./plan";
import TOOLS from "./tools.json";
import FIRST_TOOLS from "./tools-first.json";

/**
 * A tool as its file describes it. `full` is this relay's own mark, on a tool or on one of its
 * arguments: only a full-control link is shown it. `since` is the first set of tools the tool
 * is in (2 when it says nothing): a copy of the app that answers an earlier set is not shown it.
 * Neither is part of what MCP lists.
 */
interface Tool {
  readonly name: string;
  readonly full?: boolean;
  readonly since?: number;
  readonly inputSchema: {
    readonly properties?: Record<string, { readonly full?: boolean; readonly since?: number }>;
    readonly [key: string]: unknown;
  };
  readonly [key: string]: unknown;
}
interface Listed {
  readonly name: string;
  readonly [key: string]: unknown;
}

/** The tools as MCP lists them to a link of one level, without this relay's marks. */
function listed(tools: readonly Tool[], wide: boolean, version = 2): Listed[] {
  return tools
    .filter((tool) => (wide || !tool.full) && (tool.since ?? 2) <= version)
    .map(({ full: _full, since: _since, inputSchema, ...tool }) => ({
      ...tool,
      inputSchema: {
        ...inputSchema,
        properties: Object.fromEntries(
          Object.entries(inputSchema.properties ?? {})
            .filter(([, argument]) => (wide || !argument.full) && (argument.since ?? 2) <= version)
            .map(([name, { full: _mark, since: _since, ...argument }]) => [name, argument]),
        ),
      },
    }));
}

/**
 * The sets of tools. A copy of the app answers the set it was built with and says which in its
 * bot links (`v`): the first one (a copy older than the number), or 2 and up, which list the
 * current tools a copy that old answers (a tool's `since`). A bot is shown the set its computer
 * answers, so the relay and the app can be updated apart. A copy newer than this relay is shown
 * the newest set the relay knows.
 */
const FIRST = {
  chat: listed(FIRST_TOOLS as unknown as readonly Tool[], false),
  full: listed(FIRST_TOOLS as unknown as readonly Tool[], true),
  instructions:
    "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer. These tools reach the chats on that computer while Ghost is open there with remote access on. Start with list_chats. After send_message or start_chat, call wait_for_chat until the agent finishes or asks for something, and answer waiting requests with respond_to_request. Agents there can edit files and run commands, so send only what the person asked for.",
};
/** What each set's bot is told first, by the set's number. */
const INSTRUCTIONS: Record<number, string> = {
  2: "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer; these tools reach its chats while Ghost is open there. Hand the agent a whole task in one send and let it work: it plans, edits and tests by itself. send and wait already return the turn's result, so do not read a chat you just heard from, and do not ask more often than wait does. Agents edit files and run commands, so send only what the person asked for.",
  3: "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer; these tools reach its chats while Ghost is open there. Hand the agent a whole task in one send and let it work: it plans, edits and tests by itself. send and wait already return the turn's result, with the commands that ran and what still fails, so do not read a chat you just heard from, and do not ask more often than wait does. When you come back, inbox says what needs you in one call. Agents edit files and run commands, so send only what the person asked for.",
  4: "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer, on the person's own subscriptions; these tools reach its chats while Ghost is open there. For new work, call task once: Ghost starts an agent on its own branch, has it plan, build, check and commit, and has a second agent review it, then tells you when it is all done if this link has a call back. Then end your turn; do not wait or poll. send continues a chat, and like wait returns the turn's result with the commands that ran and what still fails. When you come back, inbox says what needs you in one call. Agents edit files and run commands, so hand over only what the person asked for.",
  5: "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer, on the person's own subscriptions; these tools reach its chats while Ghost is open there. For new work, call task once: Ghost starts an agent on its own branch, has it plan, build, check and commit, and has a second agent review it, then tells you when it is all done if this link has a call back. Then end your turn; do not wait or poll. send continues a chat, and like wait returns the turn's result with the commands that ran and what still fails. When you come back, inbox says what needs you in one call. Where look is listed, it shows a chat's page or emulator as a picture, when seeing the work matters. Agents edit files and run commands, so hand over only what the person asked for.",
  6: "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer, on the person's own subscriptions; these tools reach its chats while Ghost is open there. For new work, call task once: Ghost starts an agent on its own branch, has it plan, build, check and commit, and has a second agent review it, then tells you when it is all done if this link has a call back. Then end your turn; do not wait or poll. Work that can wait goes to task with when tonight. send continues a chat, and like wait returns the turn's result with the commands that ran and what still fails. When you come back, inbox says what needs you in one call. Where look is listed, it shows a chat's page or emulator as a picture, when seeing the work matters. Agents edit files and run commands, so hand over only what the person asked for.",
};
/** The newest set this relay knows. */
const NEWEST_TOOLS = 6;
interface ToolSet {
  readonly chat: Listed[];
  readonly full: Listed[];
  readonly instructions: string;
}
const SETS = new Map<number, ToolSet>();
/** The set a link of version `v` is shown. */
function setFor(v: number): ToolSet {
  if (v < 2) return FIRST;
  const version = Math.min(Math.floor(v), NEWEST_TOOLS);
  const kept = SETS.get(version);
  if (kept) return kept;
  const made: ToolSet = {
    chat: listed(TOOLS as unknown as readonly Tool[], false, version),
    full: listed(TOOLS as unknown as readonly Tool[], true, version),
    instructions: INSTRUCTIONS[version] ?? INSTRUCTIONS[NEWEST_TOOLS] ?? "",
  };
  SETS.set(version, made);
  return made;
}

/**
 * The tools a read-only link is shown: those that only read (`readOnlyHint`). The computer
 * refuses anything else from such a link whatever is listed; this keeps the list honest.
 */
function readOnly(tools: readonly Listed[]): Listed[] {
  return tools.filter(
    (tool) => (tool.annotations as { readOnlyHint?: unknown } | undefined)?.readOnlyHint === true,
  );
}
const READ_INSTRUCTIONS =
  "Ghost runs coding agents (Claude Code, Codex and others) on a person's computer; this link reads its chats while Ghost is open there, and cannot send, answer or change anything. inbox says what needs the person in one call; read and wait return what a chat did.";

/** The numbers links from before `versions` were kept are known by. */
const CURRENT_TOOLS = 2;
const LATEST_TOOLS = 3;

export { Account };

export interface Env extends PlanEnv {
  readonly ROOMS: DurableObjectNamespace<Room>;
  /** The one object that signs notifications for Apple (`Apns`). */
  readonly APNS?: DurableObjectNamespace<Apns>;
  /** The website's origin: the origin a browser socket comes from. */
  readonly APP_ORIGIN: string;
  /**
   * The origins the website had before, separated by spaces, still let in while the remote page
   * is served there for browsers paired before a move. Unset once those pages are gone.
   */
  readonly FORMER_ORIGINS?: string;
  /** What Apple delivers notifications to: the iPhone app's bundle id, `dev.onghost.mobile`. */
  readonly APNS_TOPIC?: string;
  /** Apple's push key, a PKCS#8 PEM: the relay's one secret, set by the owner. */
  readonly APNS_KEY?: string;
  /** The push key's id, from Apple. Empty means push is off. */
  readonly APNS_KEY_ID?: string;
  /** The Apple team the push key belongs to. Empty means push is off. */
  readonly APNS_TEAM_ID?: string;
  /** Tests only: how long a desktop may go without a keep-alive, in ms (`HOST_SILENT_MS`). */
  readonly HOST_SILENT_MS?: string;
  /** Tests only: how old a token Apple refused must be before another is made, in ms (`RENEW_MS`). */
  readonly APNS_RENEW_MS?: string;
}

const PREFIX = "/api/remote/v1/";
/** 16 random bytes, base64url. */
const HOST_ID = /^[A-Za-z0-9_-]{22}$/;
/** 32 random bytes, base64url. */
const SECRET = /^[A-Za-z0-9_-]{43}$/;
/** 8 random bytes, base64url. */
const BOT_ID = /^[A-Za-z0-9_-]{11}$/;
const CID_LENGTH = 16;

/** Browsers the desktop has accepted: each proved it holds a pairing or device key. */
const MAX_PROVEN = 16;
/**
 * Browsers that have not proved anything yet. Knowing a desktop's id is not a credential, so
 * these sockets are few, and a newcomer takes the place of the oldest: nobody can hold the door
 * shut against a paired device by opening sockets.
 */
const MAX_WAITING = 8;
const MAX_WAITING_PER_ADDRESS = 3;
/** How long an accepted browser keeps its place after the desktop reconnects, to prove itself again. */
const REPROVE_MS = 30_000;
const MAX_BOTS = 32;
/** A browser's largest message: a prompt of a few thousand words, sealed. */
const CLIENT_MESSAGE_BYTES = 96 * 1024;
/** A desktop's largest message: one page of a chat's history, sealed. */
const HOST_MESSAGE_BYTES = 2 * 1024 * 1024;
const CLIENT_MESSAGES_PER_WINDOW = 240;
const WINDOW_MS = 10_000;
const MCP_BODY_BYTES = 256 * 1024;
/** The most an automation is sent at once: a webhook's whole payload, as most send them. */
const HOOK_BODY_BYTES = 64 * 1024;
/**
 * Until the desktop accepts it, a browser's socket has shown no key: it gets the handshake's few
 * small messages and nothing more, so knowing a computer's id sends that computer next to nothing.
 */
const UNPROVEN_MESSAGE_BYTES = 2048;
const UNPROVEN_MESSAGES = 4;
/** A room no desktop has connected to for this long forgets what it stored. */
const IDLE_ROOM_MS = 30 * 24 * 60 * 60 * 1000;
const HOST_ID_LABEL = "auracode remote v1 host id";
const MAX_BOT_CALLS = 8;
/**
 * The desktop says "ping" every 25 seconds. A socket that has said nothing for three of those
 * belongs to a computer that slept or lost its network without closing it: it is treated as gone,
 * so a browser is told its computer is away instead of waiting on a socket nobody reads.
 */
const HOST_SILENT_MS = 75_000;
/** How often, at most, the time the desktop was last heard is written beside its socket. */
const HEARD_NOTE_MS = 5_000;
/**
 * How long the desktop has to answer one tool call. A call may wait for an agent's turn, for up
 * to 200 seconds when the bot asks (`WAIT_MAX` in crates/ghost-remote/src/bot/lean.rs), so that a
 * long turn costs a bot a few calls and not one every half minute.
 */
const BOT_CALL_MS = 250_000;

/**
 * Notifications. A desktop asks for one with `p`: where it goes, and what it says, sealed for
 * the phone. The relay wraps that in Apple's outer words, always these: a host key is self-made,
 * so a host's own words could reach any phone whose address it learned.
 */
const APPLE = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;
const OUTER_WORDS = { title: "Ghost", body: "Something changed on your computer." };
/** A `p` frame's largest size: each of its parts at its longest, with room to spare. */
const PUSH_FRAME_BYTES = 8 * 1024;
const PUSH_ID_LENGTH = 64;
/** A phone's address at Apple (its device token), in hex. */
const DEVICE_TOKEN = /^[0-9a-fA-F]{64,200}$/;
const COLLAPSE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** What the desktop sealed for the phone: a payload of up to 2,400 bytes, sealed, in base64url. */
const SEALED = /^[A-Za-z0-9_-]{1,3400}$/;
/** How long Apple may keep trying, at most: a day. */
const TTL_MAX_SECONDS = 86_400;
/**
 * What one computer may send: 60 notifications a minute and 600 an hour, 30 a minute to one
 * phone, to at most 32 phones an hour. A desktop gone wrong cannot flood a phone, or get the
 * relay's key throttled by Apple.
 */
const PUSHES_A_MINUTE = 60;
const PUSHES_AN_HOUR = 600;
const PUSHES_TO_ONE_A_MINUTE = 30;
const PHONES_AN_HOUR = 32;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** How long a token is shown to Apple. Apple refuses one older than an hour. */
const TOKEN_MS = 50 * MINUTE_MS;
/**
 * A token Apple refused is made again only once it is this old: Apple refuses new ones made more
 * often (`TooManyProviderTokenUpdates`).
 */
const RENEW_MS = 20 * MINUTE_MS;
/** How long Apple has to answer one notification. After that it is unreachable. */
const APPLE_WAIT_MS = 30_000;
/** Apple's answers that the token is stale: a new one may pass. */
const STALE_TOKEN = new Set(["ExpiredProviderToken", "InvalidProviderToken"]);
/** Apple's answers, with a 400, that the phone's address is no good: the desktop forgets it. */
const GONE_ADDRESS = new Set(["BadDeviceToken", "DeviceTokenNotForTopic"]);

const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/** How long ago `ms` was, in words a bot can pass on. */
function ago(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "less than a minute ago";
  if (minutes < 60) return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** A call that found no computer to go to: nothing happened. `seen` is when it was last there. */
function offline(seen: number | undefined): string {
  const when = seen === undefined ? "" : ` It was last connected ${ago(Date.now() - seen)}.`;
  return `Nothing was done: the computer is not reachable. It is asleep or offline, Ghost is closed there, or remote access is off.${when} Tell your person; it answers again once Ghost runs there with remote access on.`;
}

/** The computer went away while a call was with it, so whether it happened is not known. */
const WENT_AWAY =
  "The computer went away during this call, so it is not known whether it was done. Once it is back, read the chat before trying again.";

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, "Content-Type": "application/json", ...headers },
  });
}

const notFound = (headers: Record<string, string> = {}) =>
  json(404, { error: "not_found" }, headers);

/**
 * A computer's id is the start of a hash of its key, so the key is the only thing that can claim
 * the id: nobody can take an id first, or take it over if the room's storage is ever lost, and a
 * request that fails here never reaches a room.
 */
async function hostIdOf(key: string): Promise<string | null> {
  if (!SECRET.test(key)) return null;
  let raw: Uint8Array;
  try {
    raw = Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
      char.charCodeAt(0),
    );
  } catch {
    return null;
  }
  if (raw.length !== 32) return null;
  const label = new TextEncoder().encode(HOST_ID_LABEL);
  const input = new Uint8Array(label.length + raw.length);
  input.set(label);
  input.set(raw, label.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input)).slice(0, 16);
  return base64url(digest);
}

/** Bytes as unpadded base64url. */
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** The address a limit counts by: an IPv6 network, since one subscriber holds a whole /64. */
function network(address: string): string {
  if (!address.includes(":")) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const groups = head.split(":").filter(Boolean);
  // "::" stands for the zero groups left out; only the first four groups matter here.
  while (groups.length < 4 && tail !== undefined) groups.push("0");
  return groups.slice(0, 4).join(":");
}

function isUpgrade(request: Request): boolean {
  return request.method === "GET" && request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(PREFIX)) return notFound();
    const [kind, hostId] = url.pathname.slice(PREFIX.length).split("/");
    if (kind === "health" && hostId === undefined)
      return json(200, {
        ok: true,
        protocol: 1,
        tools: setFor(NEWEST_TOOLS).chat.length,
        full_tools: setFor(NEWEST_TOOLS).full.length,
        second_tools: setFor(2).chat.length,
        second_full_tools: setFor(2).full.length,
        first_tools: FIRST.chat.length,
        first_full_tools: FIRST.full.length,
        push: pushes(env),
        // Whether connections are counted against an account's plan, and whether a computer
        // needs an account to connect at all (src/plan.ts).
        plans: plansOn(env),
        enforcing: enforcing(env),
      });
    if (!hostId || !HOST_ID.test(hostId)) return notFound();
    const origin = request.headers.get("Origin");
    if (kind === "host") {
      // Only the desktop app holds a host key, and it is not a browser.
      if (!isUpgrade(request) || origin !== null) return json(400, { error: "invalid_request" });
      const key = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "";
      const own = await hostIdOf(key);
      if (own === null || !same(own, hostId)) return json(401, { error: "unauthorized" });
      // Once an account is required, a computer that shows no good entitlement is turned away
      // here, before any room wakes: a copy of the app from before accounts retries for ever.
      if (
        enforcing(env) &&
        !(await verifyEntitlement(env, request.headers.get("Ghost-Plan") ?? "", hostId))
      )
        return json(426, { error: "account_required" });
    } else if (kind === "client") {
      if (!isUpgrade(request)) return json(400, { error: "invalid_request" });
      // An exact match against the few origins this deployment names, never a pattern.
      const former = (env.FORMER_ORIGINS ?? "").split(" ").filter(Boolean);
      const known = !!origin && (origin === env.APP_ORIGIN || former.includes(origin));
      if (!known) return json(403, { error: "forbidden" });
    } else if (kind === "app") {
      // Ghost for iPhone, which sends no Origin. A page always sends one (its own, or "null"), so
      // any Origin at all is refused: no page can open this path. An empty one never gets here:
      // the runtime drops a header with no value, and no page can send one.
      if (!isUpgrade(request)) return json(400, { error: "invalid_request" });
      if (origin !== null) return json(403, { error: "forbidden" });
    } else if (kind === "mcp") {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    } else if (kind === "hook") {
      // A service's webhook, never a page: no browser is let in.
      if (origin !== null) return json(403, { error: "forbidden" });
    } else {
      return notFound();
    }
    return env.ROOMS.get(env.ROOMS.idFromName(hostId)).fetch(request);
  },
} satisfies ExportedHandler<Env>;

type Attachment =
  | {
      readonly role: "host";
      /** When the socket opened, then when it last sent something, to within a few seconds. */
      readonly since?: number;
      /** Ended for going silent; browsers were already told, so its close says nothing more. */
      readonly silent?: boolean;
    }
  | {
      readonly role: "client";
      readonly cid: string;
      /** When the socket opened, and the address it came from. */
      readonly since: number;
      readonly from: string;
      /** The desktop accepted its session. */
      readonly proven: boolean;
      /** Messages sent before the desktop accepted it. Kept here, so it outlives hibernation. */
      readonly sent?: number;
      /** Set when the desktop reconnected: accepted only until then unless it accepts again. */
      readonly until?: number;
      /** This side ended the socket and the desktop already knows. */
      readonly told?: boolean;
      /**
       * It came in on the app's path (`/app/`), without an Origin: the desktop is told so with
       * `k<cid>` after each `o<cid>`. Absent for a browser.
       */
      readonly native?: true;
      /**
       * The connection this socket belongs to, as the desktop named it when it accepted the
       * socket (`a<cid> <slot>`): a paired device, or a pairing link being opened. Counted
       * against the account's plan (src/plan.ts). Absent on a computer that is not counted.
       */
      readonly slot?: string;
    };
type ClientAttachment = Extract<Attachment, { role: "client" }>;

interface BotReply {
  readonly text: string;
  readonly error: boolean;
  /** A picture that goes with the text (`look`). */
  readonly image?: { readonly mime: "image/png" | "image/jpeg"; readonly data: string };
}

/** The largest picture an answer may carry, in base64: the desktop sends at most this. */
const PICTURE_BYTES = 1536 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The picture the desktop sent with an answer, when it is one MCP can carry: a PNG or a JPEG. */
function picture(value: unknown): BotReply["image"] {
  if (value === null || typeof value !== "object") return undefined;
  const { mime, data } = value as { mime?: unknown; data?: unknown };
  if (mime !== "image/png" && mime !== "image/jpeg") return undefined;
  if (typeof data !== "string" || data.length === 0 || data.length > PICTURE_BYTES)
    return undefined;
  return BASE64.test(data) ? { mime, data } : undefined;
}

interface RpcMessage {
  readonly jsonrpc?: unknown;
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: unknown;
}

function randomId(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return base64url(new Uint8Array(digest));
}

/** A slot a socket can belong to: a paired device, or a pairing link being opened. */
const SOCKET_SLOT = /^[dp]:[A-Za-z0-9_-]{1,64}$/;
/** A computer's tag in an account (`roomTag`). */
const ROOM_TAG = /^[A-Za-z0-9_-]{22}$/;

/** What a room knows of its account: the entitlement it was last shown, and what it is granted. */
interface Planned {
  readonly entitlement: Entitlement;
  /** The slots this computer is served, as the account last granted them. */
  readonly allowed: readonly string[];
  /** The computer's whole list as it last sent it, to claim again when its plan changes. */
  readonly listed: readonly string[];
}

/** Whether the desktop's current socket accepted a browser, or still may within its grace time. */
function accepted(is: ClientAttachment): boolean {
  return is.proven && (is.until === undefined || is.until > Date.now());
}

/** Compares two hashes without stopping at the first difference. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1)
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export class Room extends DurableObject<Env> {
  /** Bot calls waiting for the desktop's answer. A waiting call keeps this object awake. */
  readonly #calls = new Map<string, (reply: BotReply) => void>();
  /**
   * The calls a bot may cancel: its link and the request's own id, to the call waiting under it.
   * A bot that gives up on a long wait says so (`notifications/cancelled`); without this its
   * call held one of the computer's few places until the desktop answered or the time ran out.
   */
  readonly #cancellable = new Map<string, string>();
  /** Messages each browser sent in the current window. Lost on hibernation, which only helps. */
  readonly #rates = new Map<string, { since: number; count: number }>();
  /**
   * When the desktop last sent anything but a keep-alive. A computer pushing a long history up a
   * slow line may have its next keep-alive waiting behind that data: it is plainly there. Also
   * written to the socket's attachment, at most every few seconds, so it outlives hibernation.
   */
  #heard = 0;
  /**
   * The notifications this room sent in the last hour (`Sent`). Stored as well, so a room that
   * sleeps between bursts is still held to its limits.
   */
  #sent?: Promise<Sent>;
  /** The desktop's frame being handled, and those waiting behind it (`webSocketMessage`). */
  #frames: Promise<void> = Promise.resolve();
  /** The room's entitlement and granted slots, read from storage once (`#planned`). */
  #plan?: Promise<Planned | null>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alives are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  override async fetch(request: Request): Promise<Response> {
    const [kind, , reference] = new URL(request.url).pathname.slice(PREFIX.length).split("/");
    if (kind === "host") return this.#acceptHost(request);
    if (kind === "client") return this.#acceptClient(request, false);
    if (kind === "app") return this.#acceptClient(request, true);
    if (kind === "mcp") return this.#mcp(request, reference ?? "");
    if (kind === "hook") return this.#hook(request, reference ?? "");
    return notFound();
  }

  /**
   * The desktop's socket, while it is open and its keep-alives still arrive. When it has gone
   * silent, every browser but `asking` is told it is away; the caller answers `asking` itself.
   */
  #host(asking?: WebSocket): WebSocket | null {
    const host =
      this.ctx.getWebSockets("host").find((socket) => socket.readyState === WebSocket.OPEN) ?? null;
    if (!host) return null;
    const noted = (host.deserializeAttachment() as { since?: number } | null)?.since;
    const pinged = this.ctx.getWebSocketAutoResponseTimestamp(host)?.getTime();
    // A socket from before this was counted has no time at all: it is left alone.
    if (noted === undefined && pinged === undefined) return host;
    const silent = Number(this.env.HOST_SILENT_MS) || HOST_SILENT_MS;
    const heard = Math.max(noted ?? 0, pinged ?? 0, this.#heard);
    if (Date.now() - heard <= silent) return host;
    host.serializeAttachment({ role: "host", silent: true } satisfies Attachment);
    end(host, 4004, "silent");
    this.#hostGone(host, asking, heard);
    return null;
  }

  #clients(): WebSocket[] {
    return this.ctx
      .getWebSockets("client")
      .filter((socket) => socket.readyState === WebSocket.OPEN);
  }

  /**
   * The desktop's socket. The Worker already checked that its key is the one this room's id is
   * made from; here the room only notes that it has an owner.
   */
  async #acceptHost(request: Request): Promise<Response> {
    if ((await this.ctx.storage.get("host")) === undefined)
      await this.ctx.storage.put("host", true);
    await this.ctx.storage.deleteAlarm();
    // The computer's entitlement, when it sends one: from then on its connections are counted.
    const [, hostId = ""] = new URL(request.url).pathname.slice(PREFIX.length).split("/");
    if (plansOn(this.env)) {
      await this.ctx.storage.put("id", hostId);
      const shown = await verifyEntitlement(
        this.env,
        request.headers.get("Ghost-Plan") ?? "",
        hostId,
      );
      if (shown) await this.#entitled(shown);
    }

    const earlier = this.ctx.getWebSockets("host");
    // Browsers that still had a session with the desktop start over; a socket that went silent
    // already told them it was gone.
    const replacing = earlier.some(
      (socket) =>
        socket.readyState === WebSocket.OPEN &&
        !(socket.deserializeAttachment() as { silent?: boolean } | null)?.silent,
    );
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ["host"]);
    pair[1].serializeAttachment({ role: "host", since: Date.now() } satisfies Attachment);
    // What this relay does beyond forwarding: it sends notifications (`push`), it counts
    // connections against an account's plan (`plan`). A desktop sends `p`, `e` and `s` only on
    // a socket that heard so, since an older relay ends the host socket on a frame it does not
    // know.
    const does = {
      ...(pushes(this.env) ? { push: 1 } : {}),
      ...(plansOn(this.env) ? { plan: 1 } : {}),
    };
    if (Object.keys(does).length > 0) pair[1].send(`f${JSON.stringify(does)}`);
    for (const socket of earlier) end(socket, 4000, "replaced");
    // The new socket knows none of the open browsers: each starts its session again.
    for (const client of this.#clients()) {
      const attachment = client.deserializeAttachment() as Attachment;
      if (attachment.role !== "client") continue;
      // A browser accepted before keeps its place while it starts again, for a short time:
      // the new socket has to accept it too.
      if (attachment.proven)
        client.serializeAttachment({
          ...attachment,
          until: Date.now() + REPROVE_MS,
        } satisfies Attachment);
      if (replacing) client.send("h0");
      client.send("h1");
      pair[1].send(`o${attachment.cid}`);
      if (attachment.native) pair[1].send(`k${attachment.cid}`);
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /**
   * A browser's socket, or with `native` the iPhone app's. Both are held to the same limits; the
   * desktop is told which path a socket came in on (`k<cid>`), since what a session asks for in
   * `pair` is only its own word.
   */
  async #acceptClient(request: Request, native: boolean): Promise<Response> {
    // An id no desktop ever claimed has nothing behind it.
    if ((await this.ctx.storage.get("host")) === undefined) return notFound();
    const from = network(request.headers.get("CF-Connecting-IP") ?? "");
    const waiting = this.#clients()
      .map((socket) => ({ socket, is: socket.deserializeAttachment() as ClientAttachment }))
      .filter((entry) => !accepted(entry.is))
      .sort((a, b) => a.is.since - b.is.since);
    const fromHere = waiting.filter((entry) => entry.is.from === from);
    const leaving =
      fromHere.length >= MAX_WAITING_PER_ADDRESS
        ? fromHere[0]
        : waiting.length >= MAX_WAITING
          ? waiting[0]
          : undefined;
    if (leaving) {
      end(leaving.socket, 4002, "unproven");
      this.#host()?.send(`c${leaving.is.cid}`);
    }
    const cid = randomId(12);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ["client", `c:${cid}`]);
    pair[1].serializeAttachment({
      role: "client",
      cid,
      since: Date.now(),
      from,
      proven: false,
      ...(native ? { native: true } : {}),
    } satisfies Attachment);
    const host = this.#host(pair[1]);
    pair[1].send(host ? "h1" : "h0");
    host?.send(`o${cid}`);
    if (native) host?.send(`k${cid}`);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return socket.close(1003, "text only");
    const attachment = socket.deserializeAttachment() as Attachment;
    if (attachment.role === "host") {
      // The desktop's frames are taken one at a time, in the order they came. Checking an
      // entitlement and claiming slots both wait on something, and a frame that followed (the
      // list after its entitlement, a socket accepted for a slot just listed) must find their
      // result, not what was there before.
      const run = this.#frames.then(() => this.#fromHost(socket, message));
      this.#frames = run.catch(() => {});
      return run;
    }
    if (message.length > CLIENT_MESSAGE_BYTES) return socket.close(1009, "too large");
    if (!message.startsWith("m")) return socket.close(1008, "unexpected");
    if (!accepted(attachment)) {
      const sent = (attachment.sent ?? 0) + 1;
      socket.serializeAttachment({ ...attachment, sent } satisfies Attachment);
      if (message.length > UNPROVEN_MESSAGE_BYTES || sent > UNPROVEN_MESSAGES)
        return socket.close(1008, "prove a key first");
    }
    if (!this.#allowed(attachment.cid)) return socket.close(1008, "too many messages");
    const host = this.#host(socket);
    if (host) host.send(`m${attachment.cid} ${message.slice(1)}`);
    else socket.send("h0");
  }

  /**
   * Nobody has used this room for a long time: forget its bot links, when its notifications went
   * out, and its owner's mark.
   */
  override async alarm() {
    if (this.#host() !== null) return;
    // What this computer held in its account is free for the account's other computers.
    const planned = await this.#planned();
    if (planned && this.env.ACCOUNTS)
      try {
        await this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName(planned.entitlement.aid)).release(
          planned.entitlement.rid,
        );
      } catch {
        // The account is unreachable: its own record of this computer simply stays.
      }
    this.#plan = undefined;
    await this.ctx.storage.deleteAll();
  }

  /** What the room knows of its account, or `null` when it was never shown an entitlement. */
  #planned(): Promise<Planned | null> {
    this.#plan ??= plansOn(this.env)
      ? this.ctx.storage
          .get<Planned>("plan")
          .then((stored) => stored ?? null)
          .catch(() => null)
      : Promise.resolve(null);
    return this.#plan;
  }

  /**
   * How this computer is treated now: `off` and `legacy` as before plans existed (no keys, or a
   * computer that shows no entitlement while none is required yet), `counted` against its
   * account, or `signed_out` once an account is required and it has none that still counts.
   */
  async #mode(): Promise<"off" | "legacy" | "counted" | "signed_out"> {
    if (!plansOn(this.env)) return "off";
    const planned = await this.#planned();
    if (planned && Date.now() <= planned.entitlement.exp * 1000 + graceMs(this.env))
      return "counted";
    return enforcing(this.env) ? "signed_out" : "legacy";
  }

  /** Whether `slot` is served now, and what a link is told when it is not. */
  async #serves(slot: string): Promise<{ ok: true } | { ok: false; text: string }> {
    const mode = await this.#mode();
    if (mode === "off" || mode === "legacy") return { ok: true };
    if (mode === "signed_out") return { ok: false, text: SIGNED_OUT_TEXT };
    const planned = await this.#planned();
    if (planned?.allowed.includes(slot)) return { ok: true };
    return { ok: false, text: pausedText(planned?.entitlement.limit ?? 0) };
  }

  /**
   * An entitlement the computer showed, already checked. The room keeps it, and when the plan
   * behind it changed (or the account did) claims the computer's list again by itself: a copy
   * that never sends its list again must not keep what an old plan granted.
   */
  async #entitled(shown: Entitlement): Promise<Claim | null> {
    const before = await this.#planned();
    const moved = before !== null && before.entitlement.aid !== shown.aid;
    if (moved && this.env.ACCOUNTS)
      try {
        await this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName(before.entitlement.aid)).release(
          before.entitlement.rid,
        );
      } catch {
        // The account it left is unreachable: its record of this computer stays until it claims.
      }
    const changed =
      before === null ||
      moved ||
      before.entitlement.ver !== shown.ver ||
      before.entitlement.limit !== shown.limit;
    const next: Planned = {
      entitlement: shown,
      allowed: before === null || moved ? [] : before.allowed,
      listed: before === null || moved ? [] : before.listed,
    };
    this.#plan = Promise.resolve(next);
    await this.ctx.storage.put("plan", next);
    return changed && next.listed.length > 0 ? this.#claim(next.listed, []) : null;
  }

  /**
   * Claims the computer's whole list of slots from its account, keeps what was granted, and
   * ends the sockets of devices that are now over the limit. `null` when the room has no
   * entitlement to claim with.
   */
  async #claim(
    listed: readonly string[],
    free: readonly string[],
    renamed: ReadonlyMap<string, string> = new Map(),
  ): Promise<Claim | null> {
    const planned = await this.#planned();
    if (!planned || !this.env.ACCOUNTS) return null;
    const { entitlement } = planned;
    let claim: Claim;
    try {
      claim = await this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName(entitlement.aid)).claim({
        rid: entitlement.rid,
        slots: [...listed],
        limit: entitlement.limit,
        ver: entitlement.ver,
        now: Date.now(),
        free: [...free],
      });
    } catch {
      // The account is unreachable: what it last granted stands, and nothing new is added.
      const allowed = listed.filter((slot) => planned.allowed.includes(slot));
      claim = {
        limit: entitlement.limit,
        used: allowed.length,
        allowed,
        over: listed.filter((slot) => !allowed.includes(slot)),
        others: [],
        stale: false,
      };
    }
    const next: Planned = { entitlement, allowed: claim.allowed, listed: [...listed] };
    this.#plan = Promise.resolve(next);
    await this.ctx.storage.put("plan", next);
    // A device that lost its slot is told so by its socket ending, not by silence.
    const host = this.#host();
    for (const client of this.#clients()) {
      let is = client.deserializeAttachment() as ClientAttachment;
      // A pairing link that was opened is a device now: the socket it was opened on goes with it.
      const becomes = is.slot === undefined ? undefined : renamed.get(is.slot);
      if (becomes !== undefined) {
        is = { ...is, slot: becomes };
        client.serializeAttachment(is satisfies Attachment);
      }
      if (is.slot === undefined || claim.allowed.includes(is.slot)) continue;
      end(client, 4005, "paused", "paused");
      host?.send(`c${is.cid}`);
    }
    return claim;
  }

  /** The computer's list of slots (`s`), claimed and answered with how it fared. */
  async #slots(socket: WebSocket, body: unknown) {
    const said = (body ?? {}) as { slots?: unknown; free?: unknown; was?: unknown };
    // `was`: a slot that has a new name in this list, old to new. Only a pairing link becoming
    // the device it paired: the slot is the same one, so its open socket is not ended.
    const renamed = new Map<string, string>();
    if (said.was !== null && typeof said.was === "object" && !Array.isArray(said.was))
      for (const [old, now] of Object.entries(said.was).slice(0, 16))
        if (/^p:/.test(old) && SOCKET_SLOT.test(old) && typeof now === "string" && /^d:/.test(now))
          if (SOCKET_SLOT.test(now)) renamed.set(old, now);
    const free = Array.isArray(said.free)
      ? said.free
          .filter((rid): rid is string => typeof rid === "string" && ROOM_TAG.test(rid))
          .slice(0, 8)
      : [];
    const claim = await this.#claim(slotsOf(said.slots), free, renamed);
    const planned = await this.#planned();
    try {
      socket.send(
        `s${JSON.stringify(
          claim && planned
            ? { plan: planned.entitlement.plan, exp: planned.entitlement.exp, ...claim }
            : { error: "no_entitlement" },
        )}`,
      );
    } catch {
      // The desktop's socket closed.
    }
  }

  #allowed(cid: string): boolean {
    const now = Date.now();
    const rate = this.#rates.get(cid);
    if (!rate || now - rate.since > WINDOW_MS) {
      this.#rates.set(cid, { since: now, count: 1 });
      return true;
    }
    rate.count += 1;
    return rate.count <= CLIENT_MESSAGES_PER_WINDOW;
  }

  async #fromHost(socket: WebSocket, message: string) {
    const kind = message[0];
    // A notification is answered whatever it holds, and never ends the socket (`#notify`).
    if (message.length > HOST_MESSAGE_BYTES && kind !== "p") return socket.close(1009, "too large");
    const now = Date.now();
    if (now - this.#heard > HEARD_NOTE_MS)
      socket.serializeAttachment({ role: "host", since: now } satisfies Attachment);
    this.#heard = now;
    if (kind === "m" || kind === "c" || kind === "a") {
      const cid = message.slice(1, 1 + CID_LENGTH);
      const client = this.ctx.getWebSockets(`c:${cid}`)[0];
      if (!client || client.readyState !== WebSocket.OPEN) {
        if (kind !== "c") socket.send(`c${cid}`);
      } else if (kind === "a") {
        // The desktop opened a sealed message from this browser: it holds a key.
        const is = client.deserializeAttachment() as ClientAttachment;
        // On a counted computer the desktop also names the connection the socket belongs to
        // (`a<cid> d:<device>`), and says it again when a pairing link became a device. The
        // socket is served only for a slot the account granted.
        const named = message.slice(1 + CID_LENGTH).trim();
        const slot = SOCKET_SLOT.test(named) ? named : undefined;
        const mode = await this.#mode();
        const counted = mode === "counted" || mode === "signed_out";
        if (counted && !(slot !== undefined && (await this.#serves(slot)).ok)) {
          end(client, 4005, "paused", mode === "signed_out" ? "signed_out" : "paused");
          socket.send(`c${cid}`);
          return;
        }
        if (is.proven && is.until === undefined && is.slot === (counted ? slot : is.slot)) return;
        const proven = this.#clients().filter(
          (other) =>
            other !== client && accepted(other.deserializeAttachment() as ClientAttachment),
        ).length;
        if (!accepted(is) && proven >= MAX_PROVEN) {
          end(client, 4003, "too many");
          socket.send(`c${cid}`);
          return;
        }
        client.serializeAttachment({
          ...is,
          proven: true,
          until: undefined,
          ...(counted && slot !== undefined ? { slot } : {}),
        } satisfies Attachment);
        if (counted && slot !== undefined) {
          // One device, a couple of sockets: two tabs, or a page that reloaded over its old
          // self. A copy of the app that hands one device's key to many phones gets no more.
          const sharing = this.#clients()
            .map((other) => ({
              socket: other,
              is: other.deserializeAttachment() as ClientAttachment,
            }))
            .filter((entry) => entry.is.slot === slot && accepted(entry.is))
            .sort((a, b) => a.is.since - b.is.since);
          for (const oldest of sharing.slice(0, Math.max(0, sharing.length - SOCKETS_PER_SLOT))) {
            end(oldest.socket, 4006, "replaced", "replaced");
            socket.send(`c${oldest.is.cid}`);
          }
        }
      } else if (kind === "m") {
        client.send(`m${message.slice(2 + CID_LENGTH)}`);
      } else {
        end(client, 4001, "closed");
      }
      return;
    }
    if (kind === "p") return this.#notify(socket, message.slice(1));
    if (kind === "e") {
      // A newer entitlement, on the open socket: the computer asks the website for one every
      // half hour. One that does not check out changes nothing.
      const hostId = (await this.ctx.storage.get<string>("id")) ?? "";
      const shown = await verifyEntitlement(this.env, message.slice(1), hostId);
      if (!shown) {
        socket.send('s{"error":"entitlement"}');
        return;
      }
      const claim = await this.#entitled(shown);
      if (claim) socket.send(`s${JSON.stringify({ plan: shown.plan, exp: shown.exp, ...claim })}`);
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(message.slice(1));
    } catch {
      return socket.close(1008, "unexpected");
    }
    if (kind === "l") return this.#saveBots(body);
    if (kind === "s") return this.#slots(socket, body);
    if (kind === "b") {
      const reply = body as { rid?: unknown; text?: unknown; error?: unknown; image?: unknown };
      if (typeof reply.rid !== "string") return;
      this.#calls.get(reply.rid)?.({
        text: typeof reply.text === "string" ? reply.text : "",
        error: reply.error === true,
        image: picture(reply.image),
      });
      return;
    }
    socket.close(1008, "unexpected");
  }

  /**
   * A notification the desktop asks this relay to send (`p`). It is always answered (`P`), and
   * never ends the socket, whatever it holds: the desktop's browsers stay connected.
   */
  async #notify(socket: WebSocket, text: string) {
    const answer = (id: string, pushed: Pushed) => {
      try {
        socket.send(`P${JSON.stringify({ id, ...pushed })}`);
      } catch {
        // The desktop's socket closed.
      }
    };
    let body: unknown = null;
    try {
      if (text.length <= PUSH_FRAME_BYTES) body = JSON.parse(text);
    } catch {
      // Not JSON: invalid.
    }
    const push = pushOf(body);
    if (!push) return answer(idIn(body), { ok: false, reason: "invalid", drop: false });
    const env = this.env;
    if (!pushes(env)) return answer(push.id, { ok: false, reason: "off", drop: false });
    // Counted by a hash of the phone's address, so the room keeps no address.
    const phone = await sha256(push.to.toLowerCase());
    // One map for every ask, changed in place with no wait between the check and the count.
    const sent = await this.#pushesSent();
    const now = Date.now();
    forgetOld(sent, now);
    if (!allows(sent, phone, now))
      return answer(push.id, { ok: false, reason: "limited", drop: false });
    sent.set(phone, [...(sent.get(phone) ?? []), now]);
    void this.ctx.storage.put("pushes", sent);
    this.ctx.waitUntil(this.#deliver(push, env));
  }

  /** What this room sent in the last hour, read from storage once. */
  #pushesSent(): Promise<Sent> {
    this.#sent ??= this.ctx.storage
      .get<Sent>("pushes")
      .then((stored) => (stored instanceof Map ? stored : new Map()))
      .catch(() => new Map());
    return this.#sent;
  }

  /** Sends `push` to Apple and tells the desktop how it went. */
  async #deliver(push: Push, env: Pushing) {
    let pushed: Pushed;
    try {
      pushed = await sendToApple(push, env);
    } catch {
      // No answer from Apple: the network failed, or no token could be made.
      pushed = { ok: false, reason: "unreachable", drop: false };
    }
    // The desktop's socket as it is now: one that took over from the one that asked hears it.
    const host = this.ctx
      .getWebSockets("host")
      .find((socket) => socket.readyState === WebSocket.OPEN);
    try {
      host?.send(`P${JSON.stringify({ id: push.id, ...pushed })}`);
    } catch {
      // The desktop's socket closed.
    }
  }

  /**
   * The desktop's current bot links, as `[{ id, hash, full, v }]`: what a bot's URL is checked
   * against, whether it is shown the full-control tools, and which set of tools its computer
   * answers. The desktop checks each call's level itself; the marks here only keep the list a
   * bot is shown honest.
   */
  async #saveBots(body: unknown) {
    const bots: Record<string, string> = {};
    const full: string[] = [];
    const current: string[] = [];
    const latest: string[] = [];
    const read: string[] = [];
    const hooks: string[] = [];
    const versions: Record<string, number> = {};
    if (Array.isArray(body))
      for (const entry of body.slice(0, MAX_BOTS)) {
        const {
          id,
          hash,
          full: wide,
          read: reading,
          v,
          hook,
        } = (entry ?? {}) as {
          id?: unknown;
          hash?: unknown;
          full?: unknown;
          read?: unknown;
          v?: unknown;
          hook?: unknown;
        };
        if (
          typeof id === "string" &&
          BOT_ID.test(id) &&
          typeof hash === "string" &&
          SECRET.test(hash)
        ) {
          bots[id] = hash;
          // An automation's address takes what is sent to it, and is no MCP server.
          if (hook === true) hooks.push(id);
          // A read-only link is never shown more, whatever else it says.
          else if (reading === true) read.push(id);
          else if (wide === true) full.push(id);
          // A copy newer than this relay answers at least the latest set this relay knows.
          if (typeof v === "number" && v >= CURRENT_TOOLS) current.push(id);
          if (typeof v === "number" && v >= LATEST_TOOLS) latest.push(id);
          versions[id] = typeof v === "number" && Number.isFinite(v) ? v : 1;
        }
      }
    await this.ctx.storage.put({ bots, full, current, latest, read, hooks, versions });
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string) {
    this.#left(socket);
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
  }

  override async webSocketError(socket: WebSocket) {
    this.#left(socket);
  }

  #left(socket: WebSocket) {
    const attachment = socket.deserializeAttachment() as Attachment | null;
    if (attachment?.role === "client") {
      this.#rates.delete(attachment.cid);
      if (!attachment.told) this.#host()?.send(`c${attachment.cid}`);
      return;
    }
    if ((attachment as { silent?: boolean } | null)?.silent) return;
    this.#hostGone(socket);
  }

  /** The desktop's socket `socket` closed or went silent; it was last heard `heard`. */
  #hostGone(socket: WebSocket, except?: WebSocket, heard = Date.now()) {
    // A replaced host socket closes after its successor opened: the desktop is still here.
    const successor = this.ctx
      .getWebSockets("host")
      .some((other) => other !== socket && other.readyState === WebSocket.OPEN);
    if (successor) return;
    // The desktop is gone: if it stays gone, what the room stored for it goes too.
    void this.ctx.storage.setAlarm(Date.now() + IDLE_ROOM_MS);
    // When it was last here, for a bot told it is away. Gone with the room.
    void this.ctx.storage.put("seen", heard);
    for (const client of this.#clients()) if (client !== except) client.send("h0");
    for (const finish of [...this.#calls.values()]) finish({ text: WENT_AWAY, error: true });
  }

  async #mcp(request: Request, reference: string): Promise<Response> {
    const [id = "", inPath = ""] = reference.split(".");
    const token =
      inPath || (/^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "");
    const bots = (await this.ctx.storage.get<Record<string, string>>("bots")) ?? {};
    const known = BOT_ID.test(id) && Object.hasOwn(bots, id) ? bots[id] : undefined;
    // A wrong or removed link does not exist; nothing here invites a sign-in flow.
    if (!known || !SECRET.test(token) || !same(known, await sha256(token))) return notFound(CORS);
    // An automation's address is no MCP server.
    if (((await this.ctx.storage.get<string[]>("hooks")) ?? []).includes(id)) return notFound(CORS);
    if (request.method !== "POST")
      return json(405, { error: "method_not_allowed" }, { ...CORS, Allow: "POST, OPTIONS" });
    const text = await request.text();
    if (text.length > MCP_BODY_BYTES) return json(413, { error: "too_large" }, CORS);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json(400, rpcError(null, -32700, "Parse error"), CORS);
    }
    const batch = Array.isArray(body);
    const messages = (batch ? body : [body]) as RpcMessage[];
    if (messages.length === 0 || messages.length > 16)
      return json(400, rpcError(null, -32600, "Invalid request"), CORS);
    const wide = ((await this.ctx.storage.get<string[]>("full")) ?? []).includes(id);
    const reading = ((await this.ctx.storage.get<string[]>("read")) ?? []).includes(id);
    // A link's set by its number; one kept before numbers were stored, by the lists then kept.
    const version =
      (await this.ctx.storage.get<Record<string, number>>("versions"))?.[id] ??
      (((await this.ctx.storage.get<string[]>("latest")) ?? []).includes(id)
        ? 3
        : ((await this.ctx.storage.get<string[]>("current")) ?? []).includes(id)
          ? 2
          : 1);
    const set = setFor(version);
    // A link over its account's plan still says what it is, and is told why nothing is done.
    const serves = await this.#serves(`b:${id}`);
    const replies: unknown[] = [];
    for (const message of messages) {
      const reply = await this.#rpc(
        message,
        id,
        token,
        reading ? readOnly(set.chat) : wide ? set.full : set.chat,
        reading ? READ_INSTRUCTIONS : set.instructions,
        serves.ok ? null : serves.text,
      );
      if (reply !== null) replies.push(reply);
    }
    // Notifications and responses get no body.
    if (replies.length === 0) return new Response(null, { status: 202, headers: CORS });
    return json(200, batch ? replies : replies[0], CORS);
  }

  async #rpc(
    message: RpcMessage,
    bot: string,
    token: string,
    tools: readonly Listed[],
    instructions: string,
    /** Why this link's calls are not done: over its account's plan, or the account signed out. */
    paused: string | null = null,
  ): Promise<unknown> {
    if (message === null || typeof message !== "object" || message.jsonrpc !== "2.0")
      return rpcError(null, -32600, "Invalid request");
    const id = message.id;
    if (typeof message.method !== "string") return null;
    const wantsReply = typeof id === "string" || typeof id === "number";
    const params = (message.params ?? {}) as Record<string, unknown>;
    if (!wantsReply) {
      // Only a link's own waiting call is ended, and only by the id that call was made with.
      const asked = params.requestId;
      if (
        message.method === "notifications/cancelled" &&
        (typeof asked === "string" || typeof asked === "number")
      ) {
        const rid = this.#cancellable.get(cancelKey(bot, asked));
        if (rid !== undefined)
          this.#calls.get(rid)?.({ text: "Cancelled. The chat carries on.", error: true });
      }
      return null;
    }
    switch (message.method) {
      case "initialize": {
        const asked = params.protocolVersion;
        return rpcResult(id, {
          protocolVersion:
            typeof asked === "string" && MCP_VERSIONS.includes(asked) ? asked : MCP_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "ghost", title: "Ghost ADE", version: "2.0.0" },
          instructions,
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, { tools });
      case "tools/call": {
        const name = params.name;
        const args = params.arguments ?? {};
        // A tool outside this link's level does not exist for it.
        if (typeof name !== "string" || !tools.some((tool) => tool.name === name))
          return rpcError(id, -32602, "Unknown tool");
        if (args === null || typeof args !== "object" || Array.isArray(args))
          return rpcError(id, -32602, "Tool arguments must be an object");
        // Nothing reaches the computer for a paused link.
        if (paused !== null)
          return rpcResult(id, { content: [{ type: "text", text: paused }], isError: true });
        const reply = await this.#call({ bot, token, tool: name, args }, cancelKey(bot, id));
        // Only look shows a picture, and only a full-control link is listed look.
        const shown = name === "look" ? reply.image : undefined;
        return rpcResult(id, {
          content: shown
            ? [
                { type: "text", text: reply.text },
                { type: "image", data: shown.data, mimeType: shown.mime },
              ]
            : [{ type: "text", text: reply.text }],
          isError: reply.error,
        });
      }
      default:
        return rpcError(id, -32601, "Method not found");
    }
  }

  /**
   * What a service sends an automation (a webhook): checked as a bot's address is, then handed
   * to the computer whole, as text, which starts a task with it. 202 when it started; 503 when
   * the computer is away (a sender that retries gets it there later); 409 when the computer
   * would not start it (too many of its tasks still work, or a day's twenty started).
   */
  async #hook(request: Request, reference: string): Promise<Response> {
    const [id = "", inPath = ""] = reference.split(".");
    const token =
      inPath || (/^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "");
    const bots = (await this.ctx.storage.get<Record<string, string>>("bots")) ?? {};
    const known = BOT_ID.test(id) && Object.hasOwn(bots, id) ? bots[id] : undefined;
    if (!known || !SECRET.test(token) || !same(known, await sha256(token))) return notFound();
    if (!((await this.ctx.storage.get<string[]>("hooks")) ?? []).includes(id)) return notFound();
    if (request.method !== "POST")
      return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
    const text = await request.text();
    if (text.length > HOOK_BODY_BYTES) return json(413, { error: "too_large" });
    if (!text.trim()) return json(400, { ok: false, text: "Nothing was sent." });
    // An address over its account's plan starts nothing: 409, as when the computer refuses.
    const serves = await this.#serves(`b:${id}`);
    if (!serves.ok) return json(409, { ok: false, text: serves.text });
    if (!this.#host()) {
      const seen = await this.ctx.storage.get<number>("seen");
      return json(503, { ok: false, text: offline(seen) });
    }
    const reply = await this.#call(
      { bot: id, token, tool: "trigger", args: { text } },
      cancelKey(id, randomId(6)),
    );
    return json(reply.error ? 409 : 202, { ok: !reply.error, text: reply.text });
  }

  /** One tool call, answered by the desktop. */
  #call(
    request: { bot: string; token: string; tool: string; args: unknown },
    cancel: string,
  ): Promise<BotReply> {
    const host = this.#host();
    if (!host)
      return this.ctx.storage
        .get<number>("seen")
        .then((seen) => ({ text: offline(seen), error: true }));
    if (this.#calls.size >= MAX_BOT_CALLS)
      return Promise.resolve({
        text: "Too many calls are waiting on this computer. Wait for one to finish.",
        error: true,
      });
    const rid = randomId(9);
    return new Promise<BotReply>((resolve) => {
      const finish = (reply: BotReply) => {
        clearTimeout(timer);
        this.#calls.delete(rid);
        if (this.#cancellable.get(cancel) === rid) this.#cancellable.delete(cancel);
        resolve(reply);
      };
      const timer = setTimeout(
        () => finish({ text: "The computer did not answer in time. Try again.", error: true }),
        BOT_CALL_MS,
      );
      this.#calls.set(rid, finish);
      this.#cancellable.set(cancel, rid);
      try {
        host.send(`b${JSON.stringify({ rid, ...request })}`);
      } catch {
        finish({ text: offline(Date.now()), error: true });
      }
    });
  }
}

/**
 * Ends a socket from this side. The last message says so in words, because a peer can see the
 * closing code late or not at all.
 */
function end(socket: WebSocket, code: number, reason: string, notice?: string) {
  try {
    const attachment = socket.deserializeAttachment() as Attachment | null;
    if (attachment?.role === "client")
      socket.serializeAttachment({ ...attachment, told: true } satisfies Attachment);
    // Why, for a page or the app that knows the word (`npaused`, `nsigned_out`,
    // `nreplaced`). An older one takes no notice of a frame it does not know.
    if (notice !== undefined) socket.send(`n${notice}`);
    socket.send("x");
    socket.close(code, reason);
  } catch {
    // Already closed.
  }
}

/** A waiting call's name for cancelling: ids are a link's own, and a number is not its string. */
function cancelKey(bot: string, id: string | number) {
  return `${bot} ${typeof id} ${id}`;
}

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** What sending notifications takes: Apple's key, its id, the team's, the topic and the signer. */
type Pushing = Env & {
  readonly APNS: DurableObjectNamespace<Apns>;
  readonly APNS_TOPIC: string;
  readonly APNS_KEY: string;
  readonly APNS_KEY_ID: string;
  readonly APNS_TEAM_ID: string;
};

/** Whether this relay sends notifications: only once the owner gave it Apple's key and its ids. */
function pushes(env: Env): env is Pushing {
  return !!(env.APNS && env.APNS_TOPIC && env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID);
}

/** A notification the desktop asked for (`p`), checked. */
interface Push {
  /** The desktop's own name for it, said back with the answer. */
  readonly id: string;
  /** The phone's address at Apple, in hex. */
  readonly to: string;
  readonly env: keyof typeof APPLE;
  readonly type: "alert" | "liveactivity";
  /** An alert's collapse id: a newer alert with the same one replaces it on the phone. */
  readonly collapse?: string;
  /** The device the desktop sealed it for. */
  readonly d: string;
  /** What the desktop sealed. */
  readonly b: string;
  /** How long Apple keeps trying, in seconds. Unset: once, now. */
  readonly ttl?: number;
  /** An alert's sound: on unless the desktop says false. */
  readonly sound: boolean;
  /** A Live Activity's priority and event. */
  readonly priority: 5 | 10;
  readonly event: "update" | "end";
}

/** How a notification went, as the desktop is told (`P`). */
interface Pushed {
  readonly ok: boolean;
  /** Apple's HTTP status, when Apple answered. */
  readonly status?: number;
  /** Apple's reason, or the relay's own: invalid, off, limited or unreachable. */
  readonly reason?: string;
  /** The phone's address is no good any more: the desktop forgets it. */
  readonly drop: boolean;
}

/** A `p` frame's notification, or null when any part of it is not one this relay sends. */
function pushOf(body: unknown): Push | null {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  const frame = body as Record<string, unknown>;
  const { id, to, env, type, collapse, d, b, ttl, sound, priority, event } = frame;
  // A part the desktop leaves out may also come as null.
  const unset = (value: unknown) => value === undefined || value === null;
  if (typeof id !== "string" || id.length > PUSH_ID_LENGTH) return null;
  if (typeof to !== "string" || !DEVICE_TOKEN.test(to)) return null;
  if (env !== "production" && env !== "sandbox") return null;
  if (type !== "alert" && type !== "liveactivity") return null;
  if (!unset(collapse) && !(typeof collapse === "string" && COLLAPSE_ID.test(collapse)))
    return null;
  if (typeof d !== "string" || !DEVICE_ID.test(d)) return null;
  if (typeof b !== "string" || !SEALED.test(b)) return null;
  if (
    !unset(ttl) &&
    !(typeof ttl === "number" && Number.isInteger(ttl) && ttl >= 0 && ttl <= TTL_MAX_SECONDS)
  )
    return null;
  if (!unset(sound) && typeof sound !== "boolean") return null;
  if (!unset(priority) && priority !== 5 && priority !== 10) return null;
  if (!unset(event) && event !== "update" && event !== "end") return null;
  return {
    id,
    to,
    env,
    type,
    ...(typeof collapse === "string" ? { collapse } : {}),
    d,
    b,
    ...(typeof ttl === "number" ? { ttl } : {}),
    sound: sound !== false,
    priority: priority === 5 ? 5 : 10,
    event: event === "end" ? "end" : "update",
  };
}

/** The id an invalid `p` is answered with: its own when it has one, so the desktop can match it. */
function idIn(body: unknown): string {
  const id = body !== null && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
  return typeof id === "string" && id.length <= PUSH_ID_LENGTH ? id : "";
}

/** When a room's notifications went out in the last hour, by a hash of each phone's address. */
type Sent = Map<string, number[]>;

/** Drops from `sent` what is an hour old at `now`. */
function forgetOld(sent: Sent, now: number) {
  for (const [phone, times] of sent) {
    const recent = times.filter((at) => now - at < HOUR_MS);
    if (recent.length > 0) sent.set(phone, recent);
    else sent.delete(phone);
  }
}

/** Whether one more notification, to `phone`, keeps a room within its limits. */
function allows(sent: Sent, phone: string, now: number): boolean {
  const all = [...sent.values()].flat();
  const lastMinute = (times: number[]) => times.filter((at) => now - at < MINUTE_MS).length;
  return (
    lastMinute(all) < PUSHES_A_MINUTE &&
    all.length < PUSHES_AN_HOUR &&
    lastMinute(sent.get(phone) ?? []) < PUSHES_TO_ONE_A_MINUTE &&
    (sent.has(phone) || sent.size < PHONES_AN_HOUR)
  );
}

/** What goes to Apple for `push`, all but the token. `now` is in seconds. */
function forApple(push: Push, topic: string, now: number) {
  const alert = push.type === "alert";
  const headers: Record<string, string> = {
    "apns-topic": alert ? topic : `${topic}.push-type.liveactivity`,
    "apns-push-type": push.type,
    "apns-priority": alert ? "10" : String(push.priority),
    // 0: Apple tries once, now, and keeps nothing.
    "apns-expiration": String(push.ttl === undefined ? 0 : now + push.ttl),
    "content-type": "application/json",
  };
  if (alert && push.collapse !== undefined) headers["apns-collapse-id"] = push.collapse;
  // Never a category: the phone sets its buttons only once it opened the sealed words.
  const body = alert
    ? {
        aps: {
          alert: OUTER_WORDS,
          ...(push.sound ? { sound: "default" } : {}),
          "mutable-content": 1,
        },
        ghost: { v: 1, d: push.d, b: push.b },
      }
    : {
        aps: {
          timestamp: now,
          event: push.event,
          "content-state": { d: push.d, b: push.b },
          ...(push.event === "end" ? { "dismissal-date": now } : {}),
        },
      };
  return { url: `${APPLE[push.env]}/3/device/${push.to}`, headers, body: JSON.stringify(body) };
}

/** One request to Apple with the token `jwt`: Apple's status, and its reason when it gave one. */
async function askApple(
  request: ReturnType<typeof forApple>,
  jwt: string,
): Promise<{ status: number; reason?: string }> {
  const response = await fetch(request.url, {
    method: "POST",
    headers: { authorization: `bearer ${jwt}`, ...request.headers },
    body: request.body,
    // Apple never redirects; the token goes nowhere else.
    redirect: "manual",
    signal: AbortSignal.timeout(APPLE_WAIT_MS),
  });
  const said = await response.text().catch(() => "");
  let reason: unknown;
  try {
    reason = (JSON.parse(said) as { reason?: unknown } | null)?.reason;
  } catch {
    // No body, as when Apple took the notification.
  }
  return typeof reason === "string"
    ? { status: response.status, reason }
    : { status: response.status };
}

/**
 * Sends `push` to Apple and says how it went. When Apple calls the token expired or invalid, a
 * newer one is asked for, and the notification goes once more with it.
 */
async function sendToApple(push: Push, env: Pushing): Promise<Pushed> {
  const signer = env.APNS.get(env.APNS.idFromName("apns"));
  const request = forApple(push, env.APNS_TOPIC, Math.floor(Date.now() / 1000));
  const jwt = await signer.token();
  let heard = await askApple(request, jwt);
  if (heard.status === 403 && STALE_TOKEN.has(heard.reason ?? "")) {
    const fresh = await signer.renew(jwt);
    if (fresh !== null && fresh !== jwt) heard = await askApple(request, fresh);
  }
  return {
    ok: heard.status === 200,
    status: heard.status,
    ...(heard.reason === undefined ? {} : { reason: heard.reason }),
    drop: heard.status === 410 || (heard.status === 400 && GONE_ADDRESS.has(heard.reason ?? "")),
  };
}

/** The token the relay shows Apple, and when it was made (`iat`, in seconds). */
interface Token {
  readonly jwt: string;
  readonly iat: number;
}

/**
 * A new token: an ES256 JWT of the push key's id, the team's and the time, signed with Apple's
 * push key. WebCrypto's ECDSA signature is already r and s side by side, as a JWT has it.
 */
async function signed(env: Env): Promise<Token> {
  const iat = Math.floor(Date.now() / 1000);
  // The key as Apple gives it, a PEM: the base64 between its two marker lines. A key pasted with
  // its line breaks written out as "\n" reads the same.
  const pem = (env.APNS_KEY ?? "").replace(/-----[A-Z ]+-----|\\n|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (char) => char.charCodeAt(0)),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const part = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const header = part({ alg: "ES256", kid: env.APNS_KEY_ID });
  const claims = part({ iss: env.APNS_TEAM_ID, iat });
  const input = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(input),
  );
  return { jwt: `${input}.${base64url(new Uint8Array(signature))}`, iat };
}

/**
 * The relay's one signer for Apple: a single object for the whole relay (`idFromName("apns")`).
 * Apple wants one token at a time, made at most every 20 minutes and shown for at most an hour;
 * a token for each computer would be refused (`TooManyProviderTokenUpdates`). The token is kept
 * in storage, so a restart does not make another.
 */
export class Apns extends DurableObject<Env> {
  /** The token kept, once storage was read (`#load`). */
  #kept?: Token;
  #loaded?: Promise<void>;
  /** The token being made: every ask while it is made waits for this one. */
  #making?: Promise<Token>;

  /** The token to send with: the one kept, until it is 50 minutes old. */
  async token(): Promise<string> {
    await this.#load();
    if (this.#making) return (await this.#making).jwt;
    const kept = this.#kept;
    if (kept && Date.now() - kept.iat * 1000 < TOKEN_MS) return kept.jwt;
    return (await this.#make()).jwt;
  }

  /**
   * Apple refused `refused` as expired or invalid: the token to send with once more. That is the
   * newer one when there is one, or a new one once `refused` is 20 minutes old. Null before then,
   * since Apple refuses tokens made more often.
   */
  async renew(refused: string): Promise<string | null> {
    await this.#load();
    if (this.#making) return (await this.#making).jwt;
    const kept = this.#kept;
    if (kept && kept.jwt !== refused) return kept.jwt;
    const renewAfter = Number(this.env.APNS_RENEW_MS) || RENEW_MS;
    if (kept && Date.now() - kept.iat * 1000 < renewAfter) return null;
    return (await this.#make()).jwt;
  }

  /** Reads the kept token from storage, once. */
  #load(): Promise<void> {
    this.#loaded ??= this.ctx.storage
      .get<Token>("token")
      .then((stored) => {
        this.#kept ??= stored;
      })
      .catch(() => {});
    return this.#loaded;
  }

  /** Makes a new token and keeps it, in memory and in storage. */
  #make(): Promise<Token> {
    this.#making ??= signed(this.env)
      .then(async (token) => {
        this.#kept = token;
        await this.ctx.storage.put("token", token);
        return token;
      })
      .finally(() => {
        this.#making = undefined;
      });
    return this.#making;
  }
}
