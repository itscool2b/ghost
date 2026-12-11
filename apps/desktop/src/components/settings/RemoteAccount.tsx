import { Meter } from "@ghost/ui/graphite";
import { Monitor, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { AccountStatus, RemotePlan } from "../../bindings";
import {
  type AccountApi,
  accountDay,
  billingLine,
  freeForNow,
  PLUS_PRICE,
  planName,
} from "../../lib/account";
import { Modal } from "../chat/Modal";
import { Notice, Row } from "./SettingsRow";

const message = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : "Something went wrong.";

/**
 * How many connections are in use, once the relay said; else only what the plan holds. While
 * remote access is free for everyone the limit is not the point, so only what is in use is said.
 */
function connections(status: AccountStatus, plan: RemotePlan | null): string {
  const open = freeForNow(status) && status.plan !== "plus";
  if (plan?.settled)
    return open
      ? `${plan.used} ${plan.used === 1 ? "connection" : "connections"} in use`
      : `${plan.used} of ${plan.limit} connections in use`;
  return open ? "Free for now" : `${status.limit} connections at once`;
}

/**
 * The Ghost account, on Settings > Remote access (docs/accounts.md): signing in with an email
 * address and the code mailed to it, which leads the page until someone has; then the plan, the
 * subscription and the account's computers, after what reaches this computer. It is shown only
 * where the site has accounts; the page is as before where it has none. Everything here is what
 * the site and the relay said: the app decides no limit.
 */
export function RemoteAccount({
  api,
  status,
  plan,
  onChange,
}: {
  readonly api: AccountApi;
  readonly status: AccountStatus;
  /** How the relay counted this computer's connections, when it counts. */
  readonly plan: RemotePlan | null;
  readonly onChange: (status: AccountStatus) => void;
}) {
  return (
    <section className="settings-section" aria-labelledby="settings-remote-account">
      <div className="settings-heading">
        <h2 id="settings-remote-account">Ghost account</h2>
      </div>
      {status.signed_in ? (
        <SignedIn api={api} status={status} plan={plan} onChange={onChange} />
      ) : (
        <SignIn api={api} onChange={onChange} />
      )}
    </section>
  );
}

/** Signing in: the address, then the six digits mailed to it. Signing up is the same step. */
function SignIn({
  api,
  onChange,
}: {
  readonly api: AccountApi;
  readonly onChange: (status: AccountStatus) => void;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  /** The address a code was mailed to: the second step. */
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = useId();
  const codeField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (sent) codeField.current?.focus();
  }, [sent]);
  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="g-plate remote-signin">
      <p>
        Remote access needs a free Ghost account: your email address and a code, no password. Ghost
        itself needs none.
      </p>
      <form
        className="remote-account-form"
        data-testid="account-sign-in"
        onSubmit={(event) => {
          event.preventDefault();
          if (sent === null)
            void act(async () => {
              await api.start(email);
              setSent(email.trim());
            });
          else void act(async () => onChange(await api.verify(sent, code)));
        }}
      >
        <label className="remote-account-label" htmlFor={`${fields}-field`}>
          {sent === null ? "Email address" : `The 6 digit code mailed to ${sent}`}
        </label>
        <div className="remote-account-line">
          {sent === null ? (
            <input
              id={`${fields}-field`}
              className="g-input"
              type="email"
              autoComplete="email"
              spellCheck={false}
              required
              maxLength={254}
              placeholder="you@example.com"
              value={email}
              data-testid="account-email"
              onChange={(event) => setEmail(event.currentTarget.value)}
            />
          ) : (
            <input
              id={`${fields}-field`}
              ref={codeField}
              className="g-input remote-account-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              spellCheck={false}
              required
              maxLength={12}
              placeholder="000000"
              value={code}
              data-testid="account-code"
              onChange={(event) => setCode(event.currentTarget.value)}
            />
          )}
          <button
            className="g-button g-button-primary"
            type="submit"
            disabled={busy}
            data-testid="account-submit"
          >
            {sent === null ? "Send code" : "Sign in"}
          </button>
        </div>
        {sent !== null ? (
          <button
            className="g-button g-button-ghost g-button-28"
            type="button"
            disabled={busy}
            onClick={() => {
              setSent(null);
              setCode("");
              setError(null);
            }}
          >
            Use another address
          </button>
        ) : null}
      </form>
      {sent !== null && !error ? (
        <p role="status">
          The code lasts ten minutes. Signing in also opens the account if the address is new.
        </p>
      ) : null}
      {error ? (
        <Notice tone="danger" role="alert" className="settings-error">
          {error}
        </Notice>
      ) : null}
    </div>
  );
}

