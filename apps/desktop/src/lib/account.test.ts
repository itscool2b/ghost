import { describe, expect, it } from "vitest";
import type { AccountStatus } from "../bindings";
import { accountDay, billingLine, freeForNow, planName } from "./account";

const free: AccountStatus = {
  available: true,
  signed_in: true,
  email: "person@example.com",
  plan: "free",
  limit: 2,
  free_limit: 2,
  plus_limit: 25,
  paywall_from: 1_700_000_000,
  billing: {
    status: "none",
    interval: null,
    period_end: null,
    cancel_at: null,
    grace_ends: null,
    can_manage: false,
    available: true,
  },
  computers: [],
  max_computers: 5,
  problem: null,
};
const plus: AccountStatus = {
  ...free,
  plan: "plus",
  limit: 25,
  billing: { ...free.billing, status: "active", interval: "year", period_end: 1_800_000_000 },
};

describe("the account's lines", () => {
  it("names the two plans, and anything else as the free one", () => {
    expect(planName("plus")).toBe("Ghost Plus");
    expect(planName("free")).toBe("Free");
    expect(planName("gold")).toBe("Free");
  });

  it("says nothing about billing on a free account", () => {
    expect(billingLine(free)).toBeNull();
  });

  it("says when a subscription renews, and how often it is billed", () => {
    expect(billingLine(plus)).toBe(`Billed yearly. Renews on ${accountDay(1_800_000_000)}.`);
    expect(billingLine({ ...plus, billing: { ...plus.billing, interval: "month" } })).toBe(
      `Billed monthly. Renews on ${accountDay(1_800_000_000)}.`,
    );
  });

  it("says when a cancelled subscription ends instead of when it renews", () => {
    const cancelled = { ...plus, billing: { ...plus.billing, cancel_at: 1_800_000_000 } };
    expect(billingLine(cancelled)).toBe(`Cancelled. It ends on ${accountDay(1_800_000_000)}.`);
  });

  it("puts a failed payment before everything else", () => {
    const late = {
      ...plus,
      billing: { ...plus.billing, status: "past_due", grace_ends: 1_790_000_000 },
    };
    expect(billingLine(late)).toBe(
      `A payment failed. Ghost Plus stays until ${accountDay(1_790_000_000)} while your card is tried again.`,
    );
  });
});

describe("whether remote access is free for now", () => {
  it("is, where the site has no accounts or no paywall date, or one still to come", () => {
    const now = 1_800_000_000_000;
    expect(freeForNow(null, now)).toBe(true);
    expect(freeForNow({ ...free, available: false }, now)).toBe(true);
    expect(freeForNow({ ...free, paywall_from: null }, now)).toBe(true);
    expect(freeForNow({ ...free, paywall_from: now / 1000 + 60 }, now)).toBe(true);
  });

  it("is not, once the paywall date has come", () => {
    const now = 1_800_000_000_000;
    expect(freeForNow({ ...free, paywall_from: now / 1000 }, now)).toBe(false);
    expect(freeForNow(free, now)).toBe(false);
  });
});
