import { CopyButton } from "@ghost/ui/graphite";
import { Globe } from "lucide-react";
import { Fragment, type ReactNode, useMemo } from "react";
import {
  type FetchTarget,
  type Listing,
  type Mark,
  type Patch,
  type SearchQuery,
  type SearchResults,
  searchMarker,
  type TodoEntry,
  tidyReply,
} from "../../lib/chat/toolViews";
import { highlightCode, highlightLines, languageOfPath } from "../../lib/highlight";
import { Answer } from "../Markdown";
import { highlightNodes } from "../RichBlocks";
import { useDisclosure } from "./DisclosureMemory";
import { FileHead, PathText } from "./FileHead";
import { FileLink, fileIcon } from "./FileLink";

/**
 * An opened call, drawn as what it is (owner, 9 December 2026: "Every single tool that we use
 * needs to be looked elite"): a read as the file and its lines, a search as its matches, a page
 * as its address and its words, an MCP reply as tidy coloured JSON, a to-do update as its list,
 * a patch as its changed lines. The readers are in lib/chat/toolViews.ts; whatever they do not
 * know shows as the text it is.
 */

/** Rows a listing shows before Show all, as a diff does. */
const LISTING_ROWS = 14;
/** Matching lines a search shows before Show all, across its files. */
const SEARCH_ROWS = 24;
/** Files a list of files shows before Show all. */
const FILE_ROWS = 12;

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

