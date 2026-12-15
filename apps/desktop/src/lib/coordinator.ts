import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ContextFile,
  type CoordinationMember,
  type CoordinatorAction,
  type CoordinatorChanged,
  type CoordinatorSnapshot,
  type CoordinatorTask,
  type CoordinatorTaskStatus,
  commands,
  type FactoryMode,
  type FactoryTaskInput,
  type RouteChoice,
} from "../bindings";
import { errorMessage } from "./errors";
import { inTauri, settle } from "./ipc";

/**
 * Software Factory (an experiment; stored as "coordinated projects"), as Rust exposes it
 * (src-tauri/src/coordinator_commands.rs). Everything here is the person acting in the window. A
 * coordinator's or a worker's own changes come through its chat's tools instead, and reach the
 * window through `subscribe`.
 */
export interface CoordinatorApi {
  snapshot(projectId: string): Promise<CoordinatorSnapshot>;
  /** Every coordinator and worker chat, for the sidebar's marks. */
  members(): Promise<CoordinationMember[]>;
  /** One Context file: as it reads now, or at one of its kept revisions. */
  file(projectId: string, path: string, revision: string | null): Promise<ContextFile>;
  /**
   * Gives the project's factory a task: starts its coordinator on it when there is none (or the
   * last one was archived), else sends it to the coordinator. Answers the project afterwards.
   */
  task(input: FactoryTaskInput): Promise<CoordinatorSnapshot>;
  /** What each kind of work runs on now: in the project's mode, or in Settings' without one. */
  routes(projectId: string | null): Promise<RouteChoice[]>;
  /** One change; answers the project as it reads afterwards. */
  apply(projectId: string, action: CoordinatorAction): Promise<CoordinatorSnapshot>;
  /** Calls `changed` after every committed change, the page's or an agent's. */
  subscribe(changed: (change: CoordinatorChanged) => void): () => void;
}

/** The window event Rust sends after each committed change (coordinator_commands.rs). */
export const COORDINATOR_CHANGED = "auracode-coordinator-changed";

