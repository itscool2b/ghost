/** The site's address (the Worker's `SITE`). */
export const SITE = "https://onghost.dev";

/**
 * A public page's head: its title and line, the same for link previews (Open Graph, which X and
 * the rest read; the picture is the root's), and its one address.
 */
export function pageMeta({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}) {
  const url = `${SITE}${path}`;
  return [
    { title },
    { name: "description", content: description },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { tagName: "link", rel: "canonical", href: url },
  ];
}
