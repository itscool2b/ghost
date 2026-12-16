import { WingSprite } from "../home/Sprite";
import { FREE_FOR_NOW } from "../remote-access";
import { Arrow, Page } from "../ui";
import { ConnectionsSketch } from "./sketches";

export const meta = () => [{ title: "Ghost Plus · More remote connections" }];

/** The account-gated page also handles a cancelled checkout. No billing actions on the web. */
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
      lead={FREE_FOR_NOW}
    >
      <section className="plans">
        <h2>When the plans start</h2>
        <p>
          Right now, a free Ghost account gives you 25 connections at once. You make the account in
          the app. Ghost on your computer is free and needs no account.
        </p>
        <table>
          <caption className="sr-only">Remote access after the free period</caption>
          <thead>
            <tr>
              <td />
              <th scope="col">Free</th>
              <th scope="col">Ghost Plus</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Connections at once</th>
              <td>2</td>
              <td>25</td>
            </tr>
            <tr>
              <th scope="row">Computers</th>
              <td>Up to 5</td>
              <td>Up to 5</td>
            </tr>
            <tr>
              <th scope="row">Ghost desktop app</th>
              <td>All of it</td>
              <td>All of it</td>
            </tr>
            <tr>
              <th scope="row">Price</th>
              <td>$0</td>
              <td>
                $5 a month <span>or $48 a year</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <div className="prose-sections">
        <section className="prose prose-section" aria-labelledby="plus-get">
          <h2 id="plus-get">Getting it</h2>
          <p>
            Once plans start, you’ll be able to choose Upgrade in Settings under Remote access.
            Payment will open on Stripe’s page in your browser.
          </p>
          <p>
            Subscriptions will renew until cancelled. Manage subscription in the same settings will
            open invoices, payment details and cancellation. You’ll keep Ghost Plus until the end of
            the period you paid for.
          </p>
          <a className="text-link" href="/download">
            Download Ghost <Arrow />
          </a>
        </section>
        <section className="prose prose-section" aria-labelledby="plus-counted">
          <h2 id="plus-counted">What a connection is</h2>
          <p>
            A paired phone or browser, a linked assistant or an automation’s address counts as one
            connection. The limit covers all computers on your account. Removing a connection frees
            its place immediately.
          </p>
          <p>
            If you go over the limit, extra connections pause. They stay saved and work again when
            there’s room.
          </p>
        </section>
      </div>
    </Page>
  );
}
