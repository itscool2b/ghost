import { Arrow, BoilWing, Page } from "../ui";

export const meta = () => [
  { title: "Thank you · Ghost Plus" },
  { name: "robots", content: "noindex, nofollow" },
];

/**
 * Where Stripe's Checkout comes back to after a payment. It knows nothing about who paid: the
 * site has no sign-in, and the app learns the new limit by itself. Served only where accounts
 * are on (`apps/web-worker/src/lib.rs`).
 */
export default function PlusDone() {
  return (
    <Page
      art={
        <div className="receipt-wing">
          <BoilWing id="receipt" />
        </div>
      }
      title="Thank you."
      tone="Now go back to Ghost."
      lead="Your payment went through. Ghost notices by itself, usually within a minute, and you can close this tab."
    >
      <div className="prose-sections">
        <section className="prose prose-section" aria-labelledby="done-next">
          <h2 id="done-next">What happens now</h2>
          <ul>
            <li>
              <strong>In Ghost.</strong> Settings, then Remote access, shows Ghost Plus and your new
              limit. Connections that were paused work again.
            </li>
            <li>
              <strong>Your receipt.</strong> It is on its way to the email address you paid with.
            </li>
            <li>
              <strong>Changing or cancelling.</strong> Manage subscription, on the same page of
              Settings, opens your invoices, your card and Cancel.
            </li>
          </ul>
          <a className="text-link" href="/plus">
            About Ghost Plus <Arrow />
          </a>
        </section>
      </div>
    </Page>
  );
}
