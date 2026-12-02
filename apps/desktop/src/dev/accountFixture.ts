import type { AccountStatus } from "../bindings";
import type { AccountApi } from "../lib/account";

const NONE: AccountStatus = {
  available: false,
  signed_in: false,
  email: "",
  plan: "free",
  limit: 0,
  free_limit: 0,
  plus_limit: 0,
  paywall_from: null,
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
  max_computers: 0,
  problem: null,
};

/**
 * `?paywall=later`: no paywall date yet, so a free account holds the Plus number and the page
 * says remote access is free for now. Otherwise the paywall has passed. `?billing=off`: the site
 * has no payments set up.
 */
const query = new URLSearchParams(location.search);
const LATER = query.get("paywall") === "later";
const BILLING = query.get("billing") !== "off";

function signedIn(plan: "free" | "plus"): AccountStatus {
  const now = Math.floor(Date.now() / 1000);
  return {
    available: true,
    signed_in: true,
    email: "person@example.com",
    plan,
    limit: plan === "plus" || LATER ? 25 : 2,
    free_limit: 2,
    plus_limit: 25,
    paywall_from: LATER ? null : Date.UTC(2026, 0, 1) / 1000,
    billing:
      plan === "plus"
        ? {
            status: "active",
            interval: "month",
            // A fixed day, so a picture of the page does not change with the calendar.
            period_end: Date.UTC(2027, 0, 1) / 1000,
            cancel_at: null,
            grace_ends: null,
            can_manage: true,
            available: BILLING,
          }
        : { ...NONE.billing, available: BILLING },
    computers: [
      { id: "aaaaaaaaaaaaaaaaaaaaaa", name: "Studio PC", last_seen: now, this: true },
      {
        id: "bbbbbbbbbbbbbbbbbbbbbb",
        name: "Laptop",
        last_seen: Date.UTC(2026, 10, 28) / 1000,
        this: false,
      },
    ],
    max_computers: 5,
    problem: null,
  };
}

/**
 * The Ghost account for development previews: nothing is asked of any site. `?account=` chooses
 * how it starts: absent or `none` is a site with no accounts (the page as it was before
 * accounts), `out` signed out, `free` and `plus` signed in, `late` Ghost Plus with a payment
 * that failed, `full` signed in on an account that already has its five computers. The code
 * that signs in is 123456; `window.accountFixture` says what was called and plays a payment.
 */
export function accountFixture(): AccountApi {
  const start = new URLSearchParams(location.search).get("account") ?? "none";
  const calls: string[] = [];
  const listeners = new Set<(status: AccountStatus) => void>();
  let status: AccountStatus =
    start === "out"
      ? { ...NONE, available: true, paywall_from: LATER ? null : Date.UTC(2026, 0, 1) / 1000 }
      : start === "free"
        ? signedIn("free")
        : start === "plus"
          ? signedIn("plus")
          : start === "late"
            ? {
                ...signedIn("plus"),
                billing: {
                  ...signedIn("plus").billing,
                  status: "past_due",
                  grace_ends: Date.UTC(2026, 11, 8) / 1000,
                },
              }
            : start === "full"
              ? {
                  ...signedIn("free"),
                  problem:
                    "This account is already signed in on 5 computers. Remove one to use this one.",
                }
              : NONE;
  const publish = (next: AccountStatus): AccountStatus => {
    status = next;
    for (const listener of listeners) listener(structuredClone(status));
    return structuredClone(status);
  };
  const refuse = (text: string) => Promise.reject(new Error(text));
  Object.assign(window, {
    accountFixture: {
      calls: () => [...calls],
      /** Stripe said the payment went through. */
      paid: () => publish(signedIn("plus")),
    },
  });
  return {
    status: async () => structuredClone(status),
    start: async (email) => {
      calls.push(`start ${email}`);
      if (!email.includes("@")) return refuse("Type your email address.");
    },
    verify: async (email, code) => {
      calls.push(`verify ${email}`);
      if (code.replace(/\D/g, "") !== "123456")
        return refuse("That code is not right, or it ran out. Ask for a new one.");
      return publish({ ...signedIn("free"), email });
    },
    signOut: async () => {
      calls.push("signOut");
      return publish({ ...NONE, available: true });
    },
    checkout: async (interval) => {
      calls.push(`checkout ${interval}`);
    },
    portal: async () => {
      calls.push("portal");
    },
    forget: async (computer) => {
      calls.push(`forget ${computer}`);
      return publish({
        ...status,
        computers: status.computers.filter((kept) => kept.id !== computer),
        problem: null,
      });
    },
    remove: async (code) => {
      calls.push("remove");
      if (code.replace(/\D/g, "") !== "123456")
        return refuse("That code is not right, or it ran out. Ask for a new one.");
      return publish({ ...NONE, available: true });
    },
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}
