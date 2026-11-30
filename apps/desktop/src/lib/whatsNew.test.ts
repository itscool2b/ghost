import { describe, expect, it } from "vitest";
import type { WhatsNewStatus } from "../bindings";
import {
  loadWhatsNew,
  markSeen,
  SHOWN,
  type WhatsNewApi,
  type WhatsNewData,
  whatsNewFor,
  whatsNewSummary,
} from "./whatsNew";
import { BEFORE_WHATS_NEW } from "./whatsNewBefore";

const change = (pull: number) => ({
  pull,
  day: "2026-11-30",
  head: `Change ${pull}.`,
  rest: `What change ${pull} does.`,
});

/** A changelog of `pulls`, newest first, every one with its words. */
const data = (...pulls: number[]): WhatsNewData => ({
  changes: [...pulls].sort((a, b) => b - a).map(change),
  known: [...pulls].sort((a, b) => a - b),
});

const status = (seen: WhatsNewStatus["seen"], current = "0.18.0"): WhatsNewStatus => ({
  current,
  seen,
});

describe("what the card shows", () => {
  it("shows the changes this version has that the person has not seen, newest first", () => {
    const found = whatsNewFor(
      status({ version: "0.17.0", changes: [240, 246] }),
      data(240, 246, 250, 251),
      true,
    );
    expect(found).toEqual({
      version: "0.18.0",
      from: "0.17.0",
      changes: [change(251), change(250)],
      more: 0,
    });
  });

  it("shows every change of a skipped run of versions in one card, a dozen at most", () => {
    const pulls = Array.from({ length: 40 }, (_, index) => 300 + index);
    const found = whatsNewFor(
      status({ version: "0.12.0", changes: pulls.slice(0, 10) }),
      data(...pulls),
      true,
    );
    expect(found?.changes).toHaveLength(SHOWN);
    expect(found?.changes[0]?.pull).toBe(339);
    expect(found?.more).toBe(30 - SHOWN);
    expect(found && whatsNewSummary(found)).toBe("30 changes since 0.12.0");
  });

  it("shows nothing when nothing is new", () => {
    expect(
      whatsNewFor(status({ version: "0.17.0", changes: [240, 246] }), data(240, 246), true),
    ).toBeNull();
    // Nor after going back to an older version.
    expect(
      whatsNewFor(status({ version: "0.18.0", changes: [240, 246, 250] }), data(240, 246), true),
    ).toBeNull();
  });

  it("takes a copy with no record that set up before for one updating from 0.16.1", () => {
    const found = whatsNewFor(status(null, "0.17.0"), data(...BEFORE_WHATS_NEW, 247), true);
    expect(found?.changes.map((c) => c.pull)).toEqual([247]);
    expect(found?.from).toBeNull();
    expect(found && whatsNewSummary(found)).toBe("1 change in this update");
  });

  it("shows nothing to a copy in its first setup: all of Ghost is new to it", () => {
    expect(whatsNewFor(status(null, "0.17.0"), data(...BEFORE_WHATS_NEW, 247), false)).toBeNull();
  });

  it("names no earlier version when the record is this version's own", () => {
    const found = whatsNewFor(status({ version: "0.18.0", changes: [240] }), data(240, 250), true);
    expect(found?.from).toBeNull();
  });

  it("shows nothing from a build without its changelog, or with no words for what is new", () => {
    expect(whatsNewFor(status(null), { changes: [], known: [] }, true)).toBeNull();
    const wordless: WhatsNewData = { changes: [change(250)], known: [240, 245, 250] };
    expect(
      whatsNewFor(status({ version: "0.17.0", changes: [240, 250] }), wordless, true),
    ).toBeNull();
  });
});

describe("the record", () => {
  const api = (seen: WhatsNewStatus["seen"], current = "0.18.0") => {
    const recorded: number[][] = [];
    const fake: WhatsNewApi = {
      status: async () => status(seen, current),
      seen: async (changes) => {
        recorded.push(changes);
        return null;
      },
    };
    return { fake, recorded };
  };

  it("records this version's changes at once when there is nothing to show", async () => {
    const { fake, recorded } = api(null);
    expect(await loadWhatsNew(false, fake, data(240, 246))).toBeNull();
    expect(recorded).toEqual([[240, 246]]);
  });

  it("writes nothing when the record already says exactly this", async () => {
    const { fake, recorded } = api({ version: "0.18.0", changes: [240, 246] });
    expect(await loadWhatsNew(true, fake, data(240, 246))).toBeNull();
    expect(recorded).toEqual([]);
  });

  it("leaves the record for the card to write once it has been seen", async () => {
    const { fake, recorded } = api({ version: "0.17.0", changes: [240] });
    const found = await loadWhatsNew(true, fake, data(240, 246));
    expect(found?.changes.map((c) => c.pull)).toEqual([246]);
    expect(recorded).toEqual([]);
    await markSeen(fake, data(240, 246));
    expect(recorded).toEqual([[240, 246]]);
  });

  it("records nothing from a build without its changelog", async () => {
    const { fake, recorded } = api(null);
    expect(await loadWhatsNew(true, fake, { changes: [], known: [] })).toBeNull();
    await markSeen(fake, { changes: [], known: [] });
    expect(recorded).toEqual([]);
  });
});

describe("the baseline", () => {
  it("lists Ghost 0.16.1's changes once each, in order", () => {
    expect(BEFORE_WHATS_NEW).toHaveLength(193);
    expect(new Set(BEFORE_WHATS_NEW).size).toBe(BEFORE_WHATS_NEW.length);
    expect([...BEFORE_WHATS_NEW].sort((a, b) => a - b)).toEqual(BEFORE_WHATS_NEW);
    expect(BEFORE_WHATS_NEW.at(-1)).toBe(246);
  });
});
