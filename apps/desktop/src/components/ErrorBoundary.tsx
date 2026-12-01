import { CopyButton } from "@ghost/ui/graphite";
import { Component, type ReactNode } from "react";
import { inTauri, windowReady } from "../lib/ipc";
import { whenPainted } from "../lib/ready";
import { ErrorScreen } from "./ErrorScreen";

interface State {
  readonly error: Error | null;
}

/** What to paste into a report: the error and where it was thrown, cut to a sane length. */
export function errorReport(error: Error): string {
  const text = error.stack?.includes(error.message)
    ? error.stack
    : `${error.name}: ${error.message}\n${error.stack ?? ""}`;
  return text.trim().slice(0, 8000);
}

/**
 * Last line of defence for the window's contents: a render error shows a calm error screen
 * instead of an empty transparent window (the shell still shows the window after its fallback).
 */
export class ErrorBoundary extends Component<{ readonly children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown): void {
    console.error("Ghost: the interface failed to render", error);
    // The app may have crashed before reporting its first paint: show the window now rather than
    // after the shell's fallback delay. Idempotent in the shell.
    if (inTauri()) {
      whenPainted(windowReady).catch((reason: unknown) =>
        console.error("Ghost: window_ready failed", reason),
      );
    }
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <ErrorScreen
          title="Ghost's window ran into a problem"
          message={this.state.error.message || "The interface failed to render."}
          dataDir={null}
          os=""
          // The agents keep running in the app behind the window; only what draws them stopped.
          note="Nothing was deleted, and your chats are saved. Reloading the window usually clears this. If it comes back, copy the error and report it."
          actions={
            <>
              <button
                type="button"
                className="g-button g-button-primary"
                onClick={() => window.location.reload()}
              >
                Reload window
              </button>
              <CopyButton
                text={errorReport(this.state.error)}
                label="Copy the error"
                caption="Copy error"
              />
            </>
          }
        />
      );
    }
    return this.props.children;
  }
}
