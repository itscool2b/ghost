import { ChevronRight } from "lucide-react";
import { useState } from "react";
import type { AuthPrompt } from "../../bindings";
import { authCommandText } from "../../lib/chat/present";

/**
 * The agent needs its own sign-in. One filled answer: Sign in, which opens the agent's sign-in in
 * a sheet and carries on by itself once it worked. Retry stands beside it for someone who signed
 * in elsewhere. The agent's own commands stay, folded away, for signing in from a terminal; where
 * Ghost cannot open a sign-in they are what there is, so they show at once and Retry is the answer.
 */
export function AuthCard({
  auth,
  onRetry,
  onSignIn,
  busy = false,
  copy = (text) => navigator.clipboard.writeText(text),
}: {
  readonly auth: AuthPrompt;
  readonly onRetry: () => void;
  readonly onSignIn?: () => void;
  /** Signed in, and the held message is being sent again: nothing here is pressable. */
  readonly busy?: boolean;
  readonly copy?: (text: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const commands = auth.commands.map((command, index) => {
    const text = authCommandText(command);
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: the agent's methods are positional.
      <div key={index} className="chat-auth-command">
        <span className="chat-auth-command-label">{command.label}</span>
        <div className="chat-auth-command-line">
          <pre className="ui-pre" data-testid="auth-command">
            {text}
          </pre>
          <button
            type="button"
            className="g-button g-button-ghost g-button-24"
            data-testid="auth-copy"
            onClick={() => {
              copy(text).then(
                () => {
                  setCopied(index);
                  setProblem(null);
                },
                () => setProblem("Could not copy the command; select it and copy it instead."),
              );
            }}
          >
            {copied === index ? "Copied" : "Copy"}
          </button>
        </div>
        {command.env.length > 0 ? (
          <span className="ui-muted">Sets {command.env.map(([name]) => name).join(", ")}</span>
        ) : null}
      </div>
    );
  });
  return (
    <div className="chat-block" data-kind="auth" data-testid="auth-card">
      <div className="chat-block-head">
        <span className="chat-block-title" data-testid="auth-message">
          {auth.message}
        </span>
      </div>
      <p className="chat-auth-lead">
        {onSignIn
          ? "Sign in and Ghost carries on from here. What you wrote is kept."
          : "Sign in from a terminal with the command below, then choose Retry. What you wrote is kept."}
      </p>
      <div className="ui-row chat-auth-actions">
        {onSignIn ? (
          <button
            type="button"
            className="g-button g-button-primary"
            disabled={busy}
            onClick={onSignIn}
          >
            Sign in
          </button>
        ) : null}
        <button
          type="button"
          className={onSignIn ? "g-button" : "g-button g-button-primary"}
          data-testid="auth-retry"
          disabled={busy}
          onClick={onRetry}
        >
          Retry
        </button>
      </div>
      {commands.length === 0 ? null : onSignIn ? (
        <details className="chat-auth-manual">
          <summary>
            <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
            Sign in from a terminal instead
          </summary>
          {commands}
        </details>
      ) : (
        <div className="chat-auth-manual">{commands}</div>
      )}
      {problem !== null ? (
        <span role="alert" className="ui-error" data-testid="auth-error">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
