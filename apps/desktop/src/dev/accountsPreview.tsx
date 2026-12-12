/**
 * Added agent accounts on synthetic data: an agent's Accounts in its details, the composer's
 * account chip, and a chat's usage-limit card in each of its states (an account at its limit, only
 * the chat's model used up, the agent starting again on another account). `?accounts=none` starts
 * with no added account, `?accounts=unavailable` on a computer without secure storage. No native
 * call is made and no real token exists here.
 */
import "../styles.css";
import "../ui-tokens.css";
import "../chat.css";
import "../shell.css";
import "../components/setup/agents.css";
import "../components/setup/setup.css";
import "../components/settings/settings.css";
import { createRoot } from "react-dom/client";
import type { ConfigOption, UsageLimit } from "../bindings";
import { AccountPicker } from "../components/chat/AccountPicker";
import { UsageLimitCard } from "../components/chat/UsageLimitCard";
import { AgentAccounts } from "../components/setup/AgentAccounts";
import { createAccountsFixture, FIXTURE_TOKEN } from "./accountsFixture";

const variant = new URLSearchParams(location.search).get("accounts");
const fixture = createAccountsFixture(
  variant === "none" || variant === "unavailable" ? [] : ["Work"],
  variant === "unavailable"
    ? { unavailable: "This computer has no secure storage Ghost can keep account tokens in." }
    : variant === "nocapture"
      ? { tokenOutput: "missing" }
      : variant === "code"
        ? { tokenOutput: "code" }
        : {},
);
const managed: string[] = [];
/** What the cards asked for that is not an account switch: a model, another agent. */
const asked: string[] = [];
const limit: UsageLimit = {
  message: "You've hit your 5-hour limit · resets 5:30pm (America/New_York)",
  resets_at: Date.UTC(2026, 10, 1, 22, 30),
};
const fableLimit: UsageLimit = {
  message: "You've hit your weekly limit for Fable · resets Friday 9am",
  resets_at: Date.UTC(2026, 10, 6, 14, 0),
  kind: "model",
  model: "Fable",
};
const models: ConfigOption = {
  id: "model",
  name: "Model",
  description: null,
  category: "model",
  kind: {
    type: "select",
    current: "fable",
    choices: [
      { value: "default", name: "Default", description: "Fable 5.2 for most work", group: null },
      { value: "fable", name: "Fable 5.2", description: null, group: null },
      { value: "opus", name: "Opus 5.5", description: null, group: null },
      { value: "sonnet", name: "Sonnet 5.5", description: null, group: null },
    ],
  },
  pending: null,
};
const codex = { id: "codex", name: "Codex" };
Object.assign(window, {
  accountsFixture: {
    calls: () => [...fixture.calls],
    switched: () => fixture.switched(),
    managed: () => [...managed],
    asked: () => [...asked],
    token: FIXTURE_TOKEN,
  },
});

