import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { type AdminError, type AdminState, admin, type LegalState, type Stats } from "../admin/api";
import { DocumentEditor } from "../admin/Documents";
import { nextIndex } from "../admin/figures";
import { Numbers } from "../admin/Numbers";
import { Page } from "../ui";

export const meta = () => [
  { title: "Admin · Ghost" },
  { name: "robots", content: "noindex, nofollow" },
];

type Tab = "numbers" | "terms" | "privacy";

const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  { id: "numbers", label: "Numbers" },
  { id: "terms", label: "Terms of Service" },
  { id: "privacy", label: "Privacy Policy" },
];

/**
 * The owner's admin page (owner, 30 November 2026): the site's numbers, and the Terms of Service
 * and the Privacy Policy, edited and published without a pull request. Only the owner's username
 * and password sign in (apps/web-worker/src/admin.rs, docs/admin.md). Nothing here is linked from
 * the site, and search engines are asked to leave it.
 */
export default function Admin() {
  const [state, setState] = useState<AdminState | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // After signing in or out the view is replaced; the focus goes to the new one rather than back
  // to the top of the page. Opening the page moves nothing.
  const [moved, setMoved] = useState(false);
  const read = useCallback(async () => {
    try {
      setState(await admin.state());
      setFailure(null);
    } catch (error) {
      setFailure((error as AdminError).message);
    }
  }, []);
  const reread = useCallback(() => {
    setMoved(true);
    void read();
  }, [read]);
  useEffect(() => {
    void read();
  }, [read]);
  return (
    <Page
      title="Admin."
      tone={state?.signedIn ? "The numbers, and the documents." : "For the owner."}
      wide
    >
      <div className="admin-root">
        <noscript>
          <p className="note admin-note">This page needs JavaScript.</p>
        </noscript>
        {failure ? (
          <div className="admin-card">
            <p className="form-error" role="alert">
              {failure}
            </p>
            <button type="button" className="btn btn-quiet" onClick={() => void read()}>
              Try again
            </button>
          </div>
        ) : state === null ? (
          <p className="note admin-note script-loading" role="status">
            Opening…
          </p>
        ) : state.signedIn ? (
          <SignedIn focusFirst={moved} onSignedOut={reread} />
        ) : (
          <SignIn configured={state.configured} focusFirst={moved} onSignedIn={reread} />
        )}
      </div>
    </Page>
  );
}

/**
 * The owner's username and password, as a form a password manager knows: it can fill both and
 * offer to keep them. The Worker checks them against its `ADMIN_LOGIN` secret.
 */
function SignIn({
  configured,
  focusFirst,
  onSignedIn,
}: {
  readonly configured: boolean;
  readonly focusFirst: boolean;
  readonly onSignedIn: () => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusFirst) heading.current?.focus();
  }, [focusFirst]);
  const empty = username.trim() === "" || password === "";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || empty || !configured) return;
    setBusy(true);
    setError(null);
    try {
      await admin.signIn(username, password);
      onSignedIn();
    } catch (failure) {
      setError((failure as AdminError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="admin-card" onSubmit={(event) => void submit(event)}>
      <h2 ref={heading} tabIndex={-1} className="numbers-heading">
        Sign in
      </h2>
      {configured ? null : (
        <p className="note numbers-error" role="status">
          Signing in is not set up on this site yet.
        </p>
      )}
      <label className="field">
        <span className="field-label">Username</span>
        <input
          className="field-input"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">Password</span>
        <input
          className="field-input"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <div className="admin-actions">
        <button
          type="submit"
          className="btn btn-primary"
          aria-disabled={busy || empty || !configured || undefined}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function SignedIn({
  focusFirst,
  onSignedOut,
}: {
  readonly focusFirst: boolean;
  readonly onSignedOut: () => void;
}) {
  const [tab, setTab] = useState<Tab>("numbers");
  const [stats, setStats] = useState<Stats | null>(null);
  const [legal, setLegal] = useState<LegalState | null>(null);
  const [drafts, setDrafts] = useState<{ terms: string; privacy: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (focusFirst) tabs.current[0]?.focus();
  }, [focusFirst]);
  const readStats = useCallback(async () => {
    try {
      setStats(await admin.stats());
    } catch (failure) {
      setError((failure as AdminError).message);
    }
  }, []);
  useEffect(() => {
    void readStats();
    admin.legal().then(
      (next) => {
        setLegal(next);
        setDrafts({ terms: next.documents.terms.body, privacy: next.documents.privacy.body });
      },
      (failure: AdminError) => setError(failure.message),
    );
  }, [readStats]);
  // An edit not yet published is not lost to a closed tab without a question.
  const unsaved =
    legal !== null &&
    drafts !== null &&
    (drafts.terms !== legal.documents.terms.body ||
      drafts.privacy !== legal.documents.privacy.body);
  useEffect(() => {
    if (!unsaved) return;
    const hold = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", hold);
    return () => window.removeEventListener("beforeunload", hold);
  }, [unsaved]);
  return (
    <div className="admin">
      <div className="admin-top">
        {/* The arrow keys, Home and End move between the tabs; Tab goes on into the open one. */}
        <div className="tabs" role="tablist" aria-label="Admin">
          {TABS.map((choice, at) => (
            <button
              key={choice.id}
              ref={(button) => {
                tabs.current[at] = button;
              }}
              type="button"
              role="tab"
              id={`admin-tab-${choice.id}`}
              aria-selected={tab === choice.id}
              aria-controls={`admin-panel-${choice.id}`}
              tabIndex={tab === choice.id ? 0 : -1}
              className="tab"
              onClick={() => setTab(choice.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp" || event.key === "ArrowDown") return;
                const next = nextIndex(event.key, at, TABS.length);
                const to = next === null ? undefined : TABS[next];
                if (next === null || to === undefined) return;
                event.preventDefault();
                setTab(to.id);
                tabs.current[next]?.focus();
              }}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <div className="admin-account">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={async () => {
              try {
                await admin.signOut();
              } finally {
                onSignedOut();
              }
            }}
          >
            Sign out
          </button>
        </div>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div
        id={`admin-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`admin-tab-${tab}`}
        className="admin-panel"
      >
        {tab === "numbers" ? (
          stats ? (
            <Numbers stats={stats} onReload={readStats} />
          ) : (
            <p className="note admin-note" role="status">
              Reading the numbers…
            </p>
          )
        ) : legal && drafts ? (
          <DocumentEditor
            key={tab}
            doc={tab}
            state={legal}
            draft={drafts[tab]}
            onDraft={(text) => setDrafts((before) => before && { ...before, [tab]: text })}
            onPublished={(next) => {
              setLegal(next);
              setDrafts((before) => before && { ...before, [tab]: next.documents[tab].body });
            }}
          />
        ) : (
          <p className="note admin-note" role="status">
            Reading the documents…
          </p>
        )}
      </div>
    </div>
  );
}
