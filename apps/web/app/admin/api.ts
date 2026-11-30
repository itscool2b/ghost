/**
 * The admin page's calls to the site's Worker (`apps/web-worker/src/web.rs`, `/api/admin/*`), and
 * the browser's passkey ceremonies. Every call is same-origin; a change is a JSON POST, which the
 * Worker refuses from any other origin. The session is a cookie the page's scripts cannot read.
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
  /** No passkey exists yet, so the setup code can make the first. */
  readonly canSetUp: boolean;
  readonly passkeys?: number;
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
  /** Makes the first passkey with the setup code. */
  setUp: async (code: string) => {
    const options = await call<CreationOptions>("setup", { code });
    return register(options);
  },
  /** Adds another passkey, signed in. */
  addPasskey: async () => {
    const options = await call<CreationOptions>("passkey", {});
    return register(options);
  },
  signIn: async () => {
    const options = await call<{ challenge: string; rpId: string; allow: string[] }>(
      "challenge",
      {},
    );
    const credential = await ceremony(() =>
      navigator.credentials.get({
        publicKey: {
          challenge: bytes(options.challenge),
          rpId: options.rpId,
          allowCredentials: options.allow.map((id) => ({ type: "public-key", id: bytes(id) })),
          userVerification: "required",
          timeout: 120_000,
        },
      }),
    );
    const response = credential.response as AuthenticatorAssertionResponse;
    return call<{ signedIn: true }>("sign-in", {
      id: text(credential.rawId),
      clientData: text(response.clientDataJSON),
      authenticatorData: text(response.authenticatorData),
      signature: text(response.signature),
    });
  },
};

interface CreationOptions {
  readonly challenge: string;
  readonly rp: { readonly id: string; readonly name: string };
  readonly user: { readonly id: string; readonly name: string; readonly displayName: string };
  readonly exclude: readonly string[];
}

async function register(options: CreationOptions) {
  const credential = await ceremony(() =>
    navigator.credentials.create({
      publicKey: {
        challenge: bytes(options.challenge),
        rp: options.rp,
        user: { ...options.user, id: bytes(options.user.id) },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        excludeCredentials: options.exclude.map((id) => ({ type: "public-key", id: bytes(id) })),
        attestation: "none",
        timeout: 120_000,
      },
    }),
  );
  const response = credential.response as AuthenticatorAttestationResponse;
  const key = response.getPublicKey?.();
  if (!key || typeof response.getAuthenticatorData !== "function")
    throw new AdminError(
      "This browser cannot hand over a passkey's key. Use a current Chrome, Edge, Safari or Firefox.",
      0,
    );
  return call<{ signedIn: true }>("register", {
    id: text(credential.rawId),
    clientData: text(response.clientDataJSON),
    authenticatorData: text(response.getAuthenticatorData()),
    publicKey: text(key),
    algorithm: response.getPublicKeyAlgorithm(),
  });
}

/** Runs a passkey ceremony, saying in plain words why it did not finish. */
async function ceremony(run: () => Promise<Credential | null>): Promise<PublicKeyCredential> {
  if (typeof window === "undefined" || !window.PublicKeyCredential)
    throw new AdminError(
      "This browser has no passkeys. Use a current Chrome, Edge, Safari or Firefox.",
      0,
    );
  try {
    const credential = await run();
    if (!credential) throw new AdminError("No passkey was chosen.", 0);
    return credential as PublicKeyCredential;
  } catch (failure) {
    if (failure instanceof AdminError) throw failure;
    const name = failure instanceof DOMException ? failure.name : "";
    throw new AdminError(
      name === "NotAllowedError"
        ? "The passkey was not used: it was cancelled, or it took too long."
        : name === "InvalidStateError"
          ? "That passkey is already set up here."
          : "The passkey did not work. Try again.",
      0,
    );
  }
}

function bytes(base64url: string): ArrayBuffer {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out.buffer;
}

function text(buffer: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
