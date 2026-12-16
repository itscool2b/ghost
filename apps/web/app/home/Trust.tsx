import type { CSSProperties } from "react";
import { Detail } from "./Paper";
import { Words } from "./Words";

const CARDS = [
  {
    id: "signins",
    title: "Your sign-ins stay yours",
    text: "Each agent signs in through its own flow and keeps its own keys. Ghost never reads, stores or proxies them.",
    art: <Detail name="keys" />,
  },
  {
    id: "approval",
    title: "You choose what to allow",
    text: "Ghost asks before each command unless the chat has full access, with the options the agent offers.",
    art: <Detail name="gate" />,
  },
  {
    id: "relay",
    title: "Encrypted from your phone",
    text: "A paired phone's session is encrypted end to end. The relay passes it along and cannot read it.",
    art: <Detail name="sealed" />,
  },
] as const;

export function Trust() {
  return (
    <section className="section trust" id="trust" aria-labelledby="trust-title">
      <div className="wrap">
        <div className="section-head">
          <h2 id="trust-title" className="heading" data-reveal="words">
            <Words text="You decide what runs." />
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "200ms" } as CSSProperties}>
            Use your own accounts. Review commands on your computer or from a paired phone.
          </p>
        </div>
        <div className="trust-cards" data-scroll="">
          {CARDS.map((card, index) => (
            <article
              key={card.id}
              className="trust-card"
              data-reveal="card"
              aria-labelledby={`trust-${card.id}`}
              style={{ "--delay": `${index * 90}ms` } as CSSProperties}
            >
              <h3 id={`trust-${card.id}`}>{card.title}</h3>
              <p>{card.text}</p>
              <div className="trust-art" data-zone="" aria-hidden="true">
                {card.art}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
