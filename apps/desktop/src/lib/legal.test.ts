import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  acceptedLegal,
  acceptLegal,
  currentLegal,
  LEGAL_DATE,
  LEGAL_VERSION,
  type LegalStorage,
  legalNotice,
  newerLegal,
} from "./legal";

function memory(
  initial: Record<string, string> = {},
): LegalStorage & { values: Record<string, string> } {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
}

const newer = { version: "2099-12-05", date: "December 5, 2099" };

describe("the Terms of Service and Privacy Policy notice", () => {
  it("shows once to a copy that never accepted them, and not after OK", () => {
    const store = memory();
    expect(legalNotice(store)?.title).toBe("Ghost has Terms of Service and a Privacy Policy");
    expect(legalNotice(store)?.detail).toMatch(/BASH\.AI LLC.*Using Ghost means you agree to them/);
    acceptLegal(store);
    expect(acceptedLegal(store)).toBe(LEGAL_VERSION);
    expect(legalNotice(store)).toBeNull();
  });

  it("says they changed to a copy that accepted an older version", () => {
    const store = memory({ "o7.legal.accepted": "2026-01-01" });
    expect(legalNotice(store)?.title).toBe("Ghost's Terms of Service and Privacy Policy changed");
  });

  it("still shows when storage cannot be read, and accepting never throws", () => {
    const broken: LegalStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(legalNotice(broken)).not.toBeNull();
    expect(() => acceptLegal(broken)).not.toThrow();
  });
});

describe("a version the owner publishes on the site", () => {
  it("asks again for a newer version, with its own date, and OK accepts that one", () => {
    const store = memory();
    acceptLegal(store);
    expect(legalNotice(store, newer)).toEqual({
      title: "Ghost's Terms of Service and Privacy Policy changed",
      detail: "From BASH.AI LLC, effective December 5, 2099. Using Ghost means you agree to them.",
    });
    acceptLegal(store, newer);
    expect(acceptedLegal(store)).toBe("2099-12-05");
    expect(legalNotice(store, newer)).toBeNull();
  });

  it("does not ask again where this launch has not heard of the newer version it accepted", () => {
    const store = memory({ "o7.legal.accepted": "2099-12-05" });
    expect(legalNotice(store)).toBeNull();
    // Nor does accepting what this build knows step the record back.
    acceptLegal(store);
    expect(acceptedLegal(store)).toBe("2099-12-05");
  });

  it("never takes an older or a broken version from the site over the one built in", () => {
    expect(currentLegal({ version: "2020-01-01", date: "January 1, 2020" })).toEqual({
      version: LEGAL_VERSION,
      date: LEGAL_DATE,
    });
    expect(currentLegal({ version: "soon", date: "x" }).version).toBe(LEGAL_VERSION);
    expect(currentLegal(newer)).toBe(newer);
    expect(currentLegal(null).version).toBe(LEGAL_VERSION);
  });

  it("orders versions by day, then by their number that day", () => {
    expect(newerLegal("2026-11-29-2", "2026-11-29")).toBe(true);
    expect(newerLegal("2026-11-29-10", "2026-11-29-9")).toBe(true);
    expect(newerLegal("2026-11-30", "2026-11-29-9")).toBe(true);
    expect(newerLegal("2026-11-29", "2026-11-29")).toBe(false);
    expect(newerLegal("2026-11-28", "2026-11-29")).toBe(false);
    expect(newerLegal("not a version", "2026-11-29")).toBe(false);
    expect(newerLegal("2026-11-29", "not a version")).toBe(true);
  });

  it("builds in the version the site was built with", () => {
    const site = JSON.parse(
      readFileSync(new URL("../../../web/app/legal/version.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(LEGAL_VERSION).toBe(site.version);
  });
});
