import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type AdminError, type AdminState, admin, type LegalState, type Stats } from "../admin/api";
import { DocumentEditor } from "../admin/Documents";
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
 * and the Privacy Policy, edited and published without a pull request. Only a passkey signs in;
 * the first one is set up with the setup code the owner was given (apps/web-worker/src/admin.rs,
 * docs/admin.md). Nothing here is linked from the site, and search engines are asked to leave it.
 */
export default function Admin() {
  const [state, setState] = useState<AdminState | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const read = useCallback(async () => {
    try {
      setState(await admin.state());
      setFailure(null);
    } catch (error) {
      setFailure((error as AdminError).message);
    }
  }, []);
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
          <p className="note admin-note">
            This page needs JavaScript: signing in uses a passkey, which is a browser feature.
          </p>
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
          <p className="note admin-note" role="status">
            Opening…
          </p>
        ) : state.signedIn ? (
          <SignedIn state={state} onSignedOut={() => void read()} />
        ) : (
          <SignIn canSetUp={state.canSetUp} onSignedIn={() => void read()} />
        )}
      </div>
    </Page>
  );
}

function SignIn({
  canSetUp,
  onSignedIn,
}: {
  readonly canSetUp: boolean;
  readonly onSignedIn: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSignedIn();
    } catch (failure) {
      setError((failure as AdminError).message);
    } finally {
      setBusy(false);
    }
  };
  if (canSetUp)
    return (
      <form
        className="admin-card"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(() => admin.setUp(code));
        }}
      >
        <h2 className="numbers-heading">Set up your passkey</h2>
        <p className="note">
          Enter the setup code you were given. Your device then makes a passkey for this site:
          Windows Hello, Touch ID, your phone or your password manager. From then on the passkey is
          how you sign in, and the code no longer works.
        </p>
        <label className="field">
          <span className="field-label">Setup code</span>
          <input
            className="field-input mono"
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <div className="admin-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || code.trim() === ""}>
            {busy ? "Waiting for your device…" : "Set up a passkey"}
          </button>
        </div>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    );
  return (
    <div className="admin-card">
      <h2 className="numbers-heading">Sign in</h2>
      <p className="note">With the passkey you set up for this site.</p>
      <div className="admin-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void run(() => admin.signIn())}
        >
          {busy ? "Waiting for your device…" : "Sign in with a passkey"}
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SignedIn({
  state,
  onSignedOut,
}: {
  readonly state: AdminState;
  readonly onSignedOut: () => void;
}) {
  const [tab, setTab] = useState<Tab>("numbers");
  const [stats, setStats] = useState<Stats | null>(null);
  const [legal, setLegal] = useState<LegalState | null>(null);
  const [drafts, setDrafts] = useState<{ terms: string; privacy: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
        <div className="tabs" role="tablist" aria-label="Admin">
          {TABS.map((choice) => (
            <button
              key={choice.id}
              type="button"
              role="tab"
              id={`admin-tab-${choice.id}`}
              aria-selected={tab === choice.id}
              aria-controls={`admin-panel-${choice.id}`}
              className="tab"
              onClick={() => setTab(choice.id)}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <div className="admin-account">
          <span className="note">
            {state.passkeys === 1 ? "1 passkey" : `${state.passkeys ?? 0} passkeys`}
          </span>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={async () => {
              setNotice(null);
              setError(null);
              try {
                await admin.addPasskey();
                setNotice("Another passkey is set up. Either one signs in.");
              } catch (failure) {
                setError((failure as AdminError).message);
              }
            }}
          >
            Add a passkey
          </button>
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
      {notice ? (
        <p className="note" role="status">
          {notice}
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
