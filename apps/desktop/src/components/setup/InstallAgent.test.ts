import { expect, it } from "vitest";
import { installVerdict } from "./InstallAgent";

it("says the agent is ready only when detection finds it", () => {
  expect(
    installVerdict("Claude Code", 0, true, {
      state: "ready",
      version: "Claude Code 2.1.310",
      path: "C:/Users/me/AppData/Roaming/npm/claude.cmd",
    }),
  ).toEqual({ ok: true, message: "Claude Code 2.1.310 is ready. Sign in is next." });
  // A version Ghost could not read still names the agent.
  expect(installVerdict("Pi", 0, true, { state: "ready", version: null, path: "pi" }).message).toBe(
    "Pi is ready. Sign in is next.",
  );
});

it("does not call a clean npm exit a success when the agent is still not there", () => {
  const missing = installVerdict("Codex", 0, true, {
    state: "missing",
    reason: "codex was not found on your PATH.",
  });
  expect(missing).toEqual({
    ok: false,
    message:
      "The installer finished, but Ghost cannot start Codex: codex was not found on your PATH.",
  });
  const broken = installVerdict("Grok Build", 0, true, {
    state: "broken",
    reason: "The shell shim has no supported package bin.",
  });
  expect(broken.ok).toBe(false);
  expect(broken.message).toContain("Ghost cannot start Grok Build");
});

it("reports a failed or interrupted installer by its exit, and a failed check as one", () => {
  const still = { state: "missing", reason: "pi was not found on your PATH." } as const;
  expect(installVerdict("Pi", 243, true, still)).toEqual({
    ok: false,
    message: "The installation stopped with code 243. Its last lines below say why.",
  });
  expect(installVerdict("Pi", null, true, still)).toEqual({
    ok: false,
    message: "The installation stopped before it finished.",
  });
  // The agents could not be detected again: the old "missing" is not evidence either way.
  expect(installVerdict("Pi", 0, false, still)).toEqual({
    ok: false,
    message:
      "The installer finished, but Ghost could not check for Pi just now. Close this and choose Refresh.",
  });
  // An agent that is there counts even when the installer complained on its way out.
  expect(
    installVerdict("Pi", 1, true, { state: "ready", version: "Pi 1.0.2", path: "pi" }).ok,
  ).toBe(true);
});

it("falls back to the exit code where no agent list is shown", () => {
  expect(installVerdict("Pi", 0, true, undefined)).toEqual({
    ok: true,
    message: "The installer finished.",
  });
  expect(installVerdict("Pi", 0, true, { state: "checking" })).toEqual({
    ok: true,
    message: "The installer finished.",
  });
});
