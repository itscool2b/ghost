import { describe, expect, it, vi } from "vitest";
import type { AgentEntry, AgentUpdateState, ChatSummary, HarnessStatus } from "../bindings";
import {
  type AgentUpdate,
  availableUpdates,
  UpdateNotices,
  updateLine,
  updateRunning,
  waitsFor,
  workingChats,
} from "./agentUpdates";

const agent = (
  id: string,
  harness: HarnessStatus | null,
  path?: string,
  update: AgentUpdateState | null = null,
): AgentEntry =>
  ({
    id,
    name: id === "claude" ? "Claude Code" : id,
    harness,
    installation: path ? { launch_path: path, version: "2.1.310" } : null,
    update,
  }) as unknown as AgentEntry;

const available = (version: string, latest: string): HarnessStatus => ({
  state: "update_available",
  version,
  latest,
  source: "npm",
  checked_at: 1,
});

const current = (version: string): HarnessStatus => ({
  state: "up_to_date",
  version,
  checked_at: 1,
});

describe("agent updates", () => {
  it("lists only agents with a newer release, keyed by that release", () => {
    const updates = availableUpdates([
      agent("claude", available("2.1.310", "2.1.400"), "C:\\bin\\claude.exe"),
      agent("codex", current("1.0.0")),
      agent("pi", { state: "unknown", version: "0.3.0", reason: "Offline." }),
      agent("cursor", { state: "checking" }),
      agent("grok", { state: "not_installed" }),
      agent("hermes", null),
    ]);
    expect(updates).toEqual([
      {
        agentId: "claude",
        name: "Claude Code",
        version: "2.1.310",
        latest: "2.1.400",
        path: "C:\\bin\\claude.exe",
        run: null,
        key: "claude@2.1.400",
      },
    ]);
    expect(availableUpdates(null)).toEqual([]);
  });

  it("keeps an agent in the panel while its update waits, runs and ends", () => {
    const path = "C:\\bin\\claude.exe";
    // Detection reads it again while it updates: the notice keeps its key, so it stays put.
    const queued = availableUpdates([
      agent("claude", available("2.1.310", "2.1.400"), path, {
        state: "queued",
        behind: "Grok Build",
        since: 5,
      }),
    ]);
    expect(queued.map((update) => update.key)).toEqual(["claude@2.1.400"]);
    // An update asked for without a newer release known still shows while it runs.
    const running = availableUpdates([
      agent("claude", current("2.1.310"), path, { state: "updating", since: 5 }),
    ]);
    expect(running.map((update) => update.key)).toEqual(["claude@update"]);
    // A finished update is news of its own until it is put away.
    const updated = availableUpdates([
      agent("claude", current("2.1.400"), path, {
        state: "updated",
        from: "2.1.310",
        to: "2.1.400",
        at: 9,
      }),
    ]);
    expect(updated.map((update) => update.key)).toEqual(["claude@updated:2.1.400"]);
    // A failure stays in sight while detection has nothing newer to say.
    const failed = availableUpdates([
      agent("claude", { state: "checking" }, path, { state: "failed", message: "No.", at: 9 }),
    ]);
    expect(failed.map((update) => update.key)).toEqual(["claude@failed:9"]);
    // An update that changed nothing shows only while the release is still newer.
    expect(
      availableUpdates([
        agent("claude", current("2.1.310"), path, {
          state: "unchanged",
          version: "2.1.310",
          at: 9,
        }),
      ]),
    ).toEqual([]);
  });

  it("puts away a failure once the agent reads up to date", () => {
    expect(
      availableUpdates([
        agent("claude", current("2.1.400"), "C:\\bin\\claude.exe", {
          state: "failed",
          message: "The vendor's command failed with exit code 1.",
          at: 9,
        }),
      ]),
    ).toEqual([]);
  });

  it("says what each state of the update means", () => {
    const base: AgentUpdate = {
      agentId: "claude",
      name: "Claude Code",
      version: "2.1.310",
      latest: "2.1.400",
      path: "C:\\bin\\claude.exe",
      run: null,
      key: "claude@2.1.400",
    };
    expect(updateLine(base)).toEqual({
      title: "Claude Code 2.1.400 is available",
      detail: "You have 2.1.310.",
      failed: false,
    });
    expect(updateLine({ ...base, run: { state: "queued", behind: "Pi", since: 1 } })).toMatchObject(
      {
        title: "Updating Claude Code to 2.1.400",
        detail: "Starts when the Pi update finishes.",
      },
    );
    expect(updateLine({ ...base, run: { state: "updating", since: 1 } })).toMatchObject({
      title: "Updating Claude Code to 2.1.400",
      detail: "From 2.1.310.",
    });
    expect(
      updateLine({
        ...base,
        latest: null,
        run: { state: "updated", from: "2.1.310", to: "2.1.400", at: 2 },
      }),
    ).toEqual({ title: "Claude Code updated to 2.1.400", detail: "From 2.1.310.", failed: false });
    expect(
      updateLine({ ...base, run: { state: "failed", message: "It is in use.", at: 2 } }),
    ).toEqual({
      title: "Claude Code 2.1.400 is available",
      detail: "The update failed. It is in use.",
      failed: true,
    });
    expect(
      updateLine({ ...base, run: { state: "unchanged", version: "2.1.310", at: 2 } }).detail,
    ).toMatch(/^The update finished, but Ghost still finds 2\.1\.310 at C:\\bin\\claude\.exe\./);
  });

  it("knows an update that waits its turn or runs from one that ended", () => {
    expect(updateRunning({ state: "queued", behind: "Pi", since: 1 })).toBe(true);
    expect(updateRunning({ state: "updating", since: 1 })).toBe(true);
    expect(updateRunning({ state: "failed", message: "No.", at: 1 })).toBe(false);
    expect(updateRunning(null)).toBe(false);
  });

  it("counts the agent's chats with a turn under way, and no others", () => {
    const chat = (agent_id: string, status: ChatSummary["status"]) =>
      ({ agent_id, status }) as ChatSummary;
    const chats = [
      chat("claude", "running"),
      chat("claude", "starting"),
      chat("claude", "ready"),
      chat("claude", "stopped"),
      chat("codex", "running"),
    ];
    expect(workingChats(chats, "claude")).toBe(2);
    expect(workingChats(null, "claude")).toBe(0);
    expect(waitsFor(0)).toBeNull();
    expect(waitsFor(1)).toBe("Update once its working chat finishes.");
    expect(waitsFor(2)).toBe("Update once its 2 working chats finish.");
  });

  it("remembers a dismissed release for this run, telling its listeners once", () => {
    const notices = new UpdateNotices();
    const listener = vi.fn();
    notices.subscribe(listener);
    const before = notices.getSnapshot();
    notices.dismiss("claude@2.1.400");
    notices.dismiss("claude@2.1.400");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(notices.getSnapshot()).not.toBe(before);
    expect(notices.getSnapshot().has("claude@2.1.400")).toBe(true);
    // A newer release is a new notice.
    expect(notices.getSnapshot().has("claude@2.1.401")).toBe(false);
    // Several at once tell the listeners once.
    notices.dismissAll(["claude@updated:2.1.400", "pi@updated:0.10.1", "claude@2.1.400"]);
    expect(listener).toHaveBeenCalledTimes(2);
    // A restart starts with nothing dismissed.
    expect(new UpdateNotices().getSnapshot().size).toBe(0);
  });
});
