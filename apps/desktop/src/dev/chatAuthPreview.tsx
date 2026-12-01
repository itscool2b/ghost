/** Chat recovery with synthetic maintenance metadata and terminal IO. No native calls. */
import "../styles.css";
import "../ui-tokens.css";
import "../chat.css";
import "../shell.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { AgentMaintenance } from "../bindings";
import { ChatAuthCard } from "../components/chat/ChatAuthCard";
import type { TerminalTransport } from "../lib/terminal";

const calls: string[] = [];
let resolveDelayed: ((value: AgentMaintenance) => void) | undefined;
let prompted = false;
let exitCode = 0;
// ?status: the agent has a status command, as Claude Code and Codex do. ?waits: its sign-in never
// ends by itself (it sits at "Paste code here"), and the status turns to signed in a moment
// after it starts, as it does when the browser finishes.
const query = new URLSearchParams(location.search);
const checkable = query.has("status");
const waits = query.has("waits");
let signedIn = false;
const maintenance = (available: boolean): AgentMaintenance => ({
  auth_status: checkable && available,
  login_available: available,
  update_unavailable: null,
});
const transport = {
  async agentMaintenance(id: string) {
    calls.push(`maintenance:${id}`);
    if (id === "failed") throw new Error("Synthetic lookup failure");
    if (id === "delayed")
      return new Promise<AgentMaintenance>((resolve) => {
        resolveDelayed = resolve;
      });
    return maintenance(id === "claude");
  },
  async agentAuthStatus(id: string) {
    calls.push(`status:${id}`);
    return signedIn
      ? ({ state: "credentials_present" } as const)
      : ({ state: "sign_in_required" } as const);
  },
};
const loginTransport: TerminalTransport = {
  async reserve() {
    calls.push("reserve");
    return "owned-fixture";
  },
  async start(id, agentId) {
    calls.push(`start:${agentId}`);
    prompted = false;
    if (waits) setTimeout(() => (signedIn = true), 600);
    else if (checkable) signedIn = exitCode === 0 && !query.has("refused");
    return id;
  },
  async read() {
    calls.push("read");
    if (waits) {
      // Claude Code's sign-in: one prompt, then nothing, however long the browser takes.
      const first = !prompted;
      prompted = true;
      if (!first) await new Promise((done) => setTimeout(done, 200));
      return {
        bytes: first
          ? Array.from(
              new TextEncoder().encode(
                "Opening your browser to sign in…\r\nPaste code here if prompted > ",
              ),
            )
          : [],
        done: false,
        exit_code: null,
        truncated: false,
      };
    }
    return {
      bytes: Array.from(new TextEncoder().encode("Synthetic sign-in finished.\r\n")),
      done: true,
      exit_code: exitCode,
      truncated: false,
    };
  },
  async write() {
    calls.push("write");
  },
  async resize() {},
  async close() {
    calls.push("close");
  },
};
Object.assign(window, {
  chatAuthFixture: {
    calls: () => [...calls],
    resolveDelayed: () => resolveDelayed?.(maintenance(true)),
    exitCode: (value: number) => {
      exitCode = value;
    },
  },
});
function Fixture() {
  const [agentId, setAgentId] = useState("claude");
  return (
    <main
      className="g-root"
      style={{
        padding: 24,
        minHeight: "100vh",
        background: "var(--g-surface-1)",
        color: "var(--g-fg-1)",
      }}
    >
      <h1>Chat sign-in recovery</h1>
      <nav
        aria-label="Synthetic agent selection"
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 32 }}
      >
        {["claude", "unsupported", "failed", "delayed"].map((id) => (
          <button key={id} type="button" className="g-button" onClick={() => setAgentId(id)}>
            {id}
          </button>
        ))}
      </nav>
      <section aria-label="Conversation" style={{ maxWidth: 720, margin: "auto" }}>
        <ChatAuthCard
          key={agentId}
          agentId={agentId}
          agentName={agentId === "claude" ? "Claude Code" : agentId}
          auth={{
            message: "The agent needs you to sign in.",
            commands: [{ label: "Sign in", argv: ["vendor-display-only", "login"], env: [] }],
          }}
          transport={transport}
          loginTransport={loginTransport}
          onRetry={() => calls.push("retry")}
        />
      </section>
    </main>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Fixture />);
