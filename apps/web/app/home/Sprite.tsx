import { AGENT_BRAND_IDS, AGENT_BRANDS, type AgentBrandId } from "@ghost/ui";
import { agentCode, agentLogo, LOGO_VIEWBOX, LogoSymbol, logoSide } from "@ghost/ui/graphite";

import { WingLines } from "../ui";

/** Every agent with a designed brand, in brand order (never the generic one). */
export const AGENTS: readonly AgentBrandId[] = AGENT_BRAND_IDS.filter((id) => id !== "generic");

export const AGENT_OPTIONS = AGENT_BRAND_IDS.map((id) => ({
  id,
  label: id === "generic" ? "Any agent that speaks ACP" : AGENT_BRANDS[id].name,
}));

/** The agent's mark, or a plus for any agent that speaks ACP. */
export function AgentGlyph({ agent, size = 28 }: { agent: AgentBrandId; size?: number }) {
  if (agent !== "generic") return <SpriteMark agent={agent} size={size} />;
  return (
    <span aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path d="M6 1.5v9M1.5 6h9" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

const symbolId = (agent: string) => `agent-logo-${agent}`;

/** The wing in one line (#wing-line), which the drawings place wherever it flies (ui.tsx, LineWing). */
function WingSymbol() {
  return (
    <symbol id="wing-line" viewBox={`0 0 ${LOGO_VIEWBOX[0]} ${LOGO_VIEWBOX[1]}`}>
      <WingLines />
    </symbol>
  );
}

/**
 * Each agent's own mark, defined once for the whole page. The home page shows the marks dozens of
 * times; drawing every copy inline made the HTML four times heavier (one mark is 50 KB of paths).
 * With them, the wing in one line, for the drawings.
 */
export function AgentSprite() {
  return (
    <svg className="sprite" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        {AGENTS.map((agent) => {
          const logo = agentLogo(agent);
          return logo ? <LogoSymbol key={agent} logo={logo} id={symbolId(agent)} /> : null;
        })}
        <WingSymbol />
        <symbol id="skyhop-player" viewBox={`0 0 ${LOGO_VIEWBOX[0]} ${LOGO_VIEWBOX[1]}`}>
          <path
            d="M522 13C437 12 170 180 46 276C-42 352 33 462 122 393Q241 298 288 365Q352 457 399 382Q416 348 443 389Q517 471 599 389Q629 348 649 383Q703 456 762 363Q812 301 925 391C1016 462 1085 348 999 278C870 172 604 11 522 13Z"
            pathLength={1}
          />
          {[432, 612].map((x) => (
            <path key={x} fill="currentColor" d={`M${x} 151a27 49 0 1 1 -1 0Z`} pathLength={1} />
          ))}
          <path d="M499 254 Q521 285 545 254" pathLength={1} />
        </symbol>
      </defs>
    </svg>
  );
}

/** The wing's symbol alone, for a page whose drawing flies it and shows no agent's mark. */
export function WingSprite() {
  return (
    <svg className="sprite" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <WingSymbol />
      </defs>
    </svg>
  );
}

/**
 * An agent's tile, as the desktop's AgentMark draws it at rest, pointing at the sprite. Decorative:
 * the agent's name always sits beside it.
 */
export function SpriteMark({ agent, size = 24 }: { agent: AgentBrandId; size?: number }) {
  const logo = agentLogo(agent);
  const side = logoSide(size);
  return (
    <span
      className="g-agent-mark"
      data-agent={agent}
      data-state="idle"
      data-logo={logo ? "" : undefined}
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${Math.max(3, Math.round(size * 0.22))}px`,
      }}
    >
      {logo ? (
        <svg
          className="g-agent-mark-logo"
          width={side}
          height={side}
          aria-hidden="true"
          focusable="false"
        >
          <use href={`#${symbolId(agent)}`} />
        </svg>
      ) : (
        <span className="g-agent-mark-glyph">{agentCode(agent)}</span>
      )}
    </span>
  );
}