function Preview() {
  return (
    <main className="g-root accounts-preview">
      <h1>Agent accounts</h1>
      <section aria-labelledby="accounts-agents" className="accounts-preview-section">
        <h2 id="accounts-agents">Claude Code on the Agents page</h2>
        <div className="agent-list">
          <div className="agent-detail">
            <AgentAccounts agentId="claude" agentName="Claude Code" api={fixture} />
          </div>
        </div>
      </section>
      <section aria-labelledby="accounts-composer" className="accounts-preview-section">
        <h2 id="accounts-composer">The composer's account picker</h2>
        <div className="accounts-preview-composer" data-testid="composer-idle">
          <div className="chat-pickers">
            <AccountPicker
              chatId="chat-idle"
              agentId="claude"
              agentName="Claude Code"
              status="ready"
              runningAccount={null}
              model="opus Opus 5.5"
              held={false}
              api={fixture}
              onManage={() => managed.push("agents")}
            />
          </div>
        </div>
        <div className="accounts-preview-composer" data-testid="composer-running">
          <div className="chat-pickers">
            <AccountPicker
              chatId="chat-running"
              agentId="claude"
              agentName="Claude Code"
              status="running"
              runningAccount={null}
              model="opus Opus 5.5"
              held={false}
              api={fixture}
            />
          </div>
        </div>
        <div className="accounts-preview-composer" data-testid="composer-waiting">
          <div className="chat-pickers">
            <AccountPicker
              chatId="chat-waiting"
              agentId="claude"
              agentName="Claude Code"
              status="running"
              runningAccount={null}
              pending={{ account_id: "fixture-1", name: "Work", waiting: true }}
              model="opus Opus 5.5"
              held={false}
              api={fixture}
            />
          </div>
        </div>
        {/* Two chats on Work, whose Fable week is used up: its ring reads the window that limits
            each chat's model. */}
        {(
          [
            ["composer-work-opus", "opus Opus 5.5"],
            ["composer-work-fable", "fable Fable 5.2"],
          ] as const
        ).map(([testId, model]) => (
          <div key={testId} className="accounts-preview-composer" data-testid={testId}>
            <div className="chat-pickers">
              <AccountPicker
                chatId={testId}
                agentId="claude"
                agentName="Claude Code"
                status="ready"
                runningAccount="fixture-1"
                model={model}
                held={false}
                api={fixture}
              />
            </div>
          </div>
        ))}
      </section>
      <section aria-labelledby="accounts-chat" className="accounts-preview-section">
        <h2 id="accounts-chat">A chat at its usage limit</h2>
        <div data-testid="limit-account">
          <UsageLimitCard
            limit={limit}
            chatId="chat-limited"
            agentId="claude"
            agentName="Claude Code"
            accountId={null}
            api={fixture}
            model="opus Opus 5.5"
            otherAgent={codex}
            onOtherAgent={(id) => asked.push(`agent:${id}`)}
          />
        </div>
      </section>
      <section aria-labelledby="accounts-model" className="accounts-preview-section">
        <h2 id="accounts-model">Only the chat's model used up</h2>
        <div data-testid="limit-model">
          <UsageLimitCard
            limit={fableLimit}
            chatId="chat-fable"
            agentId="claude"
            agentName="Claude Code"
            accountId={null}
            api={fixture}
            model="fable Fable 5.2"
            modelOption={models}
            onModel={async (_option, value) => {
              asked.push(`model:${value}`);
            }}
            otherAgent={codex}
            onOtherAgent={(id) => asked.push(`agent:${id}`)}
          />
        </div>
      </section>
      <section aria-labelledby="accounts-switching" className="accounts-preview-section">
        <h2 id="accounts-switching">Starting again on another account</h2>
        <div data-testid="limit-switching">
          <UsageLimitCard
            limit={limit}
            chatId="chat-switching"
            agentId="claude"
            agentName="Claude Code"
            accountId={null}
            api={fixture}
            status="starting"
            pending={{ account_id: "fixture-1", name: "Work", waiting: false }}
          />
        </div>
      </section>
    </main>
  );
}

export function mountAccountsPreview(container: HTMLElement): void {
  const style = document.createElement("style");
  style.textContent = `
    .accounts-preview { min-height: 100vh; padding: 32px; background: var(--g-surface-1); color: var(--g-fg-1); }
    .accounts-preview h1 { margin: 0 0 24px; font-size: 20px; }
    .accounts-preview h2 { margin: 0 0 12px; font-size: 14px; color: var(--g-fg-2); font-weight: 500; }
    .accounts-preview-section { max-width: 760px; margin-bottom: 32px; }
    .accounts-preview .agent-detail { padding-top: 16px; border-radius: 14px; }
    .accounts-preview-composer { position: relative; display: flex; margin-top: 420px; padding: 8px; border-radius: 22px; background: var(--g-glass-pop); box-shadow: inset 0 0 0 1px var(--g-glass-rim); }
    .accounts-preview-composer + .accounts-preview-composer { margin-top: 16px; }
  `;
  document.head.append(style);
  createRoot(container).render(<Preview />);
}
