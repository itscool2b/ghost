import { AgentMark } from "@ghost/ui/graphite";
import { ArrowLeft, ChevronRight, Columns3, UsersRound } from "lucide-react";
import { type CSSProperties, useId, useState } from "react";
import type {
  ChatSummary,
  CoordinationMember,
  CoordinatorTask,
  CoordinatorWorker,
} from "../../bindings";
import { type CoordinatorApi, useProjectCoordination } from "../../lib/coordinator";
import { chatState, KIND_LABELS, routeWords } from "../../lib/factory";
import { Card } from "../settings/SettingsRow";
import { StateMark } from "./StateMark";

type OpenChat = (id: string) => void;

/** The same project subscription as the board. Never attach to a worker's event stream
 * just to display its status. Opening a worker is an explicit drill down. */
export function CoordinatorTeam({
  api,
  member,
  chats,
  onOpenChat,
  onBoard,
}: {
  readonly api: CoordinatorApi;
  readonly member: CoordinationMember;
  readonly chats: readonly ChatSummary[];
  readonly onOpenChat: OpenChat;
  readonly onBoard: () => void;
}) {
  const { snapshot, error } = useProjectCoordination(api, member.project_id);
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  if (member.role === "worker") {
    const coordinator = snapshot?.coordinator_chat_id;
    return (
      <div className="team-bar team-column">
        <button
          type="button"
          className="g-button g-button-ghost g-button-24"
          onClick={() => (coordinator ? onOpenChat(coordinator) : onBoard())}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {coordinator ? "Back to coordinator" : "Software Factory"}
        </button>
        <span className="team-trim">{member.name}</span>
      </div>
    );
  }
  const live = new Map(chats.map((chat) => [chat.id, chat]));
  const tasks = new Map(snapshot?.tasks.map((task) => [task.number, task]));
  const workers = (snapshot?.workers ?? [])
    .map((worker) => {
      const chat = live.get(worker.chat_id);
      return { worker, chat, state: chatState(chat) };
    })
    .filter(({ worker, state }) => !worker.closed || state.tone === "work" || state.tone === "you");
  const order = { you: 0, bad: 1, work: 2, idle: 3 };
  workers.sort((a, b) => order[a.state.tone] - order[b.state.tone]);
  const needs = workers.filter((row) => row.state.tone === "you").length;
  const running = workers.filter((row) => row.state.tone === "work").length;
  const done = snapshot?.tasks.filter((task) => task.status === "done").length ?? 0;
  const summary = [
    snapshot?.paused ? "Paused" : null,
    needs ? `${needs} need${needs === 1 ? "s" : ""} you` : null,
    running ? `${running} working` : null,
    tasks.size ? `${done} of ${tasks.size} tasks done` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className="team-column" aria-label="Coordinator team" data-testid="coordinator-team">
      <div className="team-bar">
        <button
          type="button"
          className="g-button g-button-ghost g-button-28"
          data-testid="team-toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((value) => !value)}
        >
          <ChevronRight size={14} aria-hidden="true" />{" "}
          {workers.length
            ? `${workers.length} ${workers.length === 1 ? "worker" : "workers"}`
            : "Team"}
        </button>
        <span className="factory-state" role="status">
          {needs || running ? (
            <StateMark tone={needs ? "you" : "work"} label={needs ? "Needs you" : "Working"} />
          ) : null}
          <span className="team-trim">
            {summary ||
              (snapshot
                ? workers.length
                  ? "Idle"
                  : "Waiting for assignments"
                : error
                  ? "Unavailable"
                  : "Loading team…")}
          </span>
        </span>
        {tasks.size ? (
          <span
            aria-hidden="true"
            className="g-meter"
            style={{ "--g-meter": done / tasks.size } as CSSProperties}
          />
        ) : null}
        <button
          type="button"
          className="g-button g-button-ghost g-button-28"
          onClick={onBoard}
          aria-label="Open Software Factory board"
        >
          <Columns3 size={14} aria-hidden="true" /> Board
        </button>
      </div>
      <div className="team-list" hidden={!expanded} id={id}>
        {error ? (
          <p role="alert" className="ui-error">
            {error}
          </p>
        ) : null}
        {workers.length ? (
          <Card>
            {workers.map(({ worker, chat, state }) => (
              <WorkerRow
                key={worker.chat_id}
                worker={worker}
                chat={chat}
                state={state}
                task={worker.task ? tasks.get(worker.task) : undefined}
                onOpenChat={onOpenChat}
              />
            ))}
          </Card>
        ) : snapshot ? (
          <div className="team-empty">
            <UsersRound size={16} aria-hidden="true" /> Tell your coordinator what to work on.
            Workers and reports will appear here.
          </div>
        ) : null}
      </div>
    </section>
  );
}

function WorkerRow({
  worker,
  chat,
  state,
  task,
  onOpenChat,
}: {
  readonly worker: CoordinatorWorker;
  readonly chat: ChatSummary | undefined;
  readonly state: ReturnType<typeof chatState>;
  readonly task: CoordinatorTask | undefined;
  readonly onOpenChat: OpenChat;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const route = !chat || chat.agent_id === worker.route?.agent ? worker.route : null;
  const agent = chat?.agent_id ?? route?.agent;
  const name = task?.title ?? worker.name;
  const model = route ? routeWords(route) : (chat?.agent_name ?? "Agent unavailable");
  const status =
    state.tone !== "idle"
      ? state.word
      : worker.pending
        ? "Report pending"
        : task?.status === "done"
          ? "Done"
          : worker.report
            ? "Reported"
            : state.word;
  return (
    <div data-testid="team-worker">
      <button
        className="g-card-open"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="g-card-text">
          <span className="g-tile-mark" aria-hidden="true">
            {agent ? <AgentMark agent={agent} size={16} /> : <UsersRound size={16} />}
          </span>
          <span className="team-copy">
            <strong className="g-card-name team-trim" title={name}>
              {name}
            </strong>
            <span className="g-card-line team-trim" title={model}>
              {model}
            </span>
          </span>
        </span>
        <span className="g-card-open-end">
          <span className="factory-state">
            <StateMark tone={state.tone} label={status} />
            {status}
          </span>
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      </button>
      {open ? (
        <div id={id} className="g-card-detail">
          <div className="g-card-line">
            {[
              worker.name,
              route && KIND_LABELS[route.kind],
              task && `T-${task.number} · ${task.title}`,
              model,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <p className="factory-report">{worker.report ?? "No report yet."}</p>
          <div className="g-actions">
            <button
              type="button"
              className="g-button g-button-outline g-button-24"
              onClick={() => onOpenChat(worker.chat_id)}
            >
              {chat?.needs_attention ? "Review request" : "View transcript"}
            </button>
          </div>
        </div>
      ) : (
        <div hidden id={id} />
      )}
    </div>
  );
}
