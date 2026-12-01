import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SIGN_IN_POLL_MS, saysSignedIn, watchSignIn } from "./signInWatch";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A status check that answers each value in turn, then repeats the last. */
function answers(...values: (boolean | null | Error)[]) {
  let at = 0;
  return vi.fn(async () => {
    const value = values[Math.min(at, values.length - 1)];
    at += 1;
    if (value instanceof Error) throw value;
    return value ?? null;
  });
}

const tick = () => vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS);

it("finishes when the status check turns from signed out to signed in", async () => {
  const done = vi.fn();
  const signedIn = answers(false, false, true);
  watchSignIn({ signedIn, screen: () => [], done });
  await vi.advanceTimersByTimeAsync(0);
  expect(done).not.toHaveBeenCalled();
  await tick();
  expect(done).not.toHaveBeenCalled();
  await tick();
  expect(done).toHaveBeenCalledTimes(1);
  // It stops asking once it is done.
  await tick();
  await tick();
  expect(signedIn).toHaveBeenCalledTimes(3);
});

it("does not trust a check that already said signed in before the sign-in began", async () => {
  const done = vi.fn();
  let screen: string[] = ["Opening your browser…", "Paste code here if prompted > "];
  watchSignIn({ signedIn: answers(true), screen: () => screen, done });
  await vi.advanceTimersByTimeAsync(0);
  await tick();
  await tick();
  expect(done).not.toHaveBeenCalled();
  // Once the sign-in says it worked, the check's answer counts.
  screen = [...screen, "Login successful."];
  await tick();
  expect(done).toHaveBeenCalledTimes(1);
});

it("takes a check that could not tell at first, and survives one that throws", async () => {
  const done = vi.fn();
  watchSignIn({
    signedIn: answers(null, new Error("status failed"), false, true),
    screen: () => [],
    done,
  });
  await vi.advanceTimersByTimeAsync(0);
  await tick();
  await tick();
  expect(done).not.toHaveBeenCalled();
  await tick();
  expect(done).toHaveBeenCalledTimes(1);
});

it("never finishes on the sign-in's words alone", async () => {
  const done = vi.fn();
  watchSignIn({ signedIn: answers(false), screen: () => ["Login successful."], done });
  await vi.advanceTimersByTimeAsync(0);
  await tick();
  await tick();
  expect(done).not.toHaveBeenCalled();
});

it("stops when told to, even with a check in flight", async () => {
  const done = vi.fn();
  let release: (value: boolean) => void = () => {};
  const signedIn = vi
    .fn<() => Promise<boolean | null>>()
    .mockResolvedValueOnce(false)
    .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  const stop = watchSignIn({ signedIn, screen: () => [], done });
  await vi.advanceTimersByTimeAsync(0);
  await tick();
  stop();
  release(true);
  await tick();
  expect(done).not.toHaveBeenCalled();
  expect(signedIn).toHaveBeenCalledTimes(2);
});

it("reads the words agents print when a sign-in worked", () => {
  for (const line of [
    "Login successful.",
    "Successfully logged in",
    "Logged in as ada@example.com",
    "You are now signed in.",
    "Authentication complete. You may close this tab.",
    "Sign-in successful",
  ]) {
    expect(saysSignedIn(["Opening browser", line]), line).toBe(true);
  }
  for (const line of [
    "Paste code here if prompted > ",
    "Not logged in. Run claude auth login.",
    "Login failed: the code expired",
    "Sign in at https://example.com/device",
  ]) {
    expect(saysSignedIn([line]), line).toBe(false);
  }
});
