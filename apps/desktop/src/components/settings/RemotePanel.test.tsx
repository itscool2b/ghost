import { describe, expect, it } from "vitest";
import { asked, hermesCommand } from "./RemoteBotDialog";
import { newSecret } from "./RemoteCallback";
import { deviceApp, deviceNotifications, told, usage } from "./RemotePanel";

describe("a bot link's use, as its row says it", () => {
  it("says nothing before the first call", () => {
    expect(usage({ calls: 0, failed: 0 })).toBe("");
  });
  it("counts calls, and failures only when there are some", () => {
    expect(usage({ calls: 1, failed: 0 })).toBe(" · 1 call");
    expect(usage({ calls: 14, failed: 0 })).toBe(" · 14 calls");
    expect(usage({ calls: 14, failed: 3 })).toBe(" · 14 calls, 3 failed");
  });
});

describe("a bot link's call-back, as its row says it", () => {
  const callback = { kind: "grok", address: "https://api.example.com", channel: null, to: null };
  it("says nothing when the link is told nowhere", () => {
    expect(told({ callback: null })).toBe("");
  });
  it("names the host it tells, never more of the address", () => {
    expect(told({ callback: { ...callback, last: null } })).toBe(" · tells api.example.com");
    expect(
      told({ callback: { ...callback, last: { at: 1, ok: true, detail: "Delivered." } } }),
    ).toBe(" · tells api.example.com");
  });
  it("says so when the last message was not delivered", () => {
    expect(
      told({ callback: { ...callback, last: { at: 1, ok: false, detail: "Refused." } } }),
    ).toBe(" · call back failed");
  });
});

describe("Ghost for iPhone, as its row says it", () => {
  const now = 1_000_000_000;
  it("names the app and its version, and nothing for a browser", () => {
    expect(deviceApp({ kind: "ios", app_version: "1.0" })).toBe(" · Ghost for iPhone 1.0");
    expect(deviceApp({ kind: "ios", app_version: null })).toBe(" · Ghost for iPhone");
    expect(deviceApp({ kind: "browser", app_version: null })).toBe("");
  });
  it("says whether it hears from this computer, and when it last did", () => {
    expect(deviceNotifications({ kind: "ios", notifications: false }, now)).toBe(
      " · Notifications off",
    );
    expect(deviceNotifications({ kind: "ios", notifications: true, last_push: null }, now)).toBe(
      " · Notifications on",
    );
    expect(
      deviceNotifications({ kind: "ios", notifications: true, last_push: now - 3 * 60_000 }, now),
    ).toBe(" · Notifications on · Last notification 3 min ago");
    // A copy of the service from before notifications says nothing of them: off.
    expect(deviceNotifications({ kind: "ios" }, now)).toBe(" · Notifications off");
    expect(deviceNotifications({ kind: "browser", notifications: true }, now)).toBe("");
  });
});

describe("what a bot link asks for", () => {
  it("asks for nothing that was not chosen", () => {
    expect(asked("chats", false, false)).toEqual({
      level: "chats",
      approve: false,
      fullAccess: false,
    });
    expect(asked("full", false, false)).toEqual({
      level: "full",
      approve: false,
      fullAccess: false,
    });
  });
  it("never asks a read-only link to approve or to have full access, whatever was ticked", () => {
    expect(asked("read", true, true)).toEqual({ level: "read", approve: false, fullAccess: false });
  });
  it("keeps full access for full control alone", () => {
    expect(asked("chats", true, true)).toEqual({
      level: "chats",
      approve: true,
      fullAccess: false,
    });
    expect(asked("full", true, true)).toEqual({ level: "full", approve: true, fullAccess: true });
    // The two are separate choices, as the service keeps them.
    expect(asked("full", false, true)).toEqual({ level: "full", approve: false, fullAccess: true });
  });
});

describe("Hermes on this computer", () => {
  it("gets one command that names the link's file and never the address", () => {
    const program = String.raw`C:\Program Files\Ghost\ghost.exe`;
    const file = String.raw`C:\Users\you\AppData\Local\Ghost\links\b1.link`;
    expect(hermesCommand(program, file)).toBe(
      `hermes mcp add ghost --command "${program}" --args --ghost-bot-helper --link-file "${file}"`,
    );
    // The address is a secret, and this command is pasted into a terminal: it names only the file.
    expect(hermesCommand(program, file)).not.toMatch(/https?:/);
    // What follows --args is the helper's whole command line, so it comes last.
    expect(hermesCommand("/usr/bin/ghost", "/home/you/links/b1.link")).toMatch(
      / --args --ghost-bot-helper --link-file "\/home\/you\/links\/b1\.link"$/,
    );
  });
  it("makes a call-back secret that is new each time", () => {
    const [first, second] = [newSecret(), newSecret()];
    expect(first).toMatch(/^[0-9a-f]{48}$/);
    expect(second).not.toBe(first);
  });
});
