import { ArrowLeft, RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PluginLibrary } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { pluginsApi as nativePluginsApi, type PluginsApi } from "../../lib/plugins/api";
import { PluginLibraryLoader } from "../../lib/plugins/loading";
import type { SharedMcpApi } from "../../lib/sharedMcp";
import { customizeTransport, type TerminalTransport } from "../../lib/terminal";
import { AgentRows, type OpenAgent } from "./AgentCustomize";
import { type McpProject, SharedMcpPanel } from "./SharedMcpPanel";
import { UniversalPlugins, type UniversalSettings } from "./UniversalPlugins";
import "./library.css";
import "./plugin-library.css";

/**
 * Customize: each agent, one press from its MCP servers and plugins, and the servers every agent
 * shares. An agent's own MCP servers and plugins are changed in its own program, which this page
 * opens in a terminal on the page with the command typed (AgentCustomize.tsx). Until December
 * 2026 the page read each agent's settings itself and ran its own forms against them, and then
 * for a day sent the person to an agent's page with a tip to read.
 */
export function PluginLibraryScreen({
  onBack,
  onAgents,
  initialAgent = "shared",
  api = nativePluginsApi,
  agentTerminal = customizeTransport,
  embedded = false,
  titled = true,
  initialProjectId = null,
  projects = [],
  mcpApi,
  activeChatId,
  universal,
  select = null,
}: {
  readonly onBack: () => void;
  readonly onAgents?: () => void;
  /** Where the page opens: `shared` (the servers), `universal`, or an agent's id. */
  readonly initialAgent?: string;
  readonly api?: PluginsApi;
  /** Starts an agent's own program in a terminal; the app's own unless a preview gives one. */
  readonly agentTerminal?: (agentId: string) => TerminalTransport;
  readonly embedded?: boolean;
  /** Settings names the page itself: the page then shows only its description and Refresh. */
  readonly titled?: boolean;
  readonly initialProjectId?: string | null;
  readonly projects?: readonly McpProject[];
  readonly mcpApi?: SharedMcpApi;
  readonly activeChatId?: string | null;
  /** Settings' preferences: Universal plugins is offered with them. */
  readonly universal?: UniversalSettings;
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
  // A search result, or the part the page was opened on, is brought into view.
  const [focus, setFocus] = useState(select?.agent ?? initialAgent);
  useLayoutEffect(() => {
    if (select) setFocus(select.agent);
  }, [select]);
  useEffect(() => {
    if (!library || focus === "shared") return;
    const target = page.current?.querySelector<HTMLElement>(
      focus === "universal" ? "[data-part='universal']" : `[data-agent='${CSS.escape(focus)}']`,
    );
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
  const agents = library?.agents ?? [];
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
      <div className="library-heading">
        <div>
          {titled ? <h1>Customize</h1> : null}
          <p>Each agent's MCP servers and plugins, and the servers every agent shares.</p>
        </div>
        <div className="library-heading-actions">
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
        </div>
      </div>
      {error ? (
        <p className="library-feedback" role="alert">
          {error}
        </p>
      ) : null}
      <div className="customize-page">
        {library ? (
          <AgentRows
            agents={agents}
            open={open}
            onOpen={(next) => {
              rounds.current += 1;
              setOpen({ ...next, round: rounds.current });
            }}
            onClose={() => setOpen(null)}
            transport={agentTerminal}
            onAgents={onAgents}
          />
        ) : loading ? (
          <p className="customize-empty" role="status">
            Looking for your agents…
          </p>
        ) : (
          <p className="customize-empty">
            <strong>Nothing to show</strong>
            Look for agents again with the button above.
          </p>
        )}
        <SharedMcpPanel
          projects={projects}
          agents={agents.map((entry) => ({
            id: entry.agent_id,
            name: entry.name,
            installed: entry.installed,
          }))}
          initialProjectId={initialProjectId}
          api={mcpApi}
          activeChatId={activeChatId}
        />
        {universal ? (
          <div data-part="universal">
            <UniversalPlugins {...universal} />
          </div>
        ) : null}
        {library?.notices.length ? (
          <p className="customize-missing">{library.notices[library.notices.length - 1]}</p>
        ) : null}
      </div>
    </Container>
  );
}
