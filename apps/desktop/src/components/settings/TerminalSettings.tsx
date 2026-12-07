import { Terminal } from "lucide-react";
import type { Preferences } from "./preferences";
import { Switch } from "./SettingsRow";
import "../library/plugin-library.css";

/** What an agent can do with the agent terminal, in a person's words. The tool names are Ghost's. */
const AGENT_TOOLS: readonly (readonly [string, string])[] = [
  ["terminal_run", "Run a command and read its output"],
  ["terminal_start", "Start a dev server or a watcher"],
  ["terminal_read", "Read what a command printed since"],
  ["terminal_write", "Answer a command's question"],
  ["terminal_stop", "Stop a command"],
  ["terminal_list", "List the chat's commands"],
  ["terminal_env", "See the project's variable names"],
];

/**
 * Terminal, the agent terminal (docs/agent-terminal.md): Ghost's own, for every agent that takes
 * Ghost's tools, like Browser use, Mobile and Game. It comes with Ghost and cannot be added or
 * removed, only turned off, which stops every command agents run through it. The person's own
 * shells in the panel are not part of it.
 */
export function TerminalSettings({ prefs }: { readonly prefs: Preferences }) {
  const general = prefs.shown?.general ?? null;
  const on = general?.terminal ?? true;
  const opens = general?.terminal_opens ?? true;
  return (
    <div className="plugins-agent plugins-universal" data-testid="terminal-settings">
      {prefs.error ? (
        <p className="library-feedback" role="alert">
          {prefs.error}
        </p>
      ) : null}
      <section className="plugins-universal-card" aria-labelledby="plugins-universal-terminal">
        <div className="plugins-universal-head" data-setting="Terminal">
          <span className="plugins-universal-mark" aria-hidden="true">
            <Terminal size={18} />
          </span>
          <div className="plugins-universal-text">
            <h2 id="plugins-universal-terminal">Terminal</h2>
            <p>
              {on
                ? "Agents run commands in the terminal docked under the chat, in the chat's folder, with the project's variables as they are at that moment. You see each command as it runs, type into it and stop it."
                : "Off for every agent: agents get no terminal from Ghost and run commands in their own shells, and every command they started here is stopped. Your own terminals are not affected."}
            </p>
          </div>
          <Switch
            label="Terminal"
            testId="plugins-terminal"
            checked={on}
            disabled={general === null}
            onChange={(enabled) => prefs.change({ type: "terminal", enabled })}
          />
        </div>
        {on ? (
          <>
            <div className="plugins-universal-tools" data-setting="Terminal tools for agents">
              <div>
                <strong>Terminal tools for agents</strong>
                <span>
                  In the chat's own folder only. When the chat's access lets the agent run commands
                  without asking, they run at once; otherwise Ghost asks you before each one. Values
                  of the project's secrets are hidden in what Ghost shows and keeps.
                </span>
              </div>
              <ul aria-label="Terminal tools agents get">
                {AGENT_TOOLS.map(([tool, does]) => (
                  <li key={tool} title={tool}>
                    {does}
                  </li>
                ))}
              </ul>
            </div>
            <div className="plugins-universal-setting" data-setting="Show the agent's commands">
              <div>
                <strong>Show the agent's commands</strong>
                <span>
                  The terminal opens under the chat when the agent starts a command. If you hide it,
                  it stays hidden until the agent has been quiet for a minute.
                </span>
              </div>
              <Switch
                label="Show the agent's commands"
                testId="plugins-terminal-opens"
                checked={opens}
                disabled={general === null}
                onChange={(enabled) => prefs.change({ type: "terminal_opens", enabled })}
              />
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
