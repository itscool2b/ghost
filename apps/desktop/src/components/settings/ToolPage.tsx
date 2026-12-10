import type { ReactNode } from "react";
import type { Preferences } from "./preferences";
import { Card, Notice, Row, Section, State, Switch } from "./SettingsRow";

/** What an agent can do with a tool: Ghost's name for it, then the same in a person's words. */
export type AgentTools = readonly (readonly [tool: string, does: string])[];

/**
 * The page of one of Ghost's own tools (Browser, Mobile, Game, Terminal). All four are laid out
 * the same: the tool's switch with how it stands, what agents can do with it, then its own
 * settings. A tool comes with Ghost and cannot be added or removed, only turned off, which turns it
 * off for every agent; off, the page says what stopped and shows nothing that no longer applies.
 */
export function ToolPage({
  testId,
  name,
  mark,
  prefs,
  on,
  line,
  toggle,
  unavailable = null,
  tools,
  quiet,
  children,
  always,
}: {
  readonly testId: string;
  /** The tool's name: its head row and its switch. Settings' search finds the row by it. */
  readonly name: string;
  readonly mark: ReactNode;
  readonly prefs: Preferences;
  readonly on: boolean;
  /** What the tool is while it is on, and what stopped while it is off. */
  readonly line: string;
  readonly toggle: { readonly testId: string; readonly onChange: (enabled: boolean) => void };
  /** Why the tool cannot work on this computer, when it cannot. */
  readonly unavailable?: string | null;
  readonly tools: {
    /** The name Settings' search finds the list by. */
    readonly setting: string;
    /** The list's accessible name. */
    readonly label: string;
    /** Who gets the tools and what they may not do, in a line or two. */
    readonly note: ReactNode;
    readonly list: AgentTools;
  };
  /** The tool's own quiet rows, under its switch while it is on. */
  readonly quiet?: ReactNode;
  /** The sections after the tools, shown while the tool is on. */
  readonly children?: ReactNode;
  /** The sections that hold whether the tool is on or off. */
  readonly always?: ReactNode;
}) {
  // Until the preferences are read the switch waits; the page shows the tool as it comes, on.
  const loading = (prefs.shown?.general ?? null) === null;
  return (
    <div className="settings-tool" data-testid={testId}>
      {prefs.error ? (
        <Notice tone="danger" role="alert">
          {prefs.error}
        </Notice>
      ) : null}
      <Card>
        <Row
          title={name}
          mark={mark}
          detail={line}
          badge={
            on ? (
              unavailable ? (
                <State tone="amber">Cannot run here</State>
              ) : (
                <State tone="green">On for every agent</State>
              )
            ) : (
              <State tone="off">Off</State>
            )
          }
        >
          <Switch
            label={name}
            testId={toggle.testId}
            checked={on}
            disabled={loading}
            onChange={toggle.onChange}
          />
        </Row>
        {on ? quiet : null}
      </Card>
      {on && unavailable ? (
        <Notice tone="warning" role="status">
          {unavailable}
        </Notice>
      ) : null}
      {on ? (
        <Section title="Tools for agents" note={tools.note} setting={tools.setting}>
          <Card>
            <ul className="settings-tools" aria-label={tools.label}>
              {tools.list.map(([tool, does]) => (
                <li key={tool} className="g-chip" title={tool}>
                  {does}
                </li>
              ))}
            </ul>
          </Card>
        </Section>
      ) : null}
      {on ? children : null}
      {always}
    </div>
  );
}
