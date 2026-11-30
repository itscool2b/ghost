/**
 * A synthetic app updater for previews (`&app-update=<case>` on `?preview=agent-updates`).
 * Nothing is downloaded or installed. Like Rust's (src-tauri/src/updater.rs), Download reads the
 * release feed again before it fetches anything, and Install once more before anything stops.
 *
 * - `available`: a newer version is on offer; Update and restart downloads it in a second and a
 *   half, installs and ends on "restart to finish".
 * - `newer`: the pill offers 0.1.1571, but 0.1.1573 came out since the check that found it: the
 *   press downloads and installs 0.1.1573 straight away.
 * - `ready`: 0.1.1571 is downloaded and verified, and 0.1.1572 came out since: Install and restart
 *   fetches 0.1.1572 first, then installs it.
 * - `fail`: the first download fails as an invalid signature does; trying again passes.
 * - `busy`: installing waits once for work to finish, then passes.
 * - `current`: the app is up to date, so nothing shows.
 *
 * `document.body.dataset.appUpdateCalls` lists the operations asked for, in order.
 */
import type { UpdateStatus } from "../bindings";
import type { UpdatesApi } from "../lib/updates";

const TOTAL = 130 * 1_048_576;

const NOTES: Record<string, string> = {
  "0.1.1571":
    "The Update button. Ghost now looks for a newer version by itself and installs it when you choose.",
  "0.1.1572": "Updates go straight to the newest version.",
  "0.1.1573": "What's new opens after every update.",
};

export function fakeUpdates(kind: string): UpdatesApi {
  const current = kind === "current";
  let status: UpdateStatus = {
    channel: "stable",
    phase: current ? "idle" : kind === "ready" ? "ready" : "available",
    current_version: "0.1.1570",
    automatic: true,
    version: current ? null : "0.1.1571",
    notes: current ? null : (NOTES["0.1.1571"] ?? null),
    downloaded_bytes: 0,
    total_bytes: null,
    message: null,
  };
  /** The newest release the feed names now, and whether its package is downloaded. */
  const newest = current
    ? null
    : kind === "newer"
      ? "0.1.1573"
      : kind === "ready"
        ? "0.1.1572"
        : "0.1.1571";
  let downloaded = kind === "ready" ? "0.1.1571" : null;
  let failures = kind === "fail" ? 1 : 0;
  let waits = kind === "busy" ? 1 : 0;
  const calls: string[] = [];
  const called = (name: string) => {
    calls.push(name);
    document.body.dataset.appUpdateCalls = calls.join(",");
  };
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  /** Reads the feed: the newest release takes the status, its package kept only if downloaded. */
  const read = async () => {
    status = { ...status, phase: "checking", message: null };
    await pause(200);
    status = {
      ...status,
      phase: newest === null ? "idle" : downloaded === newest ? "ready" : "available",
      version: newest,
      notes: newest === null ? null : (NOTES[newest] ?? null),
      downloaded_bytes: 0,
      total_bytes: null,
    };
  };
  /** Fetches the newest package, or fails as a bad signature does. */
  const fetch = async () => {
    status = { ...status, phase: "downloading", total_bytes: TOTAL, downloaded_bytes: 0 };
    for (let step = 1; step <= 6; step++) {
      await pause(250);
      status = { ...status, downloaded_bytes: Math.round((TOTAL * step) / 6) };
    }
    if (failures > 0) {
      failures--;
      const message = "The update signature or signed version is invalid. Nothing was installed.";
      status = { ...status, phase: "failed", message };
      throw new Error(message);
    }
    downloaded = newest;
    status = { ...status, phase: "ready", message: null };
  };
  return {
    status: async () => structuredClone(status),
    check: async () => {
      called("check");
      await read();
      return structuredClone(status);
    },
    download: async () => {
      called("download");
      await read();
      if (status.phase === "available") await fetch();
      return structuredClone(status);
    },
    install: async () => {
      called("install");
      await read();
      if (status.phase === "available") await fetch();
      if (status.phase === "idle") return structuredClone(status);
      if (waits > 0) {
        waits--;
        status = {
          ...status,
          phase: "waiting_for_idle",
          message: "Wait for Git changes and agent updates to finish, then retry installation.",
        };
        return structuredClone(status);
      }
      status = { ...status, phase: "installing", message: null };
      await pause(900);
      status = {
        ...status,
        phase: "restart_required",
        message: "Preview: nothing was installed.",
      };
      return structuredClone(status);
    },
  };
}
