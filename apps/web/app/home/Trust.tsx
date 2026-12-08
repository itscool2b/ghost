import type { AgentBrandId } from "@ghost/ui";
import { AGENT_BRANDS } from "@ghost/ui";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useInView, usePageVisible, useReducedMotion } from "../motion";
import { Opener } from "../ui";
import { Check, Icon } from "./Mock";
import { SpriteMark } from "./Sprite";
import { Words } from "./Words";

const SIGNED: readonly AgentBrandId[] = ["claude-code", "codex", "grok"];

/** Each agent with its own sign-in, which Ghost never holds. */
function SignInsArt() {
  return (
    <ul className="signins">
      {SIGNED.map((agent, index) => (
        <li key={agent} style={{ "--i": index } as CSSProperties}>
          <SpriteMark agent={agent} size={20} />
          <span className="signin-name">{AGENT_BRANDS[agent].name}</span>
          <span className="signin-state">
            <Icon name="lock" size={14} />
            <span className="signin-words">Its own sign-in</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The app's permission card (PermissionCard.tsx in the desktop app): what the agent asks to run,
 * one button per option it offers. Where motion is welcome it is answered, Allow once, and the
 * command runs; twice over, then it rests answered.
 */
function ApprovalArt() {
  const box = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const inView = useInView(box, { threshold: 0.4 });
  const [hydrated, setHydrated] = useState(false);
  /** 0 asking, 1 pressing Allow once, 2 answered and run. */
  const [step, setStep] = useState(2);
  const [laps, setLaps] = useState(0);
  useEffect(() => setHydrated(true), []);
  useEffect(() => {
    if (hydrated && !reduced) setStep(0);
    if (reduced) setStep(2);
  }, [hydrated, reduced]);
  const live = hydrated && !reduced && visible && inView && laps < 2;
  useEffect(() => {
    if (!live) return;
    const timer = window.setTimeout(
      () => {
        if (step < 2) setStep(step + 1);
        else {
          setLaps((value) => value + 1);
          if (laps < 1) setStep(0);
        }
      },
      step === 0 ? 1600 : step === 1 ? 420 : 3200,
    );
    return () => window.clearTimeout(timer);
  }, [live, step, laps]);
  return (
    <div className="mini approval" ref={box} data-step={step}>
      <p className="approval-title">
        <SpriteMark agent="claude-code" size={16} />
        Claude Code wants to run a command
      </p>
      <dl className="approval-rows">
        <dt>command</dt>
        <dd>pnpm test</dd>
        <dt>cwd</dt>
        <dd>~/ghost</dd>
      </dl>
      {step < 2 ? (
        <p className="approval-actions">
          <span className="approval-button is-primary">Allow once</span>
          <span className="approval-button">Always allow</span>
          <span className="approval-button">Deny</span>
        </p>
      ) : (
        <p className="approval-done">
          <Check />
          Allowed once
          <span className="approval-result">Tests 29 passed</span>
        </p>
      )}
    </div>
  );
}

/** A small device glyph for the relay drawing: a screen on a stand, or a phone. */
function Device({ kind }: { kind: "computer" | "phone" }) {
  return (
    <svg
      className="m-icon"
      width="18"
      height="18"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "computer" ? (
        <>
          <rect x="2" y="2.5" width="12" height="8.5" rx="1.5" />
          <path d="M6 14h4M8 11v3" />
        </>
      ) : (
        <>
          <rect x="4.5" y="1.5" width="7" height="13" rx="1.75" />
          <path d="M7.25 12.5h1.5" />
        </>
      )}
    </svg>
  );
}

/** This computer, the relay and your phone: what passes between them is sealed. */
function RelayArt() {
  return (
    <div className="relay">
      <span className="relay-node">
        <Device kind="computer" />
        This computer
      </span>
      <span className="relay-line">
        <i className="packet" />
      </span>
      <span className="relay-node relay-middle">
        <Icon name="lock" size={18} />
        Relay
        <span className="relay-note">Cannot read it</span>
      </span>
      <span className="relay-line">
        <i className="packet" />
      </span>
      <span className="relay-node">
        <Device kind="phone" />
        Your phone
      </span>
    </div>
  );
}

const CARDS = [
  {
    id: "signins",
    title: "Your sign-ins stay yours",
    text: "Each agent signs in through its own flow and keeps its own keys. Ghost never reads, stores or proxies them.",
    art: <SignInsArt />,
  },
  {
    id: "approval",
    title: "You approve each command",
    text: "Ghost asks before each command unless the chat has full access, with the options the agent offers.",
    art: <ApprovalArt />,
  },
  {
    id: "relay",
    title: "Encrypted from your phone",
    text: "A paired phone's session is encrypted end to end. The relay passes it along and cannot read it.",
    art: <RelayArt />,
  },
] as const;

/**
 * What stays yours, as Grok closes a product page: three cards, each a heading, a sentence and a
 * small drawing of the part of the app it describes (decorative; the words carry the meaning).
 */
export function Trust() {
  return (
    <section className="section trust" id="trust" aria-labelledby="trust-title">
      <div className="wrap">
        <Opener />
        <div className="section-head">
          <h2 id="trust-title" className="heading" data-reveal="words">
            <Words text="Yours, end to end." />
          </h2>
          <p className="lead" data-reveal="soft" style={{ "--delay": "200ms" } as CSSProperties}>
            Your agents run on your computer, signed in as you, and ask before they act unless you
            say otherwise.
          </p>
        </div>
        <div className="trust-cards">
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