function subscribeCoordinator(changed: (change: CoordinatorChanged) => void): () => void {
  if (!inTauri()) return () => {};
  let disposed = false;
  let stop: UnlistenFn | null = null;
  void listen<CoordinatorChanged>(COORDINATOR_CHANGED, ({ payload }) => {
    if (!disposed) changed(payload);
  })
    .then((unlisten) => {
      if (disposed) unlisten();
      else stop = unlisten;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    stop?.();
    stop = null;
  };
}

export const coordinatorApi: CoordinatorApi = {
  snapshot: (projectId) => settle(commands.coordinatorSnapshot(projectId)),
  members: () => settle(commands.coordinatorMembers()),
  file: (projectId, path, revision) => settle(commands.coordinatorFile(projectId, path, revision)),
  task: (input) => settle(commands.factoryTask(input)),
  routes: (projectId) => settle(commands.factoryRoutes(projectId)),
  apply: (projectId, action) => settle(commands.coordinatorApply(projectId, action)),
  subscribe: subscribeCoordinator,
};

export const TASK_COLUMNS: readonly { status: CoordinatorTaskStatus; name: string }[] = [
  { status: "todo", name: "To do" },
  { status: "doing", name: "Doing" },
  { status: "review", name: "Review" },
  { status: "done", name: "Done" },
];

/** A task's name everywhere: `T-12`. */
export function taskName(task: Pick<CoordinatorTask, "number">): string {
  return `T-${task.number}`;
}

/** Who wrote something, as the page says it: "you", "the coordinator" or a worker's name. */
export function sourceName(source: string): string {
  if (source === "you") return "You";
  if (source === "coordinator") return "Coordinator";
  if (source.startsWith("worker:")) return source.slice("worker:".length);
  return source;
}

/** How often a routine runs, in words: "every 5 minutes", "every 2 hours", "every day". */
export function everyWords(minutes: number): string {
  if (minutes % (24 * 60) === 0) {
    const days = minutes / (24 * 60);
    return days === 1 ? "every day" : days === 7 ? "every week" : `every ${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "every hour" : `every ${hours} hours`;
  }
  return `every ${minutes} minutes`;
}

export const ROUTINE_PRESETS: readonly { minutes: number; name: string }[] = [
  { minutes: 5, name: "Every 5 minutes" },
  { minutes: 15, name: "Every 15 minutes" },
  { minutes: 60, name: "Every hour" },
  { minutes: 6 * 60, name: "Every 6 hours" },
  { minutes: 24 * 60, name: "Every day" },
  { minutes: 7 * 24 * 60, name: "Every week" },
];

export interface ProjectCoordination {
  readonly snapshot: CoordinatorSnapshot | null;
  /** What the last read or change said when it failed, until the next one. */
  readonly error: string | null;
  /** A change this page asked for is still running. */
  readonly busy: boolean;
  /** Applies one change and shows the project as it reads afterwards. False when it was refused. */
  readonly apply: (action: CoordinatorAction) => Promise<boolean>;
  /** Gives the factory a task (it starts the coordinator when there is none). */
  readonly give: (
    task: string,
    options?: { readonly mode?: FactoryMode | null; readonly folderId?: string | null },
  ) => Promise<CoordinatorSnapshot | null>;
  readonly clearError: () => void;
}

/**
 * A project's factory as the window follows it: read when it opens, again after every committed
 * change to this project (an agent's included), and when the window regains focus.
 */
export function useProjectCoordination(
  api: CoordinatorApi,
  projectId: string,
): ProjectCoordination {
  const [snapshot, setSnapshot] = useState<CoordinatorSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  // A read that returns after a newer one started is dropped.
  const reads = useRef(0);

  const read = useCallback(() => {
    const mine = ++reads.current;
    api.snapshot(projectId).then(
      (next) => {
        if (alive.current && mine === reads.current) setSnapshot(next);
      },
      (failure) => {
        if (alive.current && mine === reads.current) setError(errorMessage(failure));
      },
    );
  }, [api, projectId]);

  useEffect(() => {
    alive.current = true;
    setSnapshot(null);
    setError(null);
    read();
    const stop = api.subscribe((change) => {
      if (change.project_id === "" || change.project_id === projectId) read();
    });
    window.addEventListener("focus", read);
    return () => {
      alive.current = false;
      stop();
      window.removeEventListener("focus", read);
    };
  }, [api, projectId, read]);

  const run = useCallback(async (work: () => Promise<CoordinatorSnapshot>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      reads.current++;
      if (alive.current) setSnapshot(next);
      return next;
    } catch (failure) {
      if (alive.current) setError(errorMessage(failure));
      return null;
    } finally {
      if (alive.current) setBusy(false);
    }
  }, []);

  const apply = useCallback(
    async (action: CoordinatorAction) => Boolean(await run(() => api.apply(projectId, action))),
    [api, projectId, run],
  );
  const give = useCallback(
    (
      task: string,
      options: { readonly mode?: FactoryMode | null; readonly folderId?: string | null } = {},
    ) =>
      run(() =>
        api.task({
          project_id: projectId,
          folder_id: options.folderId ?? null,
          task,
          mode: options.mode ?? null,
        }),
      ),
    [api, projectId, run],
  );
  const clearError = useCallback(() => setError(null), []);
  return { snapshot, error, busy, apply, give, clearError };
}

/** Every coordinator and worker chat by id, kept current, for the sidebar. Empty while off. */
export function useCoordinationMembers(
  api: CoordinatorApi,
  enabled: boolean,
): ReadonlyMap<string, CoordinationMember> {
  const [members, setMembers] = useState<ReadonlyMap<string, CoordinationMember>>(new Map());
  useEffect(() => {
    if (!enabled) {
      setMembers(new Map());
      return;
    }
    let live = true;
    let latest = 0;
    const read = () => {
      const request = ++latest;
      api.members().then(
        (found) => {
          if (live && request === latest)
            setMembers(new Map(found.map((member) => [member.chat_id, member])));
        },
        () => undefined,
      );
    };
    read();
    const stop = api.subscribe(read);
    return () => {
      live = false;
      stop();
    };
  }, [api, enabled]);
  return members;
}
