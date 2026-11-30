/**
 * The Terms of Service and the Privacy Policy as HTML, from the Markdown beside this file, so the
 * text the operator approved is the text the site shows (owner, 25 November 2026). Only what those
 * texts use is read: `##` and `###` headings, paragraphs, `-` lists, `**bold**`, `` `code` ``,
 * `[text](url)` links and a line break where a line ends in two spaces. A link leads only to the
 * web, mail or a page of this site; anything else stays plain text.
 *
 * The owner can publish a new text from the admin page; the site's Worker then puts it in the
 * page with the same rules (`apps/web-worker/src/legal.rs`), and its tests hold the two to the
 * same bytes. So the page renders the text as fixed HTML that hydration leaves as it is: whichever
 * of the two drew it, it stays.
 */

const ESCAPED: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#x27;",
};

/** Escapes text for HTML as React does. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPED[char] ?? char);
}

/** Spaces, tabs and line ends off both ends. */
function trim(text: string): string {
  return text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
}

/** A document's text as HTML. */
export function legalHtml(source: string): string {
  return trim(source.replace(/\r\n/g, "\n"))
    .split(/\n{2,}/)
    .map(block)
    .join("");
}

function block(text: string): string {
  if (text.startsWith("### ")) return `<h3>${inline(text.slice(4))}</h3>`;
  if (text.startsWith("## ")) return `<h2>${inline(text.slice(3))}</h2>`;
  const lines = text.split("\n");
  if (lines.every((line) => line.startsWith("- ")))
    return `<ul>${lines.map((line) => `<li>${inline(line.slice(2))}</li>`).join("")}</ul>`;
  let out = "<p>";
  lines.forEach((line, index) => {
    const hard = line.endsWith("  ");
    out += inline(hard ? line.slice(0, -2) : line);
    if (index < lines.length - 1) out += hard ? "<br/>" : " ";
  });
  return `${out}</p>`;
}

/** Bold, code and links inside one line, found left to right. */
function inline(text: string): string {
  let out = "";
  let plain = 0;
  let at = 0;
  while (at < text.length) {
    const found = token(text, at);
    if (found) {
      out += escapeHtml(text.slice(plain, at)) + found.html;
      at = found.end;
      plain = at;
    } else at += 1;
  }
  return out + escapeHtml(text.slice(plain));
}

/** Whether text holds a line end JavaScript's `.` does not match: LF, CR, LS or PS. */
function hasLineEnd(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029) return true;
  }
  return false;
}

/** Where a link may lead: the web, mail, or a page or part of this site. */
export function safeHref(href: string): boolean {
  return (
    href.startsWith("https://") ||
    href.startsWith("http://") ||
    href.startsWith("mailto:") ||
    href.startsWith("#") ||
    (href.startsWith("/") && !href.startsWith("//"))
  );
}

function token(text: string, at: number): { html: string; end: number } | null {
  if (text.startsWith("**", at)) {
    // `**(.+?)**`: at least one character, none of them a line end, then the first `**`.
    const close = text.indexOf("**", at + 3);
    if (close !== -1 && at + 3 <= text.length) {
      const inner = text.slice(at + 2, close);
      if (!hasLineEnd(inner)) return { html: `<strong>${inline(inner)}</strong>`, end: close + 2 };
    }
  }
  if (text[at] === "`") {
    // `` `([^`]+)` ``: at least one character up to the next backtick.
    const close = text.indexOf("`", at + 1);
    if (close > at + 1)
      return { html: `<code>${escapeHtml(text.slice(at + 1, close))}</code>`, end: close + 1 };
  }
  if (text[at] === "[") {
    // `\[([^\]]+)\]\(([^)\s]+)\)`.
    const labelEnd = text.indexOf("]", at + 1);
    if (labelEnd > at + 1 && text[labelEnd + 1] === "(") {
      let end = labelEnd + 2;
      while (end < text.length && text[end] !== ")" && !/\s/.test(text[end] ?? "")) end += 1;
      if (end > labelEnd + 2 && text[end] === ")") {
        const label = text.slice(at + 1, labelEnd);
        const href = text.slice(labelEnd + 2, end);
        if (!safeHref(href)) return { html: escapeHtml(label), end: end + 1 };
        const external = /^https?:/.test(href) && !href.startsWith("https://onghost.dev");
        return {
          html: `<a href="${escapeHtml(href)}"${external ? ' rel="noreferrer"' : ""}>${escapeHtml(label)}</a>`,
          end: end + 1,
        };
      }
    }
  }
  return null;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "November 29, 2026" for `2026-11-29`, as the documents write their date. */
export function legalDate(day: string): string {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  return `${MONTHS[(month ?? 1) - 1] ?? ""} ${date}, ${year}`;
}
