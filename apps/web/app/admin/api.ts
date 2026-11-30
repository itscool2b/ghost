/**
 * The admin page's calls to the site's Worker (`apps/web-worker/src/web.rs`, `/api/admin/*`).
 * Every call is same-origin; a change, signing in included, is a JSON POST, which the Worker
 * refuses from any other origin. The session is a cookie the page's scripts cannot read.
 */

export class AdminError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/admin/${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AdminError("The site did not answer. Check the connection and try again.", 0);
  }
  const text = await response.text();
  let value: unknown = null;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    value = null;
  }
  if (!response.ok) {
    const message =
      value && typeof value === "object" && "error" in value && typeof value.error === "string"
        ? value.error
        : `The site answered ${response.status}.`;
    throw new AdminError(message, response.status);
  }
  return value as T;
}

export interface AdminState {
  readonly signedIn: boolean;
  /** The site has the owner's username and password (its `ADMIN_LOGIN` secret). */
  readonly configured: boolean;
}

export interface LegalDocument {
  readonly body: string;
  readonly version: string;
  /** `YYYY-MM-DD`. */
  readonly effective: string;
  /** "November 29, 2026". */
  readonly date: string;
  readonly publishedAt: number | null;
  /** The text the site was built with: nothing published yet. */
  readonly builtIn: boolean;
}

export interface LegalRevision {
  readonly id: number;
  readonly doc: "terms" | "privacy";
  readonly version: string;
  readonly date: string;
  readonly material: boolean;
  readonly publishedAt: number;
}

export interface LegalState {
  readonly version: string;
  readonly date: string;
  /** Today in US Eastern time, `YYYY-MM-DD`. */
  readonly today: string;
  readonly documents: { readonly terms: LegalDocument; readonly privacy: LegalDocument };
  readonly history: readonly LegalRevision[];
}

export interface Share {
  readonly name: string;
  readonly n: number;
}

export interface Stats {
  /** The days the series cover, oldest first, `YYYY-MM-DD`. */
  readonly days: readonly string[];
  readonly site: {
    readonly download: readonly number[];
    readonly ran: readonly number[];
    readonly installed: readonly number[];
    readonly totals: {
      readonly download: number;
      readonly ran: number;
      readonly installed: number;
    };
    readonly downloads_by_system: readonly Share[];
    readonly copies_by_system: readonly Share[];
    readonly copies_by_version: readonly Share[];
  } | null;
  /** Whether a Cloudflare token is kept. */
  readonly cloudflare: boolean;
  readonly traffic: {
    readonly page_views: readonly number[];
    readonly visitors: readonly number[];
    readonly requests: readonly number[];
    readonly bytes: readonly number[];
    readonly threats: readonly number[];
    readonly countries: readonly Share[];
  } | null;
  readonly trafficError: string | null;
  readonly github: {
    readonly stars: number;
    readonly forks: number;
    readonly watchers: number;
    readonly open_issues: number;
    readonly releases: readonly {
      readonly tag: string;
      readonly published: string;
      readonly files: number;
      readonly checks: number;
    }[];
  } | null;
  readonly githubError: string | null;
}

export const admin = {
  state: () => call<AdminState>("state"),
  legal: () => call<LegalState>("legal"),
  revision: (id: number) =>
    call<{ id: number; doc: string; body: string }>(`legal/revision?id=${encodeURIComponent(id)}`),
  publish: (doc: "terms" | "privacy", body: string, material: boolean, effective: string) =>
    call<LegalState>("legal", { doc, body, material, effective }),
  stats: () => call<Stats>("stats"),
  cloudflare: (token: string | null) => call<{ cloudflare: boolean }>("cloudflare", { token }),
  signOut: () => call<{ signedIn: false }>("sign-out", {}),
  signIn: (username: string, password: string) =>
    call<{ signedIn: true }>("sign-in", { username, password }),
};
