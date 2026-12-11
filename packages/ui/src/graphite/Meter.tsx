import type { CSSProperties, ReactNode } from "react";

export interface MeterProps {
  /** How much is used, 0 to 1. Beyond either end it is drawn at the end; not a number is empty. */
  readonly share: number;
  /** Amber when it nears or meets its limit, red once over it. */
  readonly tone?: "amber" | "red";
  readonly className?: string;
}

/**
 * A meter (graphite.css .g-meter): how much of something is used, as a 4px track that fills. It is
 * decorative; the words beside it say the amount.
 */
export function Meter({ share, tone, className }: MeterProps): ReactNode {
  const fill = Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0;
  return (
    <span
      className={className ? `g-meter ${className}` : "g-meter"}
      data-tone={tone}
      style={{ "--g-meter": fill } as CSSProperties}
      aria-hidden="true"
    />
  );
}
