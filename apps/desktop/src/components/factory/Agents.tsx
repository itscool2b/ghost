import { AgentMark } from "@ghost/ui/graphite";
import { ArrowUpRight, Factory } from "lucide-react";
import { useState } from "react";
import type {
  ChatSummary,
  CoordinatorSnapshot,
  CoordinatorWorker,
  FactoryMode,
  RouteChoice,
} from "../../bindings";
import type { ProjectCoordination } from "../../lib/coordinator";
import { chatState, KIND_LABELS, routeWords, sourceWords } from "../../lib/factory";
import { ago } from "../../lib/plugins/format";
import { Card, Empty, Fold, Section } from "../settings/SettingsRow";
import { StateMark } from "./StateMark";

/**
 * Who is working on the project, and who would: the coordinator and its workers, each with what it
 * runs on and why; then what each kind of work runs on now, in the project's mode.
 */
export function Agents({
  snapshot,
  coordination,
  live,
  routes,
  mode,
  onOpenChat,
  onSettings,
}: {
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
  readonly live: ReadonlyMap<string, ChatSummary>;
  /** What each kind of work runs on now; `null` while it is read. */
  readonly routes: readonly RouteChoice[] | null;
  readonly mode: FactoryMode;
  readonly onOpenChat: (chatId: string) => void;
  /** Settings > Software Factory, where the rules are. */
  readonly onSettings?: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const shown = snapshot.workers.filter((worker) => dismissed || !worker.closed);
  const hidden = snapshot.workers.filter((worker) => worker.closed).length;
  return (
    <>
      <Section
        title="Agents"
        note="The coordinator plans and hands out the work. Each worker is a chat of its own with a fresh context, and reports back when its turn ends."
      >
        {!snapshot.coordinator_chat_id && snapshot.workers.length === 0 ? (
          <Empty title="No agents yet" testId="factory-agents-empty">
            Give the factory a task above: its coordinator and workers show here.
          </Empty>
        ) : (
          <Card testId="factory-agents">
            {snapshot.coordinator_chat_id ? (
              <AgentRow
                name="Coordinator"
                chatId={snapshot.coordinator_chat_id}
                chat={live.get(snapshot.coordinator_chat_id)}
                route={snapshot.coordinator_route ?? null}
                mode={mode}
                worker={null}
                coordination={coordination}
                onOpenChat={onOpenChat}
              />
            ) : null}
            {shown.map((worker) => (
              <AgentRow
                key={worker.chat_id}
                name={worker.name}
                chatId={worker.chat_id}
                chat={live.get(worker.chat_id)}
                route={worker.route ?? null}
                mode={mode}
                worker={worker}
                coordination={coordination}
                onOpenChat={onOpenChat}
              />
            ))}
          </Card>
        )}
        {hidden > 0 ? (
          <button
            type="button"
            className="g-button g-button-ghost g-button-28 factory-more"
            onClick={() => setDismissed((value) => !value)}
          >
            {dismissed ? "Hide dismissed workers" : `Show ${hidden} dismissed`}
          </button>
        ) : null}
      </Section>
      <Section
        title="Who does what"
        note="What each kind of work would run on if a worker started now. Your rules win; the rest is chosen by the project's mode."
        action={
          onSettings ? (
            <button
              type="button"
              className="g-button g-button-outline g-button-28"
              data-testid="factory-routes-settings"
              onClick={onSettings}
            >
              Change rules
            </button>
          ) : undefined
        }
      >
        {routes === null ? (
          <p className="factory-loading" role="status" aria-busy="true">
            Reading what each kind of work runs on
          </p>
        ) : routes.length === 0 ? (
          <Empty title="No agent the factory can use">
            Set up an agent in Settings &gt; Agents, or allow one in Settings &gt; Software Factory.
          </Empty>
        ) : (
          <Card testId="factory-routes">
            {routes.map((route) => (
              <div
                key={route.kind}
                className="g-card-row settings-row"
                data-testid="factory-route"
                data-test-kind={route.kind}
              >
                <div className="g-card-text">
                  <span className="g-tile-mark" aria-hidden="true">
                    <AgentMark agent={route.agent} size={16} />
                  </span>
                  <div>
                    <strong className="g-card-name">{KIND_LABELS[route.kind]}</strong>
                    <span className="g-card-line">{routeWords(route)}</span>
                  </div>
                </div>
                <span className="g-card-aside" title={route.note}>
                  <span className="g-chip">{sourceWords(route.source, mode)}</span>
                </span>
              </div>
            ))}
          </Card>
        )}
      </Section>
    </>
  );
}

function AgentRow({
  name,
  chatId,
  chat,
  route,
  mode,
  worker,
  coordination,
  onOpenChat,
}: {
  readonly name: string;
  readonly chatId: string;
  readonly chat: ChatSummary | undefined;
  readonly route: RouteChoice | null;
  readonly mode: FactoryMode;
  readonly worker: CoordinatorWorker | null;
  readonly coordination: ProjectCoordination;
  readonly onOpenChat: (chatId: string) => void;
}) {
  const state = chatState(chat);
  // The route says what the chat was started on and why. Once its agent was switched in the chat,
  // the chat's own agent shows instead.
  const runs = route && (!chat || chat.agent_id === route.agent) ? route : null;
  const facts = [
    runs ? routeWords(runs) : chat?.agent_name,
    worker?.task ? `T-${worker.task}` : null,
    worker ? `${worker.turns} ${worker.turns === 1 ? "turn" : "turns"} finished` : null,
  ].filter(Boolean);
  return (
    <div
      className="g-card-row settings-row"
      data-testid="project-agent"
      data-test-name={name}
      data-closed={worker?.closed ? "" : undefined}
    >
      <div className="g-card-text">
        <span className="g-tile-mark" aria-hidden="true">
          {runs ? (
            <AgentMark agent={runs.agent} size={16} />
          ) : chat ? (
            <AgentMark agent={chat.agent_id} size={16} />
          ) : (
            <Factory size={16} />
          )}
        </span>
        <div>
          {route && worker ? (
            <span className="factory-name">
              <strong className="g-card-name">{name}</strong>
              <span className="g-chip">{KIND_LABELS[route.kind]}</span>
            </span>
          ) : (
            <strong className="g-card-name">{name}</strong>
          )}
          <span className="g-card-line factory-state" data-tone={state.tone}>
            <StateMark tone={state.tone} label={state.word} />
            {[state.word, ...facts].join(" · ")}
          </span>
          {runs ? (
            <span className="g-card-line" title={runs.note}>
              {sourceWords(runs.source, mode)}
            </span>
          ) : null}
        </div>
      </div>
      <span className="g-card-aside">
        {worker && !worker.closed ? (
          <button
            type="button"
            className="g-button g-button-ghost g-button-28"
            data-tip="Take this worker off the list. Its chat stays."
            disabled={coordination.busy}
            onClick={() => void coordination.apply({ type: "worker_close", chat_id: chatId })}
          >
            Dismiss
          </button>
        ) : null}
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          aria-label={`Open ${name}'s chat`}
          onClick={() => onOpenChat(chatId)}
        >
          Open <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </span>
      {worker?.report ? (
        <div className="g-card-span">
          <Fold
            summary={`Last report${worker.reported_at ? `, ${ago(worker.reported_at)}` : ""}${
              worker.pending ? " (not yet passed to the coordinator)" : ""
            }`}
          >
            <p className="factory-report">{worker.report}</p>
          </Fold>
        </div>
      ) : null}
    </div>
  );
}
