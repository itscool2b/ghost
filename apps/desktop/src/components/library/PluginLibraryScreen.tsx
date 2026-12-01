import { AgentMark } from "@ghost/ui/graphite";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PluginLibrary } from "../../bindings";
import { vendorApi as nativeVendorApi, type VendorApi } from "../../lib/config-vendor/api";
import { errorMessage } from "../../lib/errors";
import { pluginsApi as nativePluginsApi, type PluginsApi } from "../../lib/plugins/api";
import { PluginLibraryLoader } from "../../lib/plugins/loading";
import type { SharedMcpApi } from "../../lib/sharedMcp";
import { AgentCustomize } from "./AgentCustomize";
import { type McpProject, SharedMcpPanel } from "./SharedMcpPanel";
import { UniversalPlugins, type UniversalSettings } from "./UniversalPlugins";
import "./library.css";
import "./plugin-library.css";

/**
 * Plugins & MCP, which Customize opens: the servers every agent shares, and each agent. An
 * agent's own MCP servers and plugins are changed in the agent's own program, which this page
 * opens with the command to type (AgentCustomize.tsx). Until December 2026 the page read each
 * agent's settings and listings itself and ran its own forms against them.
 */
export function PluginLibraryScreen({
  onBack,
  onAgents,
  initialAgent = "shared",
  api = nativePluginsApi,
  vendorApi = nativeVendorApi,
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
  readonly initialAgent?: string;
  readonly api?: PluginsApi;
  readonly vendorApi?: VendorApi;
  readonly embedded?: boolean;
  /** Settings names the page itself: the library then shows only its description and Refresh. */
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
  // The page opens on MCP servers (owner, 10 November 2026: they were "hiding" under an agent's
  // plugin lists, with no plain way to add one).
  const [selected, setSelected] = useState(initialAgent);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"refresh" | null>(null);
  // A search result opens its part of the page before Settings looks for its row.
  useLayoutEffect(() => {
    if (select) setSelected(select.agent);
  }, [select]);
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
  const agent = library?.agents.find((entry) => entry.agent_id === selected) ?? null;
  const Container = embedded ? "section" : "main";
  return (
    <Container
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
          {titled ? <h1>Plugins & MCP</h1> : null}
          <p>The MCP servers your agents share, and each agent's own settings.</p>
        </div>
        <div className="library-heading-actions">
          <button
            type="button"
            className="g-button g-button-ghost g-button-icon"
            aria-label="Refresh Plugins & MCP"
            title="Refresh"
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
      <div className="plugins-body">
        <nav className="plugins-agents" aria-label="Agents">
          <button
            type="button"
            aria-current={selected === "shared" ? "page" : undefined}
            onClick={() => setSelected("shared")}
          >
            MCP servers
          </button>
          {universal ? (
            <button
              type="button"
              data-testid="plugins-universal-nav"
              aria-current={selected === "universal" ? "page" : undefined}
              onClick={() => setSelected("universal")}
            >
              Universal plugins
            </button>
          ) : null}
          {(library?.agents ?? []).map((entry) => (
            <button
              type="button"
              key={entry.agent_id}
              aria-current={entry.agent_id === selected ? "page" : undefined}
              onClick={() => setSelected(entry.agent_id)}
            >
              <span className="plugins-agent-mark" aria-hidden="true">
                <AgentMark agent={entry.agent_id} size={16} ghost={!entry.installed} />
              </span>
              <span className="plugins-agent-name">{entry.name}</span>
            </button>
          ))}
          {library?.notices.length ? (
            <p className="plugins-agents-note">{library.notices[library.notices.length - 1]}</p>
          ) : null}
        </nav>
        <section
          className="plugins-main"
          aria-label={
            agent
              ? agent.name
              : selected === "universal" && universal
                ? "Universal plugins"
                : "Plugins & MCP"
          }
        >
          {selected === "universal" && universal ? (
            <UniversalPlugins {...universal} />
          ) : selected === "shared" ? (
            <SharedMcpPanel
              projects={projects}
              agents={(library?.agents ?? []).map((entry) => ({
                id: entry.agent_id,
                name: entry.name,
                installed: entry.installed,
              }))}
              initialProjectId={initialProjectId}
              api={mcpApi}
              activeChatId={activeChatId}
            />
          ) : agent ? (
            // An agent shows as soon as it is known: nothing here waits on reading its settings.
            <AgentCustomize
              key={agent.agent_id}
              agent={agent}
              api={vendorApi}
              onAgents={onAgents}
            />
          ) : loading ? (
            <p className="plugins-empty" role="status">
              Looking for your agents…
            </p>
          ) : (
            <div className="plugins-empty">
              <h2>Nothing to show</h2>
              <p>Refresh to read your agents again.</p>
            </div>
          )}
        </section>
      </div>
    </Container>
  );
}
