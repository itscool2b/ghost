import { useEffect, useState } from "react";
import { commands, type PublishedLegal } from "../bindings";
import { inTauri } from "./ipc";

/**
 * Ghost's Terms of Service and Privacy Policy, published by BASH.AI LLC on onghost.dev (owner, 25 November
 * 2026). Setup's first page says that continuing accepts them; a copy that finished setup before
 * they were published, or before they last changed materially, shows one notice with both links
 * (both documents promise "an in-app notice" for material changes). See docs/developing-in-ghost.md
 * ("Terms and Privacy").
 *
 * Since 30 November 2026 the owner publishes both from the site's admin page (docs/admin.md), and a
 * material change takes a new version there. The app reads that version from the site
 * (src-tauri/src/legal_check.rs) and asks for the newer of it and the version compiled in below.
 */

/**
 * The documents' version as this build knows them: their effective date, and a number after it
 * when a second version takes effect the same day (version 2 of 26 November 2026 followed that
 * morning's change by hours). It matches `apps/web/app/legal/version.json`, the version the site
 * was built with; a version the owner publishes later comes from the site.
 */
export const LEGAL_VERSION = "2026-11-29";
/** The same date as people read it. */
export const LEGAL_DATE = "November 29, 2026";

export const TERMS_URL = "https://onghost.dev/terms";
export const PRIVACY_URL = "https://onghost.dev/privacy";
export const OPERATOR = "BASH.AI LLC";
export const COPYRIGHT = `© 2026 ${OPERATOR}. All rights reserved.`;

const KEY = "o7.legal.accepted";

export interface LegalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): LegalStorage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

/** A version as its day and its number that day, for ordering; null when it is not one. */
function parts(version: string): readonly [string, number] | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:-([1-9]\d{0,3}))?$/.exec(version);
  if (!match?.[1]) return null;
  return [match[1], match[2] ? Number(match[2]) : 1];
}

/** Whether version `a` is newer than version `b`. A version that is not one is never newer. */
export function newerLegal(a: string, b: string): boolean {
  const left = parts(a);
  const right = parts(b);
  if (!left) return false;
  if (!right) return true;
  return left[0] > right[0] || (left[0] === right[0] && left[1] > right[1]);
}

/** The documents in force: the newer of the version compiled in and the one the site publishes. */
export function currentLegal(published: PublishedLegal | null = null): {
  readonly version: string;
  readonly date: string;
} {
  return published && newerLegal(published.version, LEGAL_VERSION)
    ? published
    : { version: LEGAL_VERSION, date: LEGAL_DATE };
}

/** How often a window rereads what the site last said (the app asks the site with its update checks). */
const READ_MS = 10 * 60_000;

/**
 * The documents' version the site publishes, as this launch last heard it: `refresh` asks the site
 * now (setup's first page). None outside the app, before the site has answered, or offline.
 */
export function usePublishedLegal(refresh: boolean): PublishedLegal | null {
  const [published, setPublished] = useState<PublishedLegal | null>(null);
  useEffect(() => {
    if (!inTauri()) return;
    let live = true;
    const read = (now: boolean) =>
      (now ? commands.legalRefresh() : commands.legalPublished()).then(
        (next) => {
          if (live && next)
            setPublished((before) =>
              before?.version === next.version && before.date === next.date ? before : next,
            );
        },
        () => undefined,
      );
    void read(refresh);
    const timer = setInterval(() => void read(false), READ_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [refresh]);
  return published;
}

/** The version this copy last accepted, `null` when it never did. */
export function acceptedLegal(store: LegalStorage | null = storage()): string | null {
  try {
    return store?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

/** The person accepted the documents in force (setup's first page, or the notice's OK). */
export function acceptLegal(
  store: LegalStorage | null = storage(),
  published: PublishedLegal | null = null,
): void {
  try {
    const current = currentLegal(published).version;
    // Never step back: a newer version accepted earlier stays accepted.
    const accepted = store?.getItem(KEY) ?? null;
    if (accepted !== null && !newerLegal(current, accepted) && parts(accepted)) return;
    store?.setItem(KEY, current);
  } catch {
    /* A full or blocked storage shows the notice again next time, which is harmless. */
  }
}

/**
 * What the notice says, or `null` when this copy already accepted the documents in force, or a
 * newer version than this launch has heard of (accepted while the site answered, read now
 * offline).
 */
export function legalNotice(
  store: LegalStorage | null = storage(),
  published: PublishedLegal | null = null,
): { readonly title: string; readonly detail: string } | null {
  const accepted = acceptedLegal(store);
  const current = currentLegal(published);
  if (accepted !== null && parts(accepted) && !newerLegal(current.version, accepted)) return null;
  return {
    title:
      accepted === null
        ? "Ghost has Terms of Service and a Privacy Policy"
        : "Ghost's Terms of Service and Privacy Policy changed",
    detail: `From ${OPERATOR}, effective ${current.date}. Using Ghost means you agree to them.`,
  };
}