function SignedIn({
  api,
  status,
  plan,
  onChange,
}: {
  readonly api: AccountApi;
  readonly status: AccountStatus;
  readonly plan: RemotePlan | null;
  readonly onChange: (status: AccountStatus) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Which of the two dialogs is open. */
  const [open, setOpen] = useState<"upgrade" | "delete" | null>(null);
  /** A page of Stripe's was opened in the browser: say so, and that Ghost notices by itself. */
  const [away, setAway] = useState(false);
  const act = async (action: () => Promise<AccountStatus | undefined>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      if (next) onChange(next);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  const billing = billingLine(status);
  const others = status.computers.filter((computer) => !computer.this);
  // How much of the plan is in use, as a line under the words, once the relay counted and the
  // limit is what counts (not while remote access is free for everyone).
  const counted = plan?.settled === true && !(freeForNow(status) && status.plan !== "plus");
  const share = counted && plan && plan.limit > 0 ? Math.min(1, plan.used / plan.limit) : null;
  return (
    <>
      <div className="g-card settings-group" data-testid="account-card">
        <Row
          title={status.email}
          setting="Ghost account"
          mark={<UserRound size={18} />}
          detail={
            <>
              {planName(status.plan)} · {connections(status, plan)}
              {billing ? (
                <>
                  <br />
                  {billing}
                </>
              ) : null}
              {share === null ? null : (
                <Meter
                  className="remote-account-meter"
                  share={share}
                  tone={share >= 1 ? "amber" : undefined}
                />
              )}
            </>
          }
        >
          <div className="g-card-aside">
            {status.billing.available && (status.plan === "plus" || status.billing.can_manage) ? (
              <button
                className="g-button g-button-ghost g-button-28"
                type="button"
                disabled={busy}
                data-testid="account-manage"
                onClick={() =>
                  void act(async () => {
                    await api.portal();
                    setAway(true);
                    return undefined;
                  })
                }
              >
                Manage subscription
              </button>
            ) : null}
            {status.billing.available && status.plan !== "plus" ? (
              <button
                className="g-button g-button-outline g-button-28"
                type="button"
                disabled={busy}
                data-testid="account-upgrade"
                onClick={() => setOpen("upgrade")}
              >
                Upgrade
              </button>
            ) : null}
            <button
              className="g-button g-button-ghost g-button-28"
              type="button"
              disabled={busy}
              data-testid="account-sign-out"
              onClick={() => void act(() => api.signOut())}
            >
              Sign out
            </button>
          </div>
        </Row>
        {others.map((computer) => (
          <Row
            key={computer.id}
            title={computer.name || "Another computer"}
            setting={`computer:${computer.id}`}
            mark={<Monitor size={18} />}
            detail={`Signed in to this account. Last seen ${accountDay(computer.last_seen)}.`}
          >
            <button
              className="g-button g-button-ghost g-button-28"
              type="button"
              disabled={busy}
              aria-label={`Remove ${computer.name || "another computer"} from this account`}
              onClick={() => void act(() => api.forget(computer.id))}
            >
              Remove
            </button>
          </Row>
        ))}
      </div>
      {status.problem ? (
        <Notice tone="danger" role="alert" className="settings-error" testId="account-problem">
          {status.problem}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger" role="alert" className="settings-error">
          {error}
        </Notice>
      ) : null}
      {away ? (
        <p className="settings-lead" role="status">
          Stripe's page opened in your browser. Ghost notices by itself when you are done there.
        </p>
      ) : null}
      <p className="settings-lead">
        An account can be signed in on {status.max_computers} computers.{" "}
        <button
          className="remote-account-link"
          type="button"
          data-testid="account-delete"
          onClick={() => setOpen("delete")}
        >
          Delete this account
        </button>
      </p>
      {open === "upgrade" ? (
        <UpgradeDialog
          status={status}
          onClose={() => setOpen(null)}
          checkout={async (interval) => {
            await api.checkout(interval);
            setAway(true);
          }}
        />
      ) : null}
      {open === "delete" ? (
        <DeleteDialog
          api={api}
          status={status}
          onClose={() => setOpen(null)}
          onDeleted={(next) => {
            setOpen(null);
            onChange(next);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * What Ghost Plus is and costs, before Stripe's page opens in the browser: the price, that it
 * renews, and where it is cancelled.
 */
export function UpgradeDialog({
  status,
  checkout,
  onClose,
}: {
  readonly status: AccountStatus;
  readonly checkout: (interval: "month" | "year") => Promise<void>;
  readonly onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (interval: "month" | "year") => {
    setBusy(true);
    setError(null);
    try {
      await checkout(interval);
      onClose();
    } catch (failure) {
      setError(message(failure));
      setBusy(false);
    }
  };
  return (
    <Modal title="Ghost Plus" onClose={onClose}>
      <div className="remote-step">
        <p className="remote-note">
          {status.plus_limit} connections at once, where a free account has {status.free_limit}.
          Ghost itself stays free.
        </p>
        <p className="remote-note">
          {PLUS_PRICE.month}, or {PLUS_PRICE.year}. You pay on Stripe's page in your browser. It
          renews until you cancel, which is one press under Manage subscription here, and Ghost Plus
          then stays until the time you paid for runs out.
        </p>
        {error ? (
          <p className="ui-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="g-dialog-actions">
        <button className="g-button g-button-ghost" type="button" onClick={onClose}>
          Not now
        </button>
        <button
          className="g-button g-button-ghost"
          type="button"
          disabled={busy}
          data-testid="account-checkout-year"
          onClick={() => void go("year")}
        >
          Pay yearly
        </button>
        <button
          className="g-button g-button-primary"
          type="button"
          disabled={busy}
          data-testid="account-checkout-month"
          onClick={() => void go("month")}
        >
          Pay monthly
        </button>
      </div>
    </Modal>
  );
}

/** Deleting the account takes a fresh code, mailed when the dialog asks for it. */
function DeleteDialog({
  api,
  status,
  onClose,
  onDeleted,
}: {
  readonly api: AccountApi;
  readonly status: AccountStatus;
  readonly onClose: () => void;
  readonly onDeleted: (status: AccountStatus) => void;
}) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useId();
  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Delete this account" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!sent)
            void act(async () => {
              await api.start(status.email);
              setSent(true);
            });
          else void act(async () => onDeleted(await api.remove(code)));
        }}
      >
        <p className="remote-note">
          This deletes the Ghost account for {status.email} and signs every computer out of it.
          {status.plan === "plus" || status.billing.can_manage
            ? " Its subscription ends at once."
            : ""}{" "}
          Chats, projects and everything else on this computer stay as they are.
        </p>
        {sent ? (
          <label className="settings-field" htmlFor={field}>
            <span>The 6 digit code mailed to {status.email}</span>
            <input
              id={field}
              className="g-input remote-account-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              spellCheck={false}
              required
              maxLength={12}
              placeholder="000000"
              value={code}
              data-autofocus
              data-testid="account-delete-code"
              onChange={(event) => setCode(event.currentTarget.value)}
            />
          </label>
        ) : (
          <p className="remote-note">To confirm it is you, Ghost mails a code to that address.</p>
        )}
        {error ? (
          <p className="ui-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="g-dialog-actions">
          <button className="g-button g-button-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            className={sent ? "g-button g-button-danger" : "g-button g-button-primary"}
            type="submit"
            disabled={busy}
            data-testid="account-delete-confirm"
          >
            {sent ? "Delete account" : "Mail the code"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
