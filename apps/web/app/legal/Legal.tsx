import { escapeHtml, legalDate, legalHtml } from "./render";
import legalVersion from "./version.json";

/** Which document a page shows: its name in the page's markers and the site's addresses. */
export type LegalDoc = "terms" | "privacy";

/**
 * A document's text, as HTML that hydration leaves as it is (render.ts). The site's Worker finds it
 * by `data-legal`, which stays the last attribute on its `div`, and puts the owner's newest
 * published text in its place (apps/web-worker/src/legal.rs).
 */
export function Legal({ doc, source }: { readonly doc: LegalDoc; readonly source: string }) {
  return (
    <div
      className="legal-body"
      data-legal={doc}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: render.ts escapes every character it is given.
      dangerouslySetInnerHTML={{ __html: legalHtml(source) }}
      suppressHydrationWarning
    />
  );
}

/** The day the documents take effect, as the line under a page's title says it. The Worker puts
 * a newer day in its place the same way. */
export function LegalDate({ doc }: { readonly doc: LegalDoc }) {
  return (
    <span
      data-legal-date={doc}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: a date the site writes itself, escaped.
      dangerouslySetInnerHTML={{ __html: escapeHtml(legalDate(legalVersion.version)) }}
      suppressHydrationWarning
    />
  );
}
