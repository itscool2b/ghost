import { commands, type WhatsNewStatus } from "../bindings";
import { BEFORE_WHATS_NEW } from "./whatsNewBefore";
import built from "./whatsNewData";

/**
 * What's new (owner, 30 November 2026: "whenever we make an update ... make a nice card or
 * something on boot ... showcasing what is new ... if they're updating multiple versions at a
 * time ... show them what's new"). After an update the window opens on a card of the changes this
 * version has that the person has not seen, however many versions they skipped in one go
 * (components/whatsNew/WhatsNew.tsx). The changes are the changelog's own lines, built in
 * (scripts/whats-new.mjs); what the person has seen is one small file in the data folder
 * (src-tauri/src/whats_new.rs). Nothing is fetched and nothing is sent.
 */

/** One change, as the changelog says it. */
export interface WhatsNewChange {
  /** The pull request that made it: the change's identity. */
  readonly pull: number;
  /** The day it merged, `YYYY-MM-DD` in US Eastern time. */
  readonly day: string;
  /** Its opening statement, with the full stop or colon that ends it. */
  readonly head: string;
  /** What follows the statement; empty when the line is one statement. */
  readonly rest: string;
}

/** The changelog as a build carries it. */
export interface WhatsNewData {
  /** The newest changes with their words, newest first. */
  readonly changes: readonly WhatsNewChange[];
  /** Every change this build has, by pull request, in order. */
  readonly known: readonly number[];
}

/** The most changes the card lists; the rest are counted, with the changelog a click away. */
export const SHOWN = 12;

/** What the card shows. */
export interface WhatsNew {
  /** The version running now. */
  readonly version: string;
  /** The version the person had before, when the record says. */
  readonly from: string | null;
  /** The new changes it lists, newest first. */
  readonly changes: readonly WhatsNewChange[];
  /** How many more new changes there are than it lists. */
  readonly more: number;
}

type Reply<T> = { status: "ok"; data: T } | { status: "error"; error: { message: string } };
async function value<T>(call: Promise<Reply<T>>): Promise<T> {
  const result = await call;
  if (result.status === "error") throw new Error(result.error.message);
  return result.data;
}

/** The record of what the person has seen, as Rust keeps it. */
export const whatsNewApi = {
  status: () => value(commands.whatsNewStatus()),
  seen: (changes: number[]) => value(commands.whatsNewSeen(changes)),
};
export type WhatsNewApi = {
  readonly status: () => Promise<WhatsNewStatus>;
  readonly seen: (changes: number[]) => Promise<unknown>;
};

/**
 * What the card shows at this launch, or null when there is nothing new. The person has seen what
 * the record lists. With no record yet, a profile that finished setup on an earlier launch is a
 * copy updating from a version before the card, which had what 0.16.1 listed; a copy in its first
 * setup is new to Ghost, and what is new to it is all of Ghost, which setup and the tour show.
 */
export function whatsNewFor(
  status: WhatsNewStatus,
  data: WhatsNewData,
  setUp: boolean,
): WhatsNew | null {
  const record = status.seen;
  if (data.known.length === 0 || (record === null && !setUp)) return null;
  const seen = new Set(record?.changes ?? BEFORE_WHATS_NEW);
  const fresh = new Set(data.known.filter((pull) => !seen.has(pull)));
  const changes = data.changes.filter((change) => fresh.has(change.pull)).slice(0, SHOWN);
  if (changes.length === 0) return null;
  return {
    version: status.current,
    from: record !== null && record.version !== status.current ? record.version : null,
    changes,
    more: fresh.size - changes.length,
  };
}

/** Whether the record already lists exactly this build's changes, for this version. */
function recorded(status: WhatsNewStatus, data: WhatsNewData): boolean {
  const seen = status.seen;
  return (
    seen !== null &&
    seen.version === status.current &&
    seen.changes.length === data.known.length &&
    data.known.every((pull, index) => seen.changes[index] === pull)
  );
}

/**
 * Reads what to show at this launch. With nothing new it records this build's changes at once, so
 * the next version counts from them; with something new, the card records them as it closes
 * (`markSeen`). A build without its changelog shows and records nothing.
 */
export async function loadWhatsNew(
  setUp: boolean,
  api: WhatsNewApi = whatsNewApi,
  data: WhatsNewData = built,
): Promise<WhatsNew | null> {
  if (data.known.length === 0) return null;
  const status = await api.status();
  const found = whatsNewFor(status, data, setUp);
  if (found === null && !recorded(status, data)) await api.seen([...data.known]);
  return found;
}

/** The person has seen this build's changes: the next version shows only what it adds. */
export function markSeen(
  api: WhatsNewApi = whatsNewApi,
  data: WhatsNewData = built,
): Promise<void> {
  if (data.known.length === 0) return Promise.resolve();
  return api.seen([...data.known]).then(() => undefined);
}

/** The card's one quiet line: how many changes, and since which version when that is known. */
export function whatsNewSummary(found: WhatsNew): string {
  const count = found.changes.length + found.more;
  const changes = `${count} ${count === 1 ? "change" : "changes"}`;
  return found.from === null ? `${changes} in this update` : `${changes} since ${found.from}`;
}
