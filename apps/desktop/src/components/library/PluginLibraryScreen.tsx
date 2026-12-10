import { ArrowLeft, RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PluginLibrary } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { pluginsApi as nativePluginsApi, type PluginsApi } from "../../lib/plugins/api";
import { PluginLibraryLoader } from "../../lib/plugins/loading";
import { customizeTransport, type TerminalTransport } from "../../lib/terminal";
import { Empty, Notice, Section } from "../settings/SettingsRow";
import { AgentRows, type OpenAgent } from "./AgentCustomize";
import "./library.css";
import "./plugin-library.css";

/**
 * Customize: each agent, one press from its plugins and MCP servers. An agent's plugins and MCP
 * servers are its own, changed in its own program, which this page opens in a terminal under its
 * row (AgentCustomize.tsx). Until December 2026 the page read each agent's settings itself and
 * ran its own forms against them, then offered servers shared with every agent and a choice of
 * project folder; the owner asked for one button and nothing else (6 December 2026).
 */
export function PluginLibraryScreen({
  onBack,
  onAgents,
  initialAgent,
  api = nativePluginsApi,
  agentTerminal = customizeTransport,
  embedded = false,
  titled = true,
  select = null,
}: {
  readonly onBack: () => void;
  readonly onAgents?: () => void;
  /** An agent's id, to bring its row into view as the page opens. */
  readonly initialAgent?: string;
  readonly api?: PluginsApi;
  /** Starts an agent's own program in a terminal; the app's own unless a preview gives one. */
  readonly agentTerminal?: (agentId: string) => TerminalTransport;
  readonly embedded?: boolean;
  /** Settings names the page itself and says its one line: the page then starts at its list. */
  readonly titled?: boolean;
  /** Opens a part of the page (a search result in it): a new `id` asks again. */
  readonly select?: { readonly id: number; readonly agent: string } | null;
}) {
  const [library, setLibrary] = useState<PluginLibrary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"refresh" | null>(null);
  const [open, setOpen] = useState<OpenAgent | null>(null);
  const rounds = useRef(0);
  const page = useRef<HTMLElement>(null);
  // A search result, or the agent the page was opened on, is brought into view.
  const [focus, setFocus] = useState(select?.agent ?? initialAgent);
  useLayoutEffect(() => {
    if (select) setFocus(select.agent);
  }, [select]);
  useEffect(() => {
    if (!library || !focus) return;
    const target = page.current?.querySelector<HTMLElement>(`[data-agent='${CSS.escape(focus)}']`);
    target?.scrollIntoView({ block: "nearest" });
  }, [focus, library]);
  const alive = useRef(true);
  const loader = useRef(new PluginLibraryLoader());
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      loader.current.cancel();
    };
  }, []);
  const load = async (refresh: boolean) => {
    if (!alive.current) return;
    if (refresh) setBusy("refresh");
    setError(null);
    await loader.current.load(api, refresh, {
      value: (value) => {
        setLibrary(value);
        setLoading(false);
      },
      error: (reason) => setError(errorMessage(reason)),
      done: () => {
        setLoading(false);
        if (refresh) setBusy(null);
      },
    });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the first read only; Refresh reruns it.
  useEffect(() => {
    void load(false);
  }, [api]);
  const Container = embedded ? "section" : "main";
  return (
    <Container
      ref={page}
      className="library-screen plugins-screen g-root"
      data-embedded={embedded || undefined}
    >
      {!embedded ? (
        <>
          <div className="library-drag" data-tauri-drag-region="" />
          <header className="library-topbar">
            <button type="button" className="g-button g-button-ghost g-button-28" onClick={onBack}>
              <ArrowLeft size={14} aria-hidden="true" /> Back
            </button>
          </header>
        </>
      ) : null}
      {titled ? (
        <div className="library-heading">
          <div>
            <h1>Customize</h1>
            <p>Each agent manages its own plugins and MCP servers. Ghost opens it for you.</p>
          </div>
        </div>
      ) : null}
      <div className="customize-page">
        {error ? (
          <Notice tone="danger" role="alert">
            {error}
          </Notice>
        ) : null}
        <Section
          title="Your agents"
          action={
            <button
              type="button"
              className="g-button g-button-ghost g-button-icon"
              aria-label="Look for agents again"
              title="Look for agents again"
              onClick={() => void load(true)}
              disabled={loading || busy !== null}
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
          }
        >
          {library ? (
            <AgentRows
              agents={library.agents}
              open={open}
              onOpen={(agentId) => {
                rounds.current += 1;
                setOpen({ agentId, round: rounds.current });
              }}
              onClose={() => setOpen(null)}
              transport={agentTerminal}
              onAgents={onAgents}
            />
          ) : loading ? (
            <Notice role="status">Looking for your agents…</Notice>
          ) : (
            <Empty title="Nothing to show">
              Look for agents again with the button beside Your agents.
            </Empty>
          )}
        </Section>
        {library?.notices.length ? (
          <p className="settings-footnote">{library.notices[library.notices.length - 1]}</p>
        ) : null}
      </div>
    </Container>
  );
}
