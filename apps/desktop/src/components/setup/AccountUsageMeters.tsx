import type { AccountUsage } from "../../bindings";
import {
  bindingWindow,
  liveWindows,
  meterOrder,
  modelUsedUp,
  resetText,
  seenText,
  usedText,
  windowWarns,
  windowWords,
} from "../../lib/agentAccounts";
import "./accounts.css";

/**
 * What an account last reported about its usage limits (docs/agent-accounts.md): each window as a
 * thin meter named for what it limits ("5-hour session", "This week, all models", "This week,
 * Fable only"), with its share used and its reset, the one that limits a chat on `model` first, and
 * when the report came. Only that window warns: Fable's full week does not make an account on Opus
 * look full. It warns once its agent says it is filling (Claude grades every window) or it is used
 * up. `compact` is one line for an account's row: the binding window's share, or what is
 * used up and what still works. `seen` false leaves out when the report came, for windows a
 * running agent keeps current.
 */
export function AccountUsageMeters({
  usage,
  model = null,
  compact = false,
  seen = true,
  now = Date.now(),
}: {
  readonly usage: AccountUsage | null;
  /** The chat's model ([`modelText`]), for the window that limits it; `null` when unknown. */
  readonly model?: string | null;
  readonly compact?: boolean;
  readonly seen?: boolean;
  readonly now?: number;
}) {
  if (!usage || usage.windows.length === 0)
    return compact ? null : (
      <p className="account-usage-none">No usage reported yet. It shows once a chat runs on it.</p>
    );
  const windows = liveWindows(usage.windows, now);
  const binding = bindingWindow(windows, model);
  const bindingFull = (binding?.used_percent ?? 0) >= 100;
  const bindingWarns = binding !== null && windowWarns(binding);
  if (compact) {
    const elsewhere = modelUsedUp(windows, model);
    return (
      <small
        className="account-usage-line"
        data-full={bindingFull ? "" : undefined}
        data-warns={bindingWarns ? "" : undefined}
      >
        {binding
          ? bindingFull
            ? `${windowWords(binding)} used up`
            : `${windowWords(binding)} ${usedText(binding.used_percent)}`
          : null}
        {binding && elsewhere ? " · " : null}
        {elsewhere ? `${elsewhere} used up this week; other models available` : null}
      </small>
    );
  }
  return (
    <div className="account-usage" data-testid="account-usage">
      {meterOrder(windows, model).map((window) => {
        const binds = window === binding;
        const full = binds && (window.used_percent ?? 0) >= 100;
        const warns = binds && windowWarns(window);
        const words = windowWords(window);
        return (
          <div
            key={`${window.kind ?? "other"}:${window.model ?? ""}:${window.label}`}
            className="account-usage-window"
            data-full={full ? "" : undefined}
            data-warns={warns ? "" : undefined}
            data-binding={binds ? "" : undefined}
            data-testid="account-usage-window"
          >
            <span className="account-usage-label">{words}</span>
            <progress
              className="g-meter"
              data-tone={warns ? "amber" : undefined}
              max={100}
              value={Math.max(0, Math.min(100, window.used_percent ?? 0))}
              aria-label={`${words} used`}
            />
            <span className="account-usage-value">
              {usedText(window.used_percent)}
              {window.resets_at && window.resets_at > now
                ? ` · ${resetText(window.resets_at, now)?.replace(/\.$/, "")}`
                : ""}
            </span>
          </div>
        );
      })}
      {seen ? (
        <small className="account-usage-seen">As of {seenText(usage.observed_at, now)}</small>
      ) : null}
    </div>
  );
}
