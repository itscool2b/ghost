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
      lead="You can close this tab. Check Settings under Remote access in Ghost for your current plan."
    >
      <div className="prose-sections">
        <section className="prose prose-section" aria-labelledby="done-next">
          <h2 id="done-next">What happens now</h2>
          <ul>
            <li>
              <strong>In Ghost.</strong> Remote access is free for now. If you complete a checkout
              when plans start, Ghost will pick up the change automatically.
            </li>
            <li>
              <strong>Your receipt.</strong> Stripe will send a receipt to the email address you use
              at checkout.
            </li>
            <li>
              <strong>Changing or cancelling.</strong> Manage subscription, on the same page of
              Settings, will open your invoices, your card and Cancel.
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
