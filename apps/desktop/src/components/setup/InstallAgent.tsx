import { useContext, useEffect, useRef, useState } from "react";
import type { Availability } from "../../bindings";
import { type InstallApi, InstallApiContext, installApi } from "../../lib/setup-actions/api";
import type { AgentInstallReview } from "../../lib/setup-actions/bindings";
import type { TerminalTransport } from "../../lib/terminal";
import { type SheetVerdict, TerminalSheet } from "../TerminalSheet";

/**
 * What the installation left, in a sentence. npm's exit code is not the answer: it can end
 * cleanly and leave a program Ghost cannot start, which read as "finished" while the agent's row
 * still said "Not installed" (December 2026).
 */
export function installVerdict(
  agentName: string,
  exitCode: number | null,
  refreshed: boolean,
  found: Availability | undefined,
): SheetVerdict {
  if (found?.state === "ready") {
    return { ok: true, message: `${found.version ?? agentName} is ready. Sign in is next.` };
  }
  if (exitCode !== 0) {
    return {
      ok: false,
      message:
        exitCode === null
          ? "The installation stopped before it finished."
          : `The installation stopped with code ${exitCode}. Its last lines below say why.`,
    };
  }
  if (!refreshed) {
    return {
      ok: false,
      message: `The installer finished, but Ghost could not check for ${agentName} just now. Close this and choose Refresh.`,
    };
  }
  if (found?.state === "missing" || found?.state === "broken") {
    return {
      ok: false,
      message: `The installer finished, but Ghost cannot start ${agentName}: ${found.reason}`,
    };
  }
  // Nothing to compare with (a caller that shows no agent list): the exit code is all there is.
  return { ok: true, message: "The installer finished." };
}

export function InstallAgent({
  agentId,
  agentName,
  onRefresh,
  availability,
  api: given,
  label = "Review installation",
  ariaLabel,
  className = "g-button g-button-outline g-button-28",
  onError,
}: {
  readonly agentId: string;
  readonly agentName: string;
  /** Detects the agents again. A promise is waited for; one that answers `false` failed. */
  readonly onRefresh: () => unknown;
  /** The agent as its row shows it now: what the installation is checked against afterwards. */
  readonly availability?: Availability;
  readonly api?: InstallApi;
  /** The button's words: "Install" on an agent row, "Review installation" on its own. */
  readonly label?: string;
  readonly ariaLabel?: string;
  readonly className?: string;
  /** Where a failed review is reported; without it the reason shows under the button. */
  readonly onError?: (message: string) => void;
}) {
  const provided = useContext(InstallApiContext);
  const api = given ?? provided ?? installApi;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    value: AgentInstallReview;
    terminal: TerminalTransport;
    attempt: number;
  } | null>(null);
  const mounted = useRef(false);
  const attempts = useRef(0);
  // Whether the finished installation was already checked, so closing does not detect again.
  const checked = useRef(false);
  const latest = useRef({ availability, onRefresh });
  latest.current = { availability, onRefresh };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = () => {
    setPending(true);
    setError("");
    void api
      .review(agentId)
      .then(
        (value) => {
          if (!mounted.current) return;
          checked.current = false;
          attempts.current += 1;
          setReview({ value, terminal: api.terminal(value), attempt: attempts.current });
        },
        (reason: unknown) => {
          if (!mounted.current) return;
          // A second attempt that cannot be reviewed leaves no sheet to say so in.
          setReview(null);
          const message =
            reason instanceof Error ? reason.message : "The installation review could not load.";
          if (onError) onError(message);
          else setError(message);
        },
      )
      .finally(() => {
        if (mounted.current) setPending(false);
      });
  };
  const verify = async (exitCode: number | null): Promise<SheetVerdict> => {
    let refreshed = true;
    try {
      refreshed = (await latest.current.onRefresh()) !== false;
    } catch {
      refreshed = false;
    }
    // The row draws what detection found before this reads it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    checked.current = true;
    return installVerdict(agentName, exitCode, refreshed, latest.current.availability);
  };

  return (
    <>
      <button
        type="button"
        className={className}
        disabled={pending}
        aria-label={ariaLabel}
        onClick={open}
      >
        {pending ? "Preparing…" : label}
      </button>
      {error ? (
        <p role="alert" className="ui-error setup-alert">
          {error}
        </p>
      ) : null}
      {review ? (
        <TerminalSheet
          // A second attempt is a new review and a new terminal.
          key={review.attempt}
          agentId={agentId}
          agentName={agentName}
          purpose="installation"
          transport={review.terminal}
          onClose={() => {
            setReview(null);
            if (!checked.current) void onRefresh();
          }}
          verify={verify}
          onRetry={open}
          review={
            <section className="setup-install-review" aria-label="Installation review">
              <dl>
                <dt>Package</dt>
                <dd>
                  <code>
                    {review.value.package}@{review.value.version}
                  </code>
                </dd>
                <dt>Program</dt>
                <dd>
                  <code>{review.value.program}</code>
                </dd>
                <dt>Arguments</dt>
                <dd>
                  <ol>
                    {review.value.arguments.map((argument) => (
                      <li key={argument}>
                        <code>{argument}</code>
                      </li>
                    ))}
                  </ol>
                </dd>
                <dt>Folder</dt>
                <dd>
                  <code>{review.value.working_directory}</code>
                </dd>
              </dl>
              <ul>
                {review.value.notices.map((notice) => (
                  <li key={notice}>{notice}</li>
                ))}
              </ul>
            </section>
          }
        />
      ) : null}
    </>
  );
}
