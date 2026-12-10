import { Terminal } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { TERMINAL_SIZES, terminalFonts } from "../../lib/terminalFont";
import { Select } from "../Select";
import type { Preferences } from "./preferences";
import { Card, Row, Section, Switch } from "./SettingsRow";
import { type AgentTools, ToolPage } from "./ToolPage";

/** What an agent can do with the agent terminal, in a person's words. The tool names are Ghost's. */
const AGENT_TOOLS: AgentTools = [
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
 * shells in the panel are not part of it, so how terminals draw their text is here whether the
 * agent terminal is on or off.
 */
export function TerminalSettings({ prefs }: { readonly prefs: Preferences }) {
  const general = prefs.shown?.general ?? null;
  const on = general?.terminal ?? true;
  const opens = general?.terminal_opens ?? true;
  return (
    <ToolPage
      testId="terminal-settings"
      name="Terminal"
      mark={<Terminal size={18} />}
      prefs={prefs}
      on={on}
      line={
        on
          ? "Agents run commands in the terminal docked under the chat, in the chat's folder, with the project's variables as they are at that moment. You see each command as it runs, type into it and stop it."
          : "Off for every agent: agents get no terminal from Ghost and run commands in their own shells, and every command they started here is stopped. Your own terminals are not affected."
      }
      toggle={{
        testId: "plugins-terminal",
        onChange: (enabled) => prefs.change({ type: "terminal", enabled }),
      }}
      tools={{
        setting: "Terminal tools for agents",
        label: "Terminal tools agents get",
        note: "In the chat's own folder only. When the chat's access lets the agent run commands without asking, they run at once; otherwise Ghost asks you before each one. Values of the project's secrets are hidden in what Ghost shows and keeps.",
        list: AGENT_TOOLS,
      }}
      quiet={
        <Row
          title="Show the agent's commands"
          detail="The terminal opens under the chat when the agent starts a command. If you hide it, it stays hidden until the agent has been quiet for a minute."
        >
          <Switch
            label="Show the agent's commands"
            testId="plugins-terminal-opens"
            checked={opens}
            disabled={general === null}
            onChange={(enabled) => prefs.change({ type: "terminal_opens", enabled })}
          />
        </Row>
      }
      always={
        <Section title="Text" note="Your own terminals and terminal chats, on this device.">
          <Card>
            <TerminalFontRows />
          </Card>
        </Section>
      }
    />
  );
}

/** "JetBrainsMono Nerd Font, 11 pt": what the person's terminal app uses, as its settings say it. */
function systemFontText(): string | null {
  const system = terminalFonts.system();
  if (!system) return null;
  const family = system.family === "ui-monospace" ? "SF Mono" : system.family;
  const size =
    system.size_points === null ? null : `${Math.round(system.size_points * 10) / 10} pt`;
  return [family, size].filter(Boolean).join(", ") || null;
}

/**
 * The terminals' font and size, this device's choice (lib/terminalFont.ts): the person's own
 * terminal app's by default, or Ghost's.
 */
function TerminalFontRows() {
  useSyncExternalStore(terminalFonts.subscribe, terminalFonts.getVersion, terminalFonts.getVersion);
  useEffect(() => {
    void terminalFonts.load();
  }, []);
  const preference = terminalFonts.preference();
  const system = terminalFonts.system();
  const systemText = systemFontText();
  const matching = system ? `Your terminal (${system.source})` : "Your terminal";
  return (
    <>
      <Row
        title="Terminal font"
        detail={
          preference.font === "system"
            ? systemText
              ? `Terminals and terminal chats draw like your own terminal app: ${systemText}.`
              : "Terminals draw like your own terminal app once Ghost finds its font; until then they use Ghost's."
            : "Terminals use Ghost's Geist Mono."
        }
      >
        <Select
          className="g-select settings-control settings-select"
          aria-label="Terminal font"
          data-testid="settings-terminal-font"
          value={preference.font}
          onChange={(event) =>
            terminalFonts.set({
              ...preference,
              font: event.currentTarget.value === "auracode" ? "auracode" : "system",
            })
          }
        >
          <option value="system">{matching}</option>
          <option value="auracode">Ghost's</option>
        </Select>
      </Row>
      <Row title="Terminal size" detail="The size of text in terminals and terminal chats.">
        <Select
          className="g-select settings-control settings-select"
          aria-label="Terminal size"
          data-testid="settings-terminal-size"
          value={preference.size === null ? "auto" : String(preference.size)}
          onChange={(event) => {
            const value = Number(event.currentTarget.value);
            terminalFonts.set({
              ...preference,
              size: event.currentTarget.value === "auto" || !Number.isFinite(value) ? null : value,
            });
          }}
        >
          <option value="auto">
            {preference.font === "system" ? "Same as the font" : "Default"}
          </option>
          {TERMINAL_SIZES.map((size) => (
            <option key={size} value={String(size)}>
              {size}
            </option>
          ))}
        </Select>
      </Row>
    </>
  );
}
