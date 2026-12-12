import { WingSprite } from "../home/Sprite";
import { Arrow, Page } from "../ui";
import { ConnectionsSketch } from "./sketches";

export const meta = () => [{ title: "Ghost Plus · More remote connections" }];

/** What each plan holds. The numbers are the site Worker's (`apps/web-worker/src/account.rs`). */
const PLANS = [
  {
    name: "Free",
    sub: "What every Ghost account has",
    price: "$0",
    per: "for good",
    rows: [
      ["Connections", "2 at once"],
      ["Computers", "Up to 5"],
      ["The app", "All of it"],
    ],
  },
  {
    name: "Ghost Plus",
    sub: "For more phones, assistants and automations",
    price: "$5",
    per: "a month, or $48 a year",
    rows: [
      ["Connections", "25 at once"],
      ["Computers", "Up to 5"],
      ["The app", "All of it"],
    ],
  },
] as const;

/**
 * What Ghost Plus is, and where it is bought: in the app, since the site has no sign-in. Stripe's
 * Checkout comes back here when it is left without paying. Served only where accounts are on
 * (`apps/web-worker/src/lib.rs`).
 */
export default function Plus() {
  return (
    <Page
      wide
      art={
        <>
          <WingSprite />
          <ConnectionsSketch />
        </>
      }
      title="Ghost Plus."
      tone="More remote connections."
      lead="Ghost is free and stays free. Remote access through Ghost's relay comes with 2 connections, and Ghost Plus raises that to 25."
    >
      <div className="download-grid plan-grid">
        {PLANS.map((plan) => (
          <article className="download-cell" key={plan.name}>
            <div>
              <h2 className="download-name">{plan.name}</h2>
              <p className="download-sub">{plan.sub}</p>
            </div>
            <p className="plan-price">
              <strong>{plan.price}</strong> {plan.per}
            </p>
            <dl className="data-rows">
              {plan.rows.map(([name, value]) => (
                <div className="data-row" key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
      <div className="prose-sections">
        <section className="prose prose-section" aria-labelledby="plus-get">
          <h2 id="plus-get">Getting it</h2>
          <p>
            Ghost Plus is bought from the app. Open Settings, then Remote access, sign in with your
            email address and choose Upgrade. Payment is on Stripe's page in your browser, and Ghost
            notices by itself when it is done.
          </p>
          <p>
            It renews until you cancel. Manage subscription, on the same page of Settings, opens
            your invoices, your card and Cancel. After you cancel, Ghost Plus stays until the time
            you paid for runs out.
          </p>
          <a className="text-link" href="/download">
            Download Ghost <Arrow />
          </a>
        </section>
        <section className="prose prose-section" aria-labelledby="plus-counted">
          <h2 id="plus-counted">What a connection is</h2>
          <p>
            A phone or browser you paired, an assistant you linked, or an automation's address. What
            counts is how many you have at once, over every computer signed in to your account.
            Removing one frees its place at once.
          </p>
          <p>
            Over the limit, the extra connections are paused, never deleted, and they work again
            when there is room.
          </p>
        </section>
      </div>
    </Page>
  );
}