/** Text with the ranges a search matched set as marks. */
function Marked({ text, marks }: { readonly text: string; readonly marks: readonly Mark[] }) {
  if (marks.length === 0) return <>{text || " "}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark key={start} className="chat-tool-mark">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

/** Lines left out between two that show. */
function Gap() {
  return (
    <>
      <span aria-hidden="true">⋯</span>
      <span className="sr-only">Lines left out</span>
    </>
  );
}

/** The button that shows a folded list whole, or folds it again: the diff's own. */
function ShowAll({
  expanded,
  onToggle,
  label,
}: {
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly label: string;
}) {
  return (
    <button type="button" className="chat-diff-expand" aria-expanded={expanded} onClick={onToggle}>
      {expanded ? "Show fewer" : label}
    </button>
  );
}

/* ---------- A read: the file and its lines ---------- */

export function ListingView({
  path,
  listing,
  disclosureKey,
}: {
  readonly path: string | null;
  readonly listing: Listing;
  readonly disclosureKey: string;
}) {
  const [expanded, setExpanded] = useDisclosure(disclosureKey, "listing", false);
  const language = listing.language ?? (path ? languageOfPath(path) : "");
  const colored = useMemo(
    () =>
      highlightLines(listing.lines.map((line) => line.text).join("\n"), language)?.map(
        highlightNodes,
      ) ?? null,
    [listing, language],
  );
  const first = listing.lines[0]?.number ?? null;
  const last = listing.lines.at(-1)?.number ?? null;
  const shown = expanded ? listing.lines : listing.lines.slice(0, LISTING_ROWS);
  const hidden = listing.lines.length - LISTING_ROWS;
  const range =
    first === null || last === null
      ? "No lines"
      : first === last
        ? `Line ${first.toLocaleString()}`
        : `Lines ${first.toLocaleString()}–${last.toLocaleString()}`;
  return (
    <figure className="chat-diff chat-file" data-testid="file-listing">
      {path ? (
        <FileHead path={path} line={first} showLine={false}>
          <span className="chat-diff-totals">{range}</span>
        </FileHead>
      ) : null}
      {listing.lines.length > 0 ? (
        <section
          className="chat-diff-scroll"
          aria-label={path ? `${range} of ${path}` : range}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll long code lines horizontally.
          tabIndex={0}
        >
          <table className="chat-diff-table hljs">
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col">Text</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((line, index) => (
                <tr key={line.number} className="chat-diff-line" data-op="same">
                  <td className="chat-diff-number">{line.number}</td>
                  <td className="chat-diff-code">
                    <code>{colored?.[index] ?? (line.text || " ")}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {hidden > 0 ? (
        <ShowAll
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          label={`Show all ${listing.lines.length.toLocaleString()} lines`}
        />
      ) : null}
    </figure>
  );
}

/* ---------- A search: what it looked for, and what it found ---------- */

function searchSummary(results: SearchResults): string {
  if (results.files.length === 0) return "No matches";
  if (results.form === "files") return plural(results.files.length, "file");
  const matches = results.matches ?? 0;
  const named = results.files.some((file) => file.path !== "");
  return named
    ? `${plural(matches, "match", "matches")} in ${plural(results.files.length, "file")}`
    : plural(matches, "match", "matches");
}

/** What a search's tool said beside its results, in words; what the summary says is left out. */
function searchNotes(notes: readonly string[]): string[] {
  return notes.flatMap((note) => {
    if (/^Found \d|^No (?:matches|files) found/.test(note)) return [];
    const limit = /^\[Showing results with pagination = limit: (\d+)/.exec(note);
    if (limit?.[1]) return [`Showing the first ${Number(limit[1]).toLocaleString()} results.`];
    return [note.replace(/^\[|\]$/g, "")];
  });
}

export function SearchView({
  query,
  results,
  disclosureKey,
  showPattern = true,
}: {
  readonly query: SearchQuery;
  readonly results: SearchResults;
  readonly disclosureKey: string;
  /** Off when the call's own line already says the whole pattern. */
  readonly showPattern?: boolean;
}) {
  const [expanded, setExpanded] = useDisclosure(disclosureKey, "search", false);
  const mark = useMemo(
    () => searchMarker(query.pattern, query.ignoreCase),
    [query.pattern, query.ignoreCase],
  );
  const notes = searchNotes(results.notes);
  let body: ReactNode = null;
  let more: string | null = null;
  if (results.form === "lines") {
    // Matching lines, file by file, until the folded view's rows run out.
    const total = results.files.reduce((sum, file) => sum + file.lines.length, 0);
    let budget = expanded ? Number.POSITIVE_INFINITY : SEARCH_ROWS;
    const files: ReactNode[] = [];
    for (const file of results.files) {
      if (budget <= 0) break;
      const lines = file.lines.slice(0, budget);
      budget -= lines.length;
      const first = file.lines.find((line) => !line.context)?.number ?? null;
      const count = file.lines.filter((line) => !line.context).length;
      files.push(
        <li key={file.path || "lines"} className="chat-tool-match-file">
          {file.path ? (
            <div className="chat-tool-file-row">
              <FileLink reference={file.path} line={first} icon={false}>
                <FileMark path={file.path} />
                <PathText path={file.path} />
              </FileLink>
              <span className="chat-tool-file-count">{count.toLocaleString()}</span>
            </div>
          ) : null}
          <table className="chat-tool-lines" aria-label={`Matches in ${file.path || "the file"}`}>
            <tbody>
              {lines.map((line) => (
                <Fragment key={line.number}>
                  {line.gap ? (
                    <tr className="chat-tool-lines-gap">
                      <td>
                        <Gap />
                      </td>
                      <td />
                    </tr>
                  ) : null}
                  <tr data-context={line.context ? "" : undefined}>
                    <td className="chat-tool-lines-number">{line.number}</td>
                    <td className="chat-tool-lines-text">
                      <Marked
                        text={line.text}
                        marks={!line.context && mark ? mark(line.text) : []}
                      />
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </li>,
      );
    }
    body = <ul className="chat-tool-matches">{files}</ul>;
    if (total > SEARCH_ROWS) more = `Show all ${plural(total, "line")}`;
  } else if (results.files.length > 0) {
    const shown = expanded ? results.files : results.files.slice(0, FILE_ROWS);
    body = (
      <ul className="chat-tool-files">
        {shown.map((file) => (
          <li key={file.path} className="chat-tool-file-row">
            <FileLink reference={file.path} icon={false}>
              <FileMark path={file.path} />
              <PathText path={file.path} />
            </FileLink>
            {file.count !== null ? (
              <span className="chat-tool-file-count">{file.count.toLocaleString()}</span>
            ) : null}
          </li>
        ))}
      </ul>
    );
    if (results.files.length > FILE_ROWS) more = `Show all ${plural(results.files.length, "file")}`;
  }
  return (
    <div className="chat-tool-search">
      <p className="chat-tool-query">
        {query.pattern && showPattern ? (
          <code className="chat-tool-pattern">{query.pattern}</code>
        ) : null}
        {query.scope.length > 0 ? (
          <span className="chat-tool-scope">{query.scope.join(" · ")}</span>
        ) : null}
        <span className="chat-tool-count">{searchSummary(results)}</span>
      </p>
      {body}
      {more ? (
        <ShowAll expanded={expanded} onToggle={() => setExpanded(!expanded)} label={more} />
      ) : null}
      {notes.map((note) => (
        <p key={note} className="chat-tool-caption">
          {note}
        </p>
      ))}
    </div>
  );
}

/** A file's type as its mark, where the row draws its own (a link may not). */
export function FileMark({ path }: { readonly path: string }) {
  const Icon = fileIcon(path);
  return <Icon className="chat-tool-file-mark" size={14} strokeWidth={1.5} aria-hidden="true" />;
}

/* ---------- A web search and a fetch: the pages, then their words ---------- */

export interface WebLink {
  readonly title: string;
  readonly url: string;
  readonly host: string;
}

/** The pages a web search found, each opening in the browser. */
export function WebLinks({ links }: { readonly links: readonly WebLink[] }) {
  return (
    <ul className="chat-tool-links" data-testid="tool-links">
      {links.map((link) => (
        <li key={link.url}>
          <Globe className="chat-tool-file-mark" size={14} strokeWidth={1.5} aria-hidden="true" />
          <a href={link.url} target="_blank" rel="noreferrer noopener" title={link.url}>
            {link.title}
          </a>
          <span>{link.host}</span>
        </li>
      ))}
    </ul>
  );
}

/** Words written to be read (a page's summary, a subagent's report), set as prose. */
export function Prose({ text }: { readonly text: string }) {
  return (
    <div className="chat-tool-prose" data-testid="tool-text">
      <Answer text={text} />
    </div>
  );
}

/** The page a fetch read: its address, opening in the browser, and what it was asked. */
export function PageAddress({
  target,
  prompt,
}: {
  readonly target: FetchTarget;
  readonly prompt: string | null;
}) {
  return (
    <div className="chat-tool-page">
      <div className="chat-tool-file-row">
        <a
          className="chat-tool-address"
          href={target.url}
          target="_blank"
          rel="noreferrer noopener"
          title={target.url}
        >
          <Globe className="chat-tool-file-mark" size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className="chat-diff-path">
            <strong>{target.host}</strong>
            <span className="chat-diff-directory">{target.path}</span>
          </span>
        </a>
        <CopyButton text={target.url} label="Copy address" caption="Copy address" />
      </div>
      {prompt ? <p className="chat-tool-caption">{prompt}</p> : null}
    </div>
  );
}

/* ---------- An MCP call's reply, and any JSON ---------- */

/** A reply set out and coloured when it is JSON, as it came when not. */
export function ReplyText({
  text,
  envelope = false,
}: {
  readonly text: string;
  /** It may be an MCP result still in its content blocks. */
  readonly envelope?: boolean;
}) {
  const reply = useMemo(() => tidyReply(text, envelope), [text, envelope]);
  const colored = useMemo(() => {
    if (reply.kind !== "json") return null;
    const html = highlightCode(reply.text, "json");
    return html === null ? null : highlightNodes(html);
  }, [reply]);
  return (
    <pre
      className={colored ? "ui-pre hljs chat-tool-reply" : "ui-pre chat-tool-reply"}
      data-testid="tool-text"
      data-json={reply.kind === "json" ? "" : undefined}
    >
      {colored ?? reply.text}
    </pre>
  );
}

/** The text a reply's Copy takes: what shows. */
export function replyCopy(text: string, envelope = false): string {
  return tidyReply(text, envelope).text;
}

/* ---------- A to-do update: the list it set ---------- */

export function Checklist({
  entries,
  label,
  testIds = false,
}: {
  readonly entries: readonly TodoEntry[];
  readonly label?: string;
  /** The plan's own list carries the entries' test ids; a call's copy of it does not. */
  readonly testIds?: boolean;
}) {
  return (
    <ul className="chat-checklist" aria-label={label}>
      {entries.map((entry, index) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: an update replaces the whole list.
          key={index}
          data-status={entry.status}
          data-testid={testIds ? "plan-entry" : undefined}
          data-test-status={testIds ? entry.status : undefined}
        >
          <input
            type="checkbox"
            checked={entry.status === "completed"}
            readOnly
            aria-label={entry.status.replace("_", " ")}
          />{" "}
          {entry.text}
        </li>
      ))}
    </ul>
  );
}

/* ---------- A patch: one file's changed lines ---------- */

export function PatchView({
  patch,
  disclosureKey,
}: {
  readonly patch: Patch;
  readonly disclosureKey: string;
}) {
  const [expanded, setExpanded] = useDisclosure(disclosureKey, "patch", false);
  const shown = expanded ? patch.lines : patch.lines.slice(0, LISTING_ROWS);
  const hidden = patch.lines.length - LISTING_ROWS;
  const first = patch.lines.find((line) => line.op !== "same");
  return (
    <figure className="chat-diff chat-file" data-testid="patch-block">
      <FileHead path={patch.path} line={first?.newLine ?? first?.oldLine ?? null} showLine={false}>
        <span className="chat-diff-totals" title={`${patch.added} added, ${patch.removed} removed`}>
          <span data-op="add">+{patch.added}</span> <span data-op="remove">−{patch.removed}</span>
        </span>
      </FileHead>
      <section
        className="chat-diff-scroll"
        aria-label={`Line changes for ${patch.path}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll long code lines horizontally.
        tabIndex={0}
      >
        <table className="chat-diff-table" aria-label="File line changes">
          <thead>
            <tr>
              <th scope="col">Old</th>
              <th scope="col">New</th>
              <th scope="col">Change</th>
              <th scope="col">Text</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((line, index) => (
              <Fragment
                // biome-ignore lint/suspicious/noArrayIndexKey: a patch's lines are positional.
                key={index}
              >
                {line.gap ? (
                  <tr className="chat-tool-lines-gap">
                    <td className="chat-diff-number">
                      <Gap />
                    </td>
                    <td colSpan={3} />
                  </tr>
                ) : null}
                <tr className="chat-diff-line" data-op={line.op} data-test-op={line.op}>
                  <td className="chat-diff-number" data-side="old">
                    {line.oldLine}
                  </td>
                  <td className="chat-diff-number" data-side="new">
                    {line.newLine}
                  </td>
                  <td
                    className="chat-diff-marker"
                    aria-label={
                      line.op === "add" ? "Added" : line.op === "remove" ? "Removed" : "Unchanged"
                    }
                  >
                    {line.op === "add" ? "+" : line.op === "remove" ? "−" : " "}
                  </td>
                  <td className="chat-diff-code">
                    <code>{line.text || " "}</code>
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
      {hidden > 0 ? (
        <ShowAll
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          label={`Show all ${plural(patch.lines.length, "line")}`}
        />
      ) : null}
    </figure>
  );
}

/** A read of a picture: the picture, from the chat's folder. */
export function isImagePath(path: string): boolean {
  return /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(path);
}
