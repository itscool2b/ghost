import { useId, useState } from "react";
import { legalDate, legalHtml } from "../legal/render";
import { type AdminError, admin, type LegalState } from "./api";
import { shortDay } from "./charts";

const NAMES = { terms: "Terms of Service", privacy: "Privacy Policy" } as const;

/** The day a text gives itself on its `**Effective date:**` line. */
function statedDate(body: string): string | null {
  const after = body.split("**Effective date:**")[1];
  return after === undefined ? null : (after.split("\n")[0] ?? "").trim();
}

/**
 * One document's editor (owner, 30 November 2026: update "the terms of service and privacy policy
 * directly on the website"). The text is the Markdown the site renders; Preview shows it exactly as
 * the page will. Publishing puts it on the site at once. A material change takes a new version,
 * effective on the day chosen, and every copy of Ghost then asks its person to accept the
 * documents again (both promise an in-app notice for material changes); any other edit (a typo, an
 * address filled in) keeps the version and its day. Each revision is kept, and any can be loaded
 * back into the editor.
 */
export function DocumentEditor({
  doc,
  state,
  draft,
  onDraft,
  onPublished,
}: {
  readonly doc: "terms" | "privacy";
  readonly state: LegalState;
  /** The text being edited, kept by the page across tabs. */
  readonly draft: string;
  readonly onDraft: (text: string) => void;
  readonly onPublished: (state: LegalState) => void;
}) {
  const current = state.documents[doc];
  const [preview, setPreview] = useState(false);
  const [material, setMaterial] = useState(false);
  const [effective, setEffective] = useState(state.today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const editor = useId();
  const changed = draft !== current.body;
  const day = material ? effective : current.effective;
  const stated = statedDate(draft);
  const mismatch = stated !== null && stated !== legalDate(day) ? stated : null;
  const history = state.history.filter((revision) => revision.doc === doc);
  const publish = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const next = await admin.publish(doc, draft, material, effective);
      onPublished(next);
      setMaterial(false);
      setDone(
        material
          ? `Published as a new version, effective ${legalDate(effective)}. Copies of Ghost will ask their people to accept it.`
          : "Published. The page shows it now.",
      );
    } catch (failure) {
      setError((failure as AdminError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="editor" aria-labelledby={editor}>
      <div className="editor-head">
        <div>
          <h2 id={editor} className="numbers-heading">
            {NAMES[doc]}
          </h2>
          <p className="note">
            {current.builtIn ? "As the site was built" : "Published from here"}, effective{" "}
            {current.date}, version <span className="mono">{current.version}</span>.{" "}
            <a className="text-link" href={`/${doc}`}>
              Open the page
            </a>
          </p>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Editor view">
          {/* biome-ignore lint/a11y/useSemanticElements: a pill row of two views. */}
          <button
            type="button"
            role="radio"
            aria-checked={!preview}
            className="segmented-option"
            onClick={() => setPreview(false)}
          >
            Text
          </button>
          {/* biome-ignore lint/a11y/useSemanticElements: a pill row of two views. */}
          <button
            type="button"
            role="radio"
            aria-checked={preview}
            className="segmented-option"
            onClick={() => setPreview(true)}
          >
            Preview
          </button>
        </div>
      </div>

      {preview ? (
        <div
          className="prose editor-preview"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: render.ts escapes every character it is given.
          dangerouslySetInnerHTML={{ __html: legalHtml(draft) }}
        />
      ) : (
        <label className="field editor-field">
          <span className="field-label">
            Markdown: <span className="mono">##</span> and <span className="mono">###</span>{" "}
            headings, <span className="mono">-</span> lists, <span className="mono">**bold**</span>,{" "}
            <span className="mono">[text](https://…)</span> links, two spaces at a line's end for a
            break.
          </span>
          <textarea
            className="field-input editor-text mono"
            spellCheck
            value={draft}
            onChange={(event) => {
              onDraft(event.target.value);
              setDone(null);
            }}
          />
        </label>
      )}

      <div className="editor-publish">
        <label className="check">
          <input
            type="checkbox"
            checked={material}
            onChange={(event) => setMaterial(event.target.checked)}
          />
          <span>
            <strong>A material change.</strong> Everyone using Ghost is asked to accept the
            documents again, and this version takes effect on the day below. Leave it off for a typo
            or an address filled in.
          </span>
        </label>
        {material ? (
          <label className="field editor-date">
            <span className="field-label">Takes effect</span>
            <input
              className="field-input"
              type="date"
              min={state.today}
              value={effective}
              onChange={(event) => setEffective(event.target.value)}
            />
          </label>
        ) : null}
        {mismatch ? (
          <p className="note editor-warning" role="status">
            The text's Effective date line says {mismatch}; this version takes effect{" "}
            {legalDate(day)}. Make them the same before publishing.
          </p>
        ) : null}
        <div className="editor-actions">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={busy || !changed}
            onClick={() => {
              onDraft(current.body);
              setDone(null);
              setError(null);
            }}
          >
            Discard changes
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || (!changed && !material) || mismatch !== null}
            onClick={() => void publish()}
          >
            {busy ? "Publishing…" : material ? "Publish a new version" : "Publish"}
          </button>
        </div>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {done ? (
          <p className="note editor-done" role="status">
            {done}
          </p>
        ) : null}
      </div>

      <div className="editor-history">
        <h3 className="chart-title">Published before</h3>
        {history.length === 0 ? (
          <p className="ranking-empty">
            Nothing published from here yet: the page shows the text the site was built with.
          </p>
        ) : (
          <ul className="history-rows">
            {history.map((revision) => (
              <li key={revision.id} className="history-row">
                <span>
                  {new Date(revision.publishedAt * 1000).toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
                <span className="note">
                  {revision.material ? "New version" : "Edit"}, effective {revision.date}
                </span>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={async () => {
                    try {
                      const old = await admin.revision(revision.id);
                      onDraft(old.body);
                      setPreview(false);
                      setDone(
                        `Loaded the text from ${shortDay(new Date(revision.publishedAt * 1000).toISOString().slice(0, 10))}. Publish it to put it back.`,
                      );
                    } catch (failure) {
                      setError((failure as AdminError).message);
                    }
                  }}
                >
                  Load
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
