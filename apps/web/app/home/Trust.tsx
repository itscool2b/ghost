import { Detail } from "./Paper";

const CARDS = [
  {
    id: "signins",
    title: "Your sign-ins stay yours",
    text: "Each agent keeps its own keys. Ghost never reads, stores or proxies them.",
    art: <Detail name="keys" />,
  },
  {
    id: "approval",
    title: "You choose what to allow",
    text: "Unless you grant full access, Ghost asks before running a command.",
    art: <Detail name="gate" />,
  },
  {
    id: "relay",
    title: "Encrypted from your phone",
    text: "The relay carries the session but can’t read it.",
    art: <Detail name="sealed" />,
  },
] as const;

export function Trust() {
  return (
    <section className="section trust" id="trust" aria-labelledby="trust-title">
      <div className="wrap">
        <div className="section-head">
          <h2 id="trust-title" className="heading">
            You decide what runs.
          </h2>
          <p className="lead">
            Review commands on your computer or a paired phone.
          </p>
        </div>
        <div className="trust-cards">
          {CARDS.map((card) => (
            <article
              key={card.id}
              className="trust-card"
              aria-labelledby={`trust-${card.id}`}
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
