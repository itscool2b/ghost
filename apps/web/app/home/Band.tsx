import { Logo } from "@ghost/ui/graphite";

/** Two lines of plain facts, each said in full elsewhere on the page. */
const ROWS: readonly (readonly string[])[] = [
  [
    "Free and MIT licensed",
    "Windows, macOS and Linux",
    "Nine agents and any ACP agent",
    "Works offline",
  ],
  [
    "Your sign-ins stay yours",
    "Your work stays on your computer",
    "Encrypted from your phone",
    "One window",
  ],
];

/**
 * Venice's band: two lines of facts in the serif, set large and running off both edges, the wing
 * between them. Where motion is welcome they slide against each other as the page scrolls
 * (enhance.tsx sets --p), so they move only when the visitor does. Decorative: every fact is said
 * where it belongs on the page.
 */
export function Band() {
  return (
    <div className="band" data-scroll="" aria-hidden="true">
      {ROWS.map((row, index) => (
        <div key={row[0]} className="band-row" data-row={index}>
          <p className="band-track serif">
            {[0, 1].flatMap((copy) =>
              row.map((fact) => (
                <span key={`${copy}-${fact}`} className="band-item">
                  {fact}
                  <Logo size={34} />
                </span>
              )),
            )}
          </p>
        </div>
      ))}
    </div>
  );
}
