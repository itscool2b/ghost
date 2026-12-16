import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  AgentEntry,
  ChatRole,
  ChatRoles,
  ChatSummary,
  ManagedWorktree,
  PendingHandoff,
  RoleModel,
  SessionControlChange,
  StorageStatus,
  WorktreeRecreatePreview,
  WorktreeRun,
} from "../../bindings";
import { modelText, takesAccounts } from "../../lib/agentAccounts";
import { browserPanels } from "../../lib/browser";
import { ChatStore } from "../../lib/chat/chatStore";
import { FileLinkContext, type FileLinks, FileResolver } from "../../lib/chat/fileLinks";
import { takeFirstMessage } from "../../lib/chat/firstMessage";
import { errorActions, minutesLabel } from "../../lib/chat/present";
import { queueWaitView } from "../../lib/chat/queueWait";
import { useReviewComments } from "../../lib/chat/review";
import { stepText, switchAgent, switchLaterGoes, switchWhen } from "../../lib/chat/switchAgent";
import { newestTurnKey, shownTasks, taskDisplay, tasksByToolCall } from "../../lib/chat/tasks";
import { hasProcess, hasTurns, lastErrorKey } from "../../lib/chat/transcript";
import type { Transport } from "../../lib/chat/transport";
import { chatInterfaces, terminalSupported } from "../../lib/chatInterface";
import { composerDraft } from "../../lib/composerDraft";
import { errorMessage } from "../../lib/errors";
import { gamePanels } from "../../lib/game";
import { sameFolder } from "../../lib/gitWorkspace";
import { useMediaQuery, usePageVisible } from "../../lib/hooks";
import { inTauri } from "../../lib/ipc";
import { devicePanels } from "../../lib/mobile";
import type { ProjectTab } from "../../lib/projectTabs";
import { editorName } from "../../lib/projectTools";
import { buildOffer, buildPrompt, planRole, type RoleCatalog, roleChoice } from "../../lib/roles";
import { generalApi } from "../../lib/setup";
import { speechPlayer } from "../../lib/speech";
import type { TerminalPanels } from "../../lib/terminalPanel";
import { runLabel } from "../../lib/worktreeRun";
import { type AnnotationTarget, BrowserPanel } from "../browser/BrowserPanel";
import { NewAssets } from "../game/AssetsView";
import { GamePanel } from "../game/GamePanel";
import { DevicePanel } from "../mobile/DevicePanel";
import { AccountPicker } from "./AccountPicker";
import { AgentPill } from "./AgentPill";
import { BackgroundTasks } from "./BackgroundTasks";
import { CanvasBridge, CanvasPane } from "./CanvasPane";
import { ChangesPanel, type RewindRequest } from "./ChangesPanel";
import { ChatAuthCard } from "./ChatAuthCard";
import { ChatExportDialog } from "./ChatExportDialog";
import { ChatImagesProvider } from "./ChatImages";
import { ChatSetup } from "./ChatSetup";
import type { PaletteCommand } from "./CommandPalette";
import { Composer } from "./Composer";
import { ConversationDialog, type ConversationIntent } from "./ConversationDialog";
import { DebugBundleDialog } from "./DebugBundleDialog";
import { GitDialog } from "./GitDialog";
import { Header } from "./Header";
import { PermissionCard } from "./PermissionCard";
import { Pickers } from "./Pickers";
import type { PlanApproval } from "./PlanCard";
import { ProjectToolsDialog } from "./ProjectToolsDialog";
import { QuestionCard } from "./QuestionCard";
import { QueueList } from "./QueueList";
import { RecreateWorktreeDialog } from "./RecreateWorktreeDialog";
import { RolePicker } from "./RolePicker";
import { PendingHandoffBanner, SwitchAgentDialog } from "./SwitchAgent";
import { TaskPanel } from "./TaskPanel";
import { TerminalChat } from "./TerminalChat";
import { TerminalPanel } from "./TerminalPanel";
import { Transcript } from "./Transcript";
import type { TurnActions } from "./TurnView";
import { type TaskLink, TaskLinkContext } from "./taskLinks";
import { terminalChats } from "./terminalChatRuntime";
import { isPanelToggle } from "./terminalRuntime";
import { UsageLimitCard } from "./UsageLimitCard";

const noSubscribe = () => () => {};
const noVersion = () => 0;
/** Back to the conversation after the terminal panel hides. */
/** Where typing goes in the open chat: its composer, or a terminal chat's terminal. */
const focusComposer = () =>
  document
    .querySelector<HTMLElement>(
      '[data-testid="composer-input"], [data-testid="terminal-chat"] .xterm-helper-textarea',
    )
    ?.focus();

/** How long a stopped chat stays in front before its agent starts: clicking through starts none. */
export const OPEN_START_DELAY_MS = 1000;

/**
 * One open chat: its store joins the chat when the view mounts and detaches when it unmounts (the
 * parent keys the view by chat, so each chat gets its own store). Esc interrupts the running turn,
 * and a second Esc force-stops it.
 */
export function ChatView({
  chatId,
  transport,
  listed,
  project = null,
  projectId = null,
  onProjectPage,
  folderLabel = null,
  storage,
  agents,
  onOpenChat,
  active = true,
  onCommands,
  terminals = null,
  now,
  onManageAccounts,
  roles = null,
  onSetRole,
  team,
  coordinator,
  roleCatalog = generalApi,
  onOpenAgents,
  onRefreshAgents,
}: {
  readonly chatId: string;
  readonly transport: Transport;
  /** The chat as the chat list has it, which follows its folder state after the join. */
  readonly listed: ChatSummary | null;
  /** The name of the project the chat belongs to, when the workspace knows it. */
  readonly project?: string | null;
  /** That project's id, for a variable added from the composer. */
  readonly projectId?: string | null;
  /** Opens the project's page on a tab: from the header, its More menu and the composer. */
  readonly onProjectPage?: (tab: ProjectTab) => void;
  /** Rust's display label for the chat's selected project folder, including managed branches. */
  readonly folderLabel?: string | null;
  /** The polled storage status: a failed join retries, and an unsaved gap joins again, on change. */
  readonly storage: StorageStatus | null;
  readonly agents: readonly AgentEntry[] | null;
  readonly onOpenChat?: (id: string) => void;
  readonly active?: boolean;
  /** The chat's own actions, for the command palette: the header menu's items by name. */
  readonly onCommands?: (commands: readonly PaletteCommand[]) => void;
  /** The chat screen's docked terminals; they outlive this view, so shells survive a chat switch. */
  readonly terminals?: TerminalPanels | null;
  /** The store's clock (the still-working hint's); the development previews move it. */
  readonly now?: () => number;
  /** Opens the Agents page, where accounts are added, chosen for new chats and removed. */
  readonly onManageAccounts?: () => void;
  /** This chat's Plan with and Build with (lib/roles.ts), as the workspace has them. */
  readonly roles?: ChatRoles | null;
  /** Saves one of them; none: the chat has no Plan and build part (New chat, a fixture). */
  readonly team?: React.ReactNode;
  readonly coordinator?: boolean;
  readonly onSetRole?: (role: ChatRole, choice: RoleModel | null) => Promise<void>;
  /** What a role's other agent last listed: its models and thinking levels. */
  readonly roleCatalog?: RoleCatalog;
  /** Opens Settings > Agents, for an agent the chat cannot install or sign in here. */
  readonly onOpenAgents?: () => void;
  /** Detects the agents again, after the agent pill installed one. */
  readonly onRefreshAgents?: () => unknown;
}) {
  const [store] = useState(() => new ChatStore(chatId, transport, now ? { now } : {}));
  // Reading aloud belongs to the chat it was started in: closing the chat, or opening another,
  // ends it, so no voice is left talking with its stop button out of reach.
  useEffect(() => () => speechPlayer.stop(), []);
  // New chat's first message (type first): sent once as the chat opens, as its message box would
  // send it. Words that cannot go wait in the message box instead of being lost.
  useEffect(() => {
    const first = takeFirstMessage(chatId);
    if (first === null) return;
    void store.send(first).then((sent) => {
      if (!sent) composerDraft(chatId, transport.composer).update({ text: first });
    });
  }, [chatId, store, transport]);
  const terminalOpen = useSyncExternalStore(
    terminals?.subscribe ?? noSubscribe,
    () => terminals?.panel(chatId).open ?? false,
    () => false,
  );
  // An agent's command runs in the chat's panel: the header's button says so while it is hidden.
  const agentCommandRunning = useSyncExternalStore(
    terminals?.subscribe ?? noSubscribe,
    () => terminals?.agentRunning(chatId) ?? false,
    () => false,
  );
  const [changesOpen, setChangesOpen] = useState(false);
  // The browser beside the chat (the Browser plugin): open or not, its width and Full view, per
  // chat on this device. It shares the side with Changes and the task panel.
  const browserStore = transport.browser ?? null;
  useSyncExternalStore(browserPanels.subscribe, browserPanels.getVersion, browserPanels.getVersion);
  useSyncExternalStore(
    browserStore?.subscribe ?? noSubscribe,
    browserStore?.getVersion ?? noVersion,
    browserStore?.getVersion ?? noVersion,
  );
  const placement = browserPanels.of(chatId);
  const wide = useMediaQuery("(min-width: 1200px)");
  // The device beside the chat (the Mobile plugin): open or not, per chat on this device. It
  // shares the side with the browser, Changes and the task panel.
  const mobileStore = transport.mobile ?? null;
  useSyncExternalStore(devicePanels.subscribe, devicePanels.getVersion, devicePanels.getVersion);
  useSyncExternalStore(
    mobileStore?.subscribe ?? noSubscribe,
    mobileStore?.getVersion ?? noVersion,
    mobileStore?.getVersion ?? noVersion,
  );
  // The game beside the chat (the Game plugin): open or not, per chat on this device. It shares
  // the side with the device, the browser, Changes and the task panel.
  const gameStore = transport.game ?? null;
  useSyncExternalStore(gamePanels.subscribe, gamePanels.getVersion, gamePanels.getVersion);
  useSyncExternalStore(
    gameStore?.subscribe ?? noSubscribe,
    gameStore?.getVersion ?? noVersion,
    gameStore?.getVersion ?? noVersion,
  );
  // The side holds one pane. Opening `keep` closes the rest; a pane of the agent's that the
  // person swaps for another pane stays closed for that stretch of the agent's work, while one
  // that only made way for Changes or a task comes back when they close.
  const clearSide = useCallback(
    (keep: "browser" | "device" | "game" | "changes" | "task") => {
      const swapped = keep === "browser" || keep === "device" || keep === "game";
      if (keep !== "changes") setChangesOpen(false);
      if (keep !== "task") setOpenTaskId(null);
      if (keep !== "browser" && browserPanels.of(chatId).open) {
        browserPanels.set(chatId, { open: false });
      }
      if (keep !== "device" && devicePanels.open(chatId)) {
        devicePanels.set(chatId, false);
        if (swapped) mobileStore?.closed(chatId);
      }
      if (keep !== "game" && gamePanels.open(chatId)) {
        gamePanels.set(chatId, false);
        if (swapped) gameStore?.closed(chatId);
      }
    },
    [chatId, mobileStore, gameStore],
  );
  const setBrowserOpen = useCallback(
    (open: boolean) => {
      browserPanels.set(chatId, { open });
      if (open) clearSide("browser");
    },
    [chatId, clearSide],
  );
  const setDeviceOpen = useCallback(
    (open: boolean) => {
      devicePanels.set(chatId, open);
      if (!open) mobileStore?.closed(chatId);
      if (open) clearSide("device");
    },
    [chatId, mobileStore, clearSide],
  );
  const setGameOpen = useCallback(
    (open: boolean) => {
      gamePanels.set(chatId, open);
      if (!open) gameStore?.closed(chatId);
      if (open) clearSide("game");
    },
    [chatId, gameStore, clearSide],
  );
  // The canvas takes the transcript's place above the composer; the drawing stays with the chat.
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [canvasBridge] = useState(() => new CanvasBridge());
  // Ctrl+F (Cmd+F on macOS) opens find in chat, or focuses its field again.
  const [findRequest, setFindRequest] = useState(0);
  // A Rewind on a sent message: Changes opens on the files before that turn, all selected.
  const [rewind, setRewind] = useState<RewindRequest | null>(null);
  // Comments on Changes' diffs, kept while the panel and this view close, until sent or discarded.
  const [reviewComments, changeReviewComments] = useReviewComments(chatId);
  // The background task the right panel follows; it and the Changes panel share the panel's place.
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [gitOpen, setGitOpen] = useState(false);
  // Run, for a worktree chat whose folder setup saved a command. Read again when the Git dialog,
  // where setup is edited, closes.
  const [run, setRun] = useState<WorktreeRun | null>(null);
  useEffect(() => {
    if (gitOpen) return;
    let current = true;
    transport.run?.info(chatId).then(
      (value) => {
        if (current) setRun(value);
      },
      () => {
        if (current) setRun(null);
      },
    );
    return () => {
      current = false;
    };
  }, [transport.run, chatId, gitOpen]);
  const runningTab = useSyncExternalStore(
    terminals?.subscribe ?? noSubscribe,
    () => terminals?.runningTab(chatId) ?? null,
    () => null,
  );
  // What this chat's terminal panel had open when Ghost last closed, offered back once.
  useEffect(() => {
    terminals?.restore(chatId);
  }, [terminals, chatId]);
  const startRun = useCallback(() => {
    if (!terminals || !transport.run || !run?.command) return;
    terminals.runTab(
      chatId,
      transport.run.terminal(chatId),
      run.folder,
      `http://localhost:${run.port}`,
    );
  }, [terminals, transport.run, run, chatId]);
  const [dialog, setDialog] = useState<"tools" | "export" | "debug" | null>(null);
  const [continuation, setContinuation] = useState<ConversationIntent | null>(null);
  const [handoff, setHandoff] = useState<PendingHandoff | null>(null);
  const [canContinueHere, setCanContinueHere] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [handoffLoaded, setHandoffLoaded] = useState(!transport.conversation);
  const [handoffRevision, setHandoffRevision] = useState(0);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const setup = state.session?.worktree_setup;
  const setupState = setup?.state;
  const setupGeneration = setup?.generation;
  useEffect(() => {
    void setupGeneration;
    if (
      terminals &&
      setupState &&
      setupState !== "succeeded" &&
      setupState !== "running" &&
      terminals.panel(chatId).tabs.length === 0
    )
      terminals.showReview(chatId);
  }, [terminals, chatId, setupGeneration, setupState]);

  useEffect(() => {
    void store.open();
    return () => store.close();
  }, [store]);

  useEffect(() => {
    if (storage !== null) store.storageChanged(storage);
  }, [store, storage]);

  // The browser's toggle as it is this render, for the shortcut (null while it is not offered).
  const browserToggle = useRef<(() => void) | null>(null);
  const deviceToggle = useRef<(() => void) | null>(null);
  const gameToggle = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "f" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        setFindRequest((count) => count + 1);
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "b" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        if (!browserToggle.current) return;
        event.preventDefault();
        browserToggle.current();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "d" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        if (!deviceToggle.current) return;
        event.preventDefault();
        deviceToggle.current();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "g" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        if (!gameToggle.current) return;
        event.preventDefault();
        gameToggle.current();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "j" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        setChangesOpen((open) => !open);
        return;
      }
      // Ctrl+` (Cmd+` on macOS) shows or hides the terminal panel; with Shift it adds a terminal.
      if (
        terminals &&
        isPanelToggle(event) &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        if (event.shiftKey) void terminals.newTab(chatId);
        else {
          const hiding = terminals.panel(chatId).open;
          terminals.toggle(chatId);
          if (hiding) focusComposer();
        }
        return;
      }
      if (event.key === "Escape" && !event.defaultPrevented) void store.escape();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [store, active, terminals, chatId]);

  useEffect(() => {
    if (changesOpen) clearSide("changes");
  }, [changesOpen, clearSide]);
  const openTask = useCallback(
    (taskId: string) => {
      clearSide("task");
      setOpenTaskId(taskId);
    },
    [clearSide],
  );
  const tasks = state.transcript.tasks;
  // The transcript's Open actions change only when a call's task or its title does, so a task's
  // progress does not re-render every tool row.
  const linkSignature = JSON.stringify(
    [...tasksByToolCall(tasks)].map(([call, taskId]) => [
      call,
      taskId,
      tasks.get(taskId)?.task.title ?? "",
    ]),
  );
  const taskLinks = useMemo(() => {
    const links = new Map(
      (JSON.parse(linkSignature) as [string, string, string][]).map(
        ([call, taskId, title]) => [call, { taskId, title }] as const,
      ),
    );
    return (toolCallId: string): TaskLink | null => {
      const link = links.get(toolCallId);
      return link ? { title: link.title, open: () => openTask(link.taskId) } : null;
    };
  }, [linkSignature, openTask]);
  const openTaskItem = openTaskId === null ? undefined : tasks.get(openTaskId);
  const openTaskCommand = useMemo(() => {
    const callId = openTaskItem?.task.kind === "command" ? openTaskItem.task.tool_call_id : null;
    const call = callId === null ? undefined : state.transcript.items.get(`tool:${callId}`);
    const input = call?.kind === "tool" ? call.rawInput : null;
    return input !== null && typeof input === "object" && !Array.isArray(input)
      ? typeof input.command === "string"
        ? input.command
        : null
      : null;
  }, [openTaskItem, state.transcript.items]);
  const loadBlob = useCallback((sha256: string) => void store.loadBlob(sha256), [store]);

  const status = state.session?.status ?? state.chat?.status ?? "stopped";
  // Chat or Terminal: this device's choice for this chat, for agents with a terminal.
  useSyncExternalStore(
    chatInterfaces.subscribe,
    chatInterfaces.getVersion,
    chatInterfaces.getVersion,
  );
  const interfaceView = state.chat ? chatInterfaces.of(chatId, state.chat.agent_id) : "chat";
  // Chat view only (owner, 9 November 2026: not in Terminal), while the plugin is on.
  const browserUsable =
    browserStore?.usable() === true && interfaceView === "chat" && state.chat !== null;
  const browserOpen = browserUsable && placement.open;
  browserToggle.current = browserUsable
    ? () => setBrowserOpen(!browserPanels.of(chatId).open)
    : null;
  // The Device pane: Chat view only, while the Mobile plugin is on.
  const deviceUsable =
    mobileStore?.usable() === true && interfaceView === "chat" && state.chat !== null;
  const deviceOpen = deviceUsable && devicePanels.open(chatId);
  deviceToggle.current = deviceUsable ? () => setDeviceOpen(!devicePanels.open(chatId)) : null;
  // The Game pane: Chat view only, while the Game plugin is on. Its button is in the header of
  // chats that have a game (the folder holds one, one of its games runs, or the person turned
  // Game on for it) and of any chat whose pane is open; elsewhere it is in the More menu, since
  // most chats are not games.
  const gameUsable =
    gameStore?.usable() === true && interfaceView === "chat" && state.chat !== null;
  const gameOpen = gameUsable && gamePanels.open(chatId);
  const gameOffered = gameUsable && (gameOpen || gameStore?.offered(chatId) === true);
  gameToggle.current = gameUsable ? () => setGameOpen(!gamePanels.open(chatId)) : null;
  // What the chat's folder holds is looked at when the chat is shown and after each of its turns:
  // a game the agent has just made gets its button without anything being reopened.
  const lookAgain = `${chatId}:${status === "running" ? "busy" : "idle"}`;
  useEffect(() => {
    void lookAgain;
    if (active && interfaceView === "chat") gameStore?.look(chatId);
  }, [gameStore, chatId, active, interfaceView, lookAgain]);
  // An agent that opens a page shows it, unless Changes, a task, the device or the game holds
  // the side.
  const sideTaken = useRef(false);
  sideTaken.current = changesOpen || openTaskId !== null || deviceOpen || gameOpen;
  // An agent that calls on the chat's device opens its pane, before it even has a device (owner,
  // 24 November 2026: "the agent should be able to open the phone and start working"). The pane
  // takes the side from the browser, but never from Changes or a task the person has open: then
  // the phone button says the agent is on the device, and the pane opens when they close.
  const summoned = deviceUsable && mobileStore?.summoned(chatId) === true;
  const sideHeld = changesOpen || openTaskId !== null;
  const [deviceSummoned, setDeviceSummoned] = useState(false);
  useEffect(() => {
    if (!summoned || !mobileStore) return;
    if (devicePanels.open(chatId)) {
      mobileStore.answer(chatId);
      setDeviceSummoned(true);
      return;
    }
    if (sideHeld) return;
    mobileStore.answer(chatId);
    setDeviceSummoned(true);
    setDeviceOpen(true);
  }, [summoned, sideHeld, chatId, mobileStore, setDeviceOpen]);
  useEffect(() => {
    if (!deviceOpen) setDeviceSummoned(false);
  }, [deviceOpen]);
  const agentOnDevice =
    deviceUsable &&
    !deviceOpen &&
    (summoned || (mobileStore?.held(chatId)?.agent ?? null) !== null);
  // The same for the chat's game: an agent that runs or plays it opens its pane, taking the
  // side from the browser and the device, but never from Changes or a task.
  const gameSummoned = gameOffered && gameStore?.summoned(chatId) === true;
  useEffect(() => {
    if (!gameSummoned || !gameStore) return;
    if (gamePanels.open(chatId)) {
      gameStore.answer(chatId);
      return;
    }
    if (sideHeld) return;
    gameStore.answer(chatId);
    setGameOpen(true);
  }, [gameSummoned, sideHeld, chatId, gameStore, setGameOpen]);
  const agentOnGame =
    gameOffered && !gameOpen && (gameSummoned || (gameStore?.of(chatId)?.agent ?? null) !== null);
  useEffect(() => {
    if (!browserStore || !browserUsable) return;
    return browserStore.onEvent((event) => {
      if (event.type !== "agent" || event.chat_id !== chatId || !event.opened) return;
      if (!active || sideTaken.current || browserPanels.of(chatId).open) return;
      setBrowserOpen(true);
    });
  }, [browserStore, browserUsable, chatId, active, setBrowserOpen]);
  // File names in the chat open in the person's editor; without one installed they stay text.
  const files = transport.files;
  const [opensIn, setOpensIn] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    files?.editors().then(
      (found) => {
        if (current) setOpensIn(found.opens_in === null ? null : editorName[found.opens_in]);
      },
      () => {
        // Without the list the names stay text, as with no editor installed.
      },
    );
    return () => {
      current = false;
    };
  }, [files]);
  const resolver = useMemo(() => (files ? new FileResolver(chatId, files) : null), [files, chatId]);
  // A turn that ends may have written files its answer names: names that were not files are
  // checked again.
  useEffect(() => {
    if (status === "ready") resolver?.refresh();
  }, [status, resolver]);
  const [fileNote, setFileNote] = useState<{ text: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!fileNote) return;
    const clear = setTimeout(() => setFileNote(null), fileNote.failed ? 10_000 : 4000);
    return () => clearTimeout(clear);
  }, [fileNote]);
  const fileLinks = useMemo<FileLinks | null>(
    () =>
      files && resolver && opensIn
        ? {
            resolver,
            editorName: opensIn,
            open: (file, line, column) => {
              setFileNote(null);
              files.open(chatId, file, line, column).then(
                (editor) => {
                  setOpensIn(editorName[editor]);
                  setFileNote({ text: `Opened ${file} in ${editorName[editor]}.`, failed: false });
                },
                (failure) => setFileNote({ text: errorMessage(failure), failed: true }),
              );
            },
          }
        : null,
    [files, resolver, opensIn, chatId],
  );
  useEffect(() => {
    void status;
    void handoffRevision;
    if (!transport.conversation || state.phase !== "live") return;
    let stale = false;
    setHandoffLoaded(false);
    void Promise.all([
      transport.conversation.pending(chatId),
      transport.conversation.turns(chatId, null),
    ])
      .then(([value, history]) => {
        if (!stale) {
          setHandoff(value);
          setCanContinueHere(history.can_continue_here === true && value === null);
          setHandoffError(null);
          setHandoffLoaded(true);
        }
      })
      .catch((error) => {
        if (!stale) setHandoffError(errorMessage(error));
      });
    return () => {
      stale = true;
    };
  }, [transport.conversation, state.phase, chatId, status, handoffRevision]);
  const live = hasProcess(status);
  // Git changes wait only for an agent at work: a ready one stays, or is stopped by Rust first.
  const working = live && status !== "ready";
  const runningTasks = shownTasks(tasks).filter(
    (item) => taskDisplay(item, live, state.liveTasks) === "running",
  ).length;
  const resumable =
    (state.session?.native_session_id ?? null) !== null || hasTurns(state.transcript);
  const newestError = lastErrorKey(state.transcript);
  const pendingRequests = useMemo(
    () =>
      live
        ? [...state.transcript.items.values()].filter(
            (item) =>
              (item.kind === "permission" ||
                (item.kind === "question" && item.request.prompt.type !== "notify")) &&
              item.resolution === null &&
              state.requests.get(item.request.request_id)?.gone !== true,
          )
        : [],
    [state.transcript.items, state.requests, live],
  );
  const dockedRequests = useMemo(
    () =>
      new Set(
        pendingRequests.flatMap((item) =>
          item.kind === "permission" || item.kind === "question" ? [item.request.request_id] : [],
        ),
      ),
    [pendingRequests],
  );
  // Queue every request, but only the oldest owns the composer. Resolving or withdrawing it
  // reveals the next one, without exposing duplicate controls in the transcript.
  const currentRequest = pendingRequests[0];
  const requestId = currentRequest?.key ?? null;
  const previousRequest = useRef<string | null>(null);
  const requestDock = useRef<HTMLElement>(null);
  useEffect(() => {
    if (requestId === previousRequest.current) return;
    previousRequest.current = requestId;
    if (!active) return;
    const focused = document.activeElement;
    if (
      focused !== document.body &&
      !(
        focused instanceof HTMLElement &&
        focused.closest(".chat-compose-slot, .chat-permission-dock")
      )
    )
      return;
    if (requestId !== null) requestDock.current?.focus();
    else focusComposer();
  }, [requestId, active]);

  // A start that failed because the folder is missing, where the folder is this chat's app-owned
  // worktree deleted by hand: its card offers the Git workspace's Recreate folder review.
  const newestItem = newestError ? state.transcript.items.get(newestError) : undefined;
  const chatFolder = (listed ?? state.chat)?.folder ?? null;
  const folderMissing =
    (newestItem?.kind === "error" && newestItem.errorKind === "folder_missing") ||
    listed?.folder_state === "missing";
  const [missingTree, setMissingTree] = useState<ManagedWorktree | null>(null);
  const [recreate, setRecreate] = useState<WorktreeRecreatePreview | null>(null);
  const [recreateNote, setRecreateNote] = useState<{ text: string; failed: boolean } | null>(null);
  useEffect(() => {
    const git = transport.git;
    if (!git || !folderMissing || live || chatFolder === null) {
      setMissingTree(null);
      return;
    }
    let current = true;
    git.list(chatId).then(
      (trees) => {
        if (current)
          setMissingTree(
            trees.find((tree) => tree.state === "missing" && sameFolder(tree.path, chatFolder)) ??
              null,
          );
      },
      () => {
        if (current) setMissingTree(null);
      },
    );
    return () => {
      current = false;
    };
  }, [transport.git, chatId, folderMissing, live, chatFolder]);
  useEffect(() => {
    if (live) setRecreateNote(null);
  }, [live]);
  const reviewRecreate = useCallback(async () => {
    if (!transport.git || !missingTree) return;
    setRecreateNote(null);
    try {
      setRecreate(await transport.git.recreatePreview(chatId, missingTree.id));
    } catch (error) {
      setRecreateNote({ text: errorMessage(error), failed: true });
    }
  }, [transport.git, missingTree, chatId]);

  // A chat opened with its agent stopped (after a restart, after the idle stop) starts it once the
  // chat has stayed in front for a moment, so Plan, the model and access can be chosen before the
  // first message. Once per opening: an agent the person stops here stays stopped, and clicking
  // through chats starts none of them. A chat that must first be asked how to continue waits, and
  // so does every chat while the window is hidden (opened at sign-in): nothing starts unseen.
  const warmed = useRef<string | null>(null);
  // The agent running here spends the opening too, however it came to run: a chat opened while
  // its agent worked was never started by this, and stopped an agent the person had just stopped
  // (Stop, or stopping it to revert files) from staying stopped.
  useEffect(() => {
    if (live) warmed.current = chatId;
  }, [live, chatId]);
  const pageVisible = usePageVisible();
  const warmable =
    pageVisible &&
    active &&
    state.phase === "live" &&
    status === "stopped" &&
    handoffLoaded &&
    handoff === null &&
    !canContinueHere &&
    handoffError === null &&
    missingTree === null;
  useEffect(() => {
    if (!warmable || warmed.current === chatId) return;
    const timer = window.setTimeout(() => {
      warmed.current = chatId;
      void store.warm();
    }, OPEN_START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [warmable, chatId, store]);

  const startSession = useCallback(
    (fresh: boolean) => {
      if (fresh && transport.conversation) setContinuation({ type: "fresh_session" });
      else if (canContinueHere && transport.conversation)
        setContinuation({ type: "continue_here" });
      else void store.start(fresh);
    },
    [store, transport.conversation, canContinueHere],
  );

  // The header menu's actions, by name, for the command palette.
  useEffect(() => {
    if (!onCommands) return;
    const desktop = inTauri();
    const commands: PaletteCommand[] = [
      ...(transport.changes
        ? [
            {
              id: "chat-changes",
              title: changesOpen ? "Hide changes" : "Show changes",
              detail: "The files this chat changed",
              run: () => setChangesOpen((open) => !open),
            },
          ]
        : []),
      ...(transport.git
        ? [
            {
              id: "chat-git",
              title: "Git workspace",
              detail: "Branches, worktrees and pull requests for this chat",
              run: () => setGitOpen(true),
            },
          ]
        : []),
      ...(terminals
        ? [
            {
              id: "chat-terminal",
              title: terminalOpen ? "Hide terminal" : "Show terminal",
              detail: "Shells in this chat's folder, docked under the conversation",
              run: () => terminals.toggle(chatId),
            },
            {
              id: "chat-terminal-new",
              title: "New terminal",
              detail: "Another shell in this chat's folder",
              run: () => void terminals.newTab(chatId),
            },
          ]
        : []),
      ...(desktop
        ? [
            {
              id: "chat-tools",
              title: "Open in editor",
              detail: "Open this chat's folder in a detected editor",
              run: () => setDialog("tools"),
            },
          ]
        : []),
      ...(transport.conversation
        ? [
            {
              id: "chat-history",
              title: "Conversation history",
              detail: "Earlier turns, edits and forks",
              run: () => setContinuation({ type: "history" }),
            },
          ]
        : []),
      ...(desktop
        ? [
            {
              id: "chat-export",
              title: "Export chat",
              detail: "Save this chat as a file",
              run: () => setDialog("export"),
            },
            {
              id: "chat-debug",
              title: "Copy debug bundle",
              detail: "Details to attach to a bug report",
              run: () => setDialog("debug"),
            },
          ]
        : []),
      {
        id: "chat-log",
        title: "Show log",
        detail: "The session's log file",
        run: () => void store.revealLog(),
      },
      ...(live
        ? [
            {
              id: "chat-stop",
              title: "Stop session",
              detail: "End the agent's process for this chat",
              run: () => void store.stop(),
            },
          ]
        : [
            {
              id: "chat-start",
              title: resumable ? "Resume session" : "Start session",
              detail: "Start the agent for this chat",
              run: () => startSession(false),
            },
            ...(resumable
              ? [
                  {
                    id: "chat-fresh",
                    title: "Start fresh",
                    detail: "A new session with a visible handoff",
                    run: () => startSession(true),
                  },
                ]
              : []),
          ]),
    ];
    onCommands(commands);
  }, [
    onCommands,
    transport,
    changesOpen,
    live,
    resumable,
    store,
    startSession,
    terminals,
    terminalOpen,
    chatId,
  ]);
  useEffect(() => () => onCommands?.([]), [onCommands]);

  /**
   * A plan sent back with a note or with the person's edits. Where the agent reads words with a
   * refusal (`capabilities.plan_notes`), they go inside the decline itself: the agent reads both
   * together, in the same turn, and keeps planning. Before 27 November 2026 the plan was declined
   * with nothing said and the words waited in the queue, so the agent asked what was wanted while
   * the answer sat behind its turn (the owner: "it queues it? then does a tool call for what I
   * wanna change"). For any other agent the plan is declined, which ends its turn, and the words
   * go as the person's next message.
   */
  const planNotes =
    state.lists?.capabilities?.plan_notes === true && transport.declinePlan !== undefined;
  const addToPlan = useCallback(
    async (requestId: string, declineOptionId: string, text: string) => {
      if (
        store.getSnapshot().lists?.capabilities?.plan_notes === true &&
        transport.declinePlan !== undefined
      ) {
        await store.declinePlan(requestId, declineOptionId, text);
        return;
      }
      await store.respondPermission(requestId, declineOptionId);
      await store.send(text);
    },
    [store, transport.declinePlan],
  );
  /** A plan accepted as the person edited it, where this chat's agent takes an edited plan. */
  const planEdits =
    state.lists?.capabilities?.plan_edits === true && transport.acceptPlan !== undefined;
  const acceptPlanEdited = useCallback(
    (requestId: string, acceptOptionId: string, plan: string) =>
      store.acceptPlan(requestId, acceptOptionId, plan),
    [store],
  );

  /** Sets a role's model and thinking level in this chat, where its agent offers them. */
  const applyRole = useCallback(
    async (role: RoleModel) => {
      for (const [category, wanted] of [
        ["model", role.model],
        ["effort", role.effort],
      ] as const) {
        const choice = roleChoice(store.getSnapshot().lists, category, wanted);
        if (wanted && !choice) return false;
        if (
          choice &&
          !choice.current &&
          !(await store.setOption(choice.option.id, { type: "choice", value: choice.value }))
        )
          return false;
      }
      return true;
    },
    [store],
  );
  const chatAgentId = state.chat?.agent_id;
  const chatAgentName =
    agents?.find((entry) => entry.id === chatAgentId)?.name ??
    state.chat?.agent_name ??
    "The agent";
  const offer = buildOffer(roles, chatAgentId, state.lists, agents);
  const offerLabel = offer?.label ?? null;
  const conversation = transport.conversation;
  /**
   * Accept and build with: the chat's Build with takes the accepted plan. In a chat of the same
   * agent its model and thinking level are set and the plan is accepted. For another agent the
   * planner is stopped, the chat is handed over with the app's own handoff, and the builder is
   * sent the plan as written.
   */
  // A hand-over to another agent outlives the plan card, which closes when the planner stops: its
  // progress and any failure show above the composer.
  const [handover, setHandover] = useState<{ label: string; error: string | null } | null>(null);
  const buildPlan = useCallback(
    async (requestId: string, approval: PlanApproval) => {
      const now = buildOffer(roles, chatAgentId, store.getSnapshot().lists, agents);
      if (!now)
        throw new Error(
          "Your Build with model is not available now. Accept plan continues with this chat's agent.",
        );
      const selectBuilder = async () => {
        if (!(await applyRole(now.role)))
          throw new Error(
            store.getSnapshot().optionError ??
              "The chosen model or thinking level is unavailable. The build did not start.",
          );
      };
      if (now.sameAgent) {
        await selectBuilder();
        await store.respondPermission(requestId, approval.accept.option_id);
        return;
      }
      if (!conversation) throw new Error("This chat cannot be handed to another agent.");
      setHandover({ label: now.label, error: null });
      try {
        await store.stop();
        // The hand-over waits for the planner to have stopped, which closes its request.
        for (
          let waited = 0;
          hasProcess(store.getSnapshot().session?.status ?? "stopped");
          waited++
        ) {
          if (waited >= 240)
            throw new Error(
              "The planner did not stop within a minute. Stop it, then switch the agent from its pill.",
            );
          await new Promise((done) => setTimeout(done, 250));
        }
        const preview = await conversation.preview(chatId, {
          type: "switch_agent",
          agent_id: now.role.agent,
        });
        const result = await conversation.apply(chatId, preview.token);
        if (result.chat_id === chatId) {
          await store.reattach();
          setHandoffRevision((value) => value + 1);
        }
        onOpenChat?.(result.chat_id);
        const builder = store.getSnapshot();
        if (
          result.chat_id !== chatId ||
          builder.phase !== "live" ||
          builder.chat?.agent_id !== now.role.agent ||
          !builder.lists
        )
          throw new Error(
            builder.listsError ?? "The new agent is not ready. The plan was not sent.",
          );
        await selectBuilder();
        await store.send(buildPrompt(approval.plan, chatAgentName));
        setHandover(null);
      } catch (failure) {
        setHandover({ label: now.label, error: errorMessage(failure) });
        throw failure;
      }
    },
    [roles, chatAgentId, chatAgentName, agents, store, applyRole, conversation, chatId, onOpenChat],
  );
  /**
   * Changing the chat's agent from its pill. With nothing under way it happens at once:
   * the idle agent is stopped, the handoff is prepared and saved for the next message, and the
   * line above the message box says so with Undo. Otherwise the person is asked first.
   */
  const [switching, setSwitching] = useState<{
    to: string;
    text: string;
    error: string | null;
  } | null>(null);
  const [askSwitch, setAskSwitch] = useState<string | null>(null);
  // "After this turn": the agent to switch to once nothing is under way.
  const [switchLater, setSwitchLater] = useState<string | null>(null);
  // The agent the chat had before a switch made here, for Undo, until something is sent.
  const [switchedFrom, setSwitchedFrom] = useState<string | null>(null);
  const nameOf = useCallback(
    (id: string) => agents?.find((entry) => entry.id === id)?.name ?? id,
    [agents],
  );
  const runSwitch = useCallback(
    async (agentId: string, undo = false) => {
      if (!conversation) return;
      const from = store.getSnapshot().chat?.agent_id ?? null;
      const names = [from === null ? "the agent" : nameOf(from), nameOf(agentId)] as const;
      setAskSwitch(null);
      setSwitchLater(null);
      setSwitching({ to: agentId, text: stepText("saving", ...names), error: null });
      try {
        // A chat open in its agent's own interface (Terminal): that agent exits first and hands
        // the session back, as Back to Chat does, so the chat can change hands. The view shows no
        // terminal meanwhile, and opens the new agent's once the switch is saved.
        if (terminalChats.has(chatId)) {
          setSwitching({ to: agentId, text: stepText("stopping", ...names), error: null });
          await terminalChats.close(chatId);
        }
        const { result } = await switchAgent({
          api: conversation,
          chatId,
          agentId,
          status: () => store.getSnapshot().session?.status ?? "stopped",
          stop: () => store.stop(),
          onStep: (step) =>
            setSwitching({ to: agentId, text: stepText(step, ...names), error: null }),
        });
        if (result.chat_id === chatId) {
          await store.reattach();
          setHandoffRevision((value) => value + 1);
        }
        onOpenChat?.(result.chat_id);
        setSwitchedFrom(undo ? null : from);
        setSwitching(null);
      } catch (failure) {
        setSwitching({ to: agentId, text: "", error: errorMessage(failure) });
      }
    },
    [conversation, store, nameOf, chatId, onOpenChat],
  );
  const queued = state.queue.length;
  const waitingRequests = pendingRequests.length;
  const chooseAgent = useCallback(
    (agentId: string) => {
      if (switchWhen(status, queued, waitingRequests) === "now") void runSwitch(agentId);
      else setAskSwitch(agentId);
    },
    [status, queued, waitingRequests, runSwitch],
  );
  /**
   * "Continue with Codex" on the limit card: the person chose to take what waits along, so the
   * held message goes to that agent first, with the handoff. A turn or a question still under way
   * asks first, as the agent menu does.
   */
  const continueWithAgent = useCallback(
    (agentId: string) => {
      const when = switchWhen(status, queued, waitingRequests);
      if (when === "now" || when === "queued") void runSwitch(agentId);
      else setAskSwitch(agentId);
    },
    [status, queued, waitingRequests, runSwitch],
  );
  /** "Continue on Opus 5.5": the chat's model changes, then the held turn carries on. */
  const continueOnModel = useCallback(
    async (optionId: string, value: string) => {
      if (await store.setOption(optionId, { type: "choice", value })) await store.resumeQueue();
    },
    [store],
  );
  // The first other agent that is ready, offered on the limit card. Never the Demo agent.
  const otherAgent = useMemo(() => {
    const other = agents?.find(
      (entry) =>
        entry.id !== chatAgentId && entry.id !== "mock" && entry.availability.state === "ready",
    );
    return other ? { id: other.id, name: other.name } : null;
  }, [agents, chatAgentId]);
  // "After this turn" runs as soon as nothing is under way (a turn a usage limit ended counts,
  // its held message going along), and is dropped if the chat's agent became that one some
  // other way.
  const limited = state.session?.usage_limit != null;
  useEffect(() => {
    if (switchLater === null || switching !== null) return;
    if (chatAgentId === switchLater) {
      setSwitchLater(null);
      return;
    }
    if (switchLaterGoes(switchWhen(status, queued, waitingRequests), limited))
      void runSwitch(switchLater);
  }, [switchLater, switching, chatAgentId, status, queued, waitingRequests, limited, runSwitch]);
  // The question answers itself when the turn ends while it is still open.
  useEffect(() => {
    if (askSwitch !== null && switchWhen(status, queued, waitingRequests) === "now")
      void runSwitch(askSwitch);
  }, [askSwitch, status, queued, waitingRequests, runSwitch]);
  // Undo is for a switch nothing has been sent after: a turn under way ends the offer.
  useEffect(() => {
    if (status === "running") setSwitchedFrom(null);
  }, [status]);
  const askWhen = switchWhen(status, queued, waitingRequests);
  const planBuild = useMemo(
    () => (offerLabel === null ? undefined : { label: offerLabel, run: buildPlan }),
    [offerLabel, buildPlan],
  );
  /** Turning Plan on puts the chat on its Plan with, when that is for the chat's agent. */
  const plan = planRole(roles, chatAgentId);
  const setControl = useCallback(
    async (change: SessionControlChange) => {
      if (!(await store.setControl(change))) return;
      if (change.type === "workflow" && change.value === "plan" && plan) await applyRole(plan);
    },
    [store, plan, applyRole],
  );
  /** A Plan with chosen while the chat plans already applies at once. */
  const setRole = useCallback(
    async (role: ChatRole, choice: RoleModel | null) => {
      if (!onSetRole) return;
      await onSetRole(role, choice);
      const planning = store.getSnapshot().lists?.controls?.workflow?.effective === "plan";
      if (role === "plan" && choice && planning && choice.agent === chatAgentId)
        await applyRole(choice);
    },
    [onSetRole, store, chatAgentId, applyRole],
  );
  const rolePicker = useMemo(
    () =>
      onSetRole ? (
        <RolePicker
          roles={roles}
          agentId={chatAgentId ?? null}
          agentName={chatAgentName}
          agents={agents}
          catalog={roleCatalog}
          onSet={setRole}
        />
      ) : null,
    [onSetRole, roles, agents, chatAgentId, chatAgentName, roleCatalog, setRole],
  );

  const actions = useMemo<TurnActions>(
    () => ({
      blobs: state.blobs,
      onLoadBlob: (sha256) => void store.loadBlob(sha256),
      requests: state.requests,
      onRespondPermission: (requestId, optionId) =>
        void store.respondPermission(requestId, optionId),
      onAddToPlan: addToPlan,
      onAcceptPlanEdited: planEdits ? acceptPlanEdited : undefined,
      planNotes,
      planBuild,
      agentName:
        agents?.find((entry) => entry.id === state.chat?.agent_id)?.name ?? state.chat?.agent_name,
      onRespondUi: (requestId, answer) => void store.respondUi(requestId, answer),
      errorActions: (key, kind) =>
        errorActions(kind, {
          newest: key === newestError,
          live,
          resumable,
          recreatable: missingTree !== null,
        }),
      onStart: startSession,
      onShowLog: () => void store.revealLog(),
      onRecreateFolder: missingTree ? () => void reviewRecreate() : undefined,
      canResume: !live,
      onContinue: transport.conversation ? (intent) => setContinuation(intent) : undefined,
      onOpenChanges: transport.changes ? () => setChangesOpen(true) : undefined,
      onRewind: transport.changes
        ? (turnId) => {
            setRewind((current) => ({ turnId, nonce: (current?.nonce ?? 0) + 1 }));
            setChangesOpen(true);
          }
        : undefined,
    }),
    [
      transport.changes,
      store,
      state.blobs,
      state.requests,
      newestError,
      live,
      resumable,
      transport.conversation,
      startSession,
      missingTree,
      reviewRecreate,
      addToPlan,
      planEdits,
      acceptPlanEdited,
      planNotes,
      planBuild,
      agents,
      state.chat?.agent_id,
      state.chat?.agent_name,
    ],
  );

  const agent = agents?.find((entry) => entry.id === state.chat?.agent_id) ?? null;
  const autonomy = state.session?.autonomy ?? "full_auto";
  const queueHeld = state.session?.queue_held === true;
  // The chat's agent, its own pill: in the message box, in Annotate's note and in the Terminal
  // view's bar, so the agent can be changed wherever the chat is shown.
  const agentPill = useMemo(
    () =>
      state.chat ? (
        <AgentPill
          agentId={state.chat.agent_id}
          agentName={agent?.name ?? state.chat.agent_name}
          agent={agent}
          agents={agents}
          signedOut={status === "auth_required" || state.auth !== null}
          onChoose={transport.conversation ? chooseAgent : undefined}
          busy={switching !== null && switching.error === null}
          transport={transport}
          onSignedIn={() => void (queueHeld ? store.resumeQueue() : store.start(false))}
          onRefreshAgents={onRefreshAgents}
          onOpenAgents={onOpenAgents}
        />
      ) : null,
    [
      state.chat,
      agent,
      agents,
      status,
      state.auth,
      transport,
      chooseAgent,
      switching,
      queueHeld,
      store,
      onRefreshAgents,
      onOpenAgents,
    ],
  );
  // Annotate's note picks the chat's agent, model and thinking too: the same pickers, compact.
  const compactControls = useMemo(
    () => (
      <Pickers
        compact
        agentControl={agentPill}
        agent={agent}
        lists={state.lists}
        autonomy={autonomy}
        status={status}
        error={state.listsError}
        optionError={state.optionError}
        optionsSaving={state.optionsSaving}
        autonomySaving={state.autonomySaving}
        controlSaving={state.controlSaving}
        transitionBlocked={state.queue.length > 0 || pendingRequests.length > 0}
        onSetAutonomy={(autonomy) => void store.setAutonomy(autonomy)}
        onSetOption={(optionId, value) => void store.setOption(optionId, value)}
      />
    ),
    [
      agentPill,
      agent,
      state.lists,
      autonomy,
      status,
      state.listsError,
      state.optionError,
      state.optionsSaving,
      state.autonomySaving,
      state.controlSaving,
      state.queue.length,
      pendingRequests.length,
      store,
    ],
  );
  // The pickers hold every agent, model and effort choice. Streamed text changes none of them, so
  // the same element is reused until one of their inputs changes, and React skips the subtree.
  const controls = useMemo(
    () => (
      <Pickers
        agentControl={agentPill}
        agent={agent}
        lists={state.lists}
        autonomy={autonomy}
        status={status}
        error={state.listsError}
        optionError={state.optionError}
        optionsSaving={state.optionsSaving}
        autonomySaving={state.autonomySaving}
        controlSaving={state.controlSaving}
        transitionBlocked={state.queue.length > 0 || pendingRequests.length > 0}
        onSetControl={transport.setControl ? (change) => void setControl(change) : undefined}
        onSetAutonomy={(autonomy) => void store.setAutonomy(autonomy)}
        onSetOption={(optionId, value) => void store.setOption(optionId, value)}
        roles={rolePicker}
        account={
          transport.accounts && state.chat && takesAccounts(state.chat.agent_id) ? (
            <AccountPicker
              chatId={chatId}
              agentId={state.chat.agent_id}
              agentName={agent?.name ?? state.chat.agent_name}
              status={status}
              runningAccount={state.session?.account_id}
              pending={state.session?.account_switch ?? null}
              model={modelText(state.lists?.options)}
              limits={state.limits}
              held={state.session?.queue_held ?? false}
              api={transport.accounts}
              onManage={onManageAccounts}
            />
          ) : null
        }
      />
    ),
    [
      chatId,
      transport.accounts,
      state.chat,
      state.session?.account_id,
      state.session?.account_switch,
      state.limits,
      state.session?.queue_held,
      onManageAccounts,
      agentPill,
      transport.setControl,
      agent,
      state.lists,
      autonomy,
      status,
      state.listsError,
      state.optionError,
      state.optionsSaving,
      state.autonomySaving,
      state.controlSaving,
      state.queue.length,
      pendingRequests.length,
      store,
      setControl,
      rolePicker,
    ],
  );

  // A switch under way or refused, above the message box or in the Terminal view's bar.
  const switchNotice = switching ? (
    <p
      className="conversation-notice"
      role={switching.error ? "alert" : "status"}
      data-testid="switch-progress"
    >
      {switching.error
        ? `Could not switch to ${nameOf(switching.to)}: ${switching.error}`
        : switching.text}
      {switching.error ? (
        <>
          <button
            type="button"
            className="g-button g-button-ghost g-button-24"
            onClick={() => {
              const to = switching.to;
              setSwitching(null);
              void runSwitch(to);
            }}
          >
            Try again
          </button>
          <button
            type="button"
            className="g-button g-button-ghost g-button-24"
            onClick={() => setSwitching(null)}
          >
            Dismiss
          </button>
        </>
      ) : null}
    </p>
  ) : null;

  if (state.chat === null) {
    return (
      <div
        className="chat-view"
        data-testid="chat-view"
        data-test-chat-id={chatId}
        data-test-phase={state.phase}
      >
        {state.phase === "failed" ? (
          <div className="chat-centered">
            <p role="alert" className="ui-error" data-testid="chat-attach-error">
              {state.attachError}
            </p>
            <button
              type="button"
              className="g-button"
              data-testid="chat-reattach"
              onClick={() => void store.reattach()}
            >
              Retry
            </button>
          </div>
        ) : (
          <p className="chat-centered">Opening the chat…</p>
        )}
      </div>
    );
  }

  // The session's own word, not the marks: which prompts are held is exact only per snapshot.
  const held = state.session?.queue_held === true;
  const agentName = agent?.name ?? state.chat.agent_name;
  // Every real agent can interrupt a turn; until its lists arrive, assume it can.
  const canInterrupt = state.lists?.capabilities?.interrupt !== false;
  const wait = queueWaitView(state.session?.queue_wait, agentName, {
    canInterrupt,
    canRecreate: missingTree !== null,
  });
  const nextQueued = state.queue.find((row) => !row.held)?.prompt_id ?? null;
  // A quiet turn's line offers Send now itself; the queue's head then just says why it waits.
  const stallSendsNow = state.stillWorkingMinutes !== null && nextQueued !== null && canInterrupt;
  const queueWait = stallSendsNow && wait?.action === "send_now" ? { ...wait, action: null } : wait;
  const annotationTarget: AnnotationTarget | undefined = transport.composer
    ? {
        controls: compactControls,
        images: state.lists?.capabilities?.images ?? null,
        // As the composer sends: now, or queued after the running turn.
        send: async (text, image, selection) => {
          if (pendingRequests.length > 0)
            return `Answer ${agentName}'s ${pendingRequests.length === 1 ? "request" : "requests"} first.`;
          if (!handoffLoaded || canContinueHere || handoffError !== null || state.steeringPending)
            return "Sending waits until the chat can take a message.";
          let attachments: string[] = [];
          if (image && transport.composer) {
            try {
              const item = await transport.composer.paste(
                chatId,
                Array.from(image),
                "Annotation.png",
              );
              attachments = [item.id];
            } catch (error) {
              return errorMessage(error);
            }
          }
          const sent = await store.send(
            selection ? "" : text,
            selection
              ? {
                  attachments: [],
                  mentions: [],
                  annotations: [{ ...selection, note: text.trim(), image: attachments[0] ?? null }],
                }
              : attachments.length
                ? { attachments, mentions: [] }
                : undefined,
          );
          return sent ? null : (store.getSnapshot().sendError ?? "The message could not be sent.");
        },
        // Into the message box, for one message about several notes.
        add: async (text, image, selection) => {
          const composer = canvasBridge.composer;
          if (!composer) return "The message box is not ready yet. Try again in a moment.";
          if ((selection || image) && composer.full())
            return "The message already has eight attachments. Remove one, or send this note on its own.";
          if (selection && transport.composer) {
            const draft = composerDraft(chatId, transport.composer);
            const file = image
              ? await transport.composer.paste(chatId, Array.from(image), "Annotation.png")
              : null;
            draft.addAnnotation({ ...selection, note: text.trim(), image: file?.id ?? null });
            composer.announce();
            return null;
          }
          if (image) {
            const added = await composer.addImage(image, null, "Annotation.png");
            if (!added) return "The screenshot could not be attached.";
          }
          composer.putText(text, null);
          composer.announce();
          return null;
        },
      }
    : undefined;
  return (
    <ChatImagesProvider chatId={chatId} api={transport.images}>
      <FileLinkContext.Provider value={fileLinks}>
        <div
          className="chat-view"
          data-testid="chat-view"
          data-test-chat-id={chatId}
          data-test-phase={state.phase}
          style={
            browserOpen
              ? ({ "--browser-share": String(placement.share) } as CSSProperties)
              : undefined
          }
        >
          <Header
            state={state}
            listed={listed}
            project={project}
            folderLabel={folderLabel}
            onProject={onProjectPage ? () => onProjectPage("Overview") : undefined}
            onVariables={onProjectPage ? () => onProjectPage("Variables") : undefined}
            agent={agent}
            resumable={resumable}
            onStart={startSession}
            onStop={() => void store.stop()}
            onShowLog={() => void store.revealLog()}
            onHistory={
              transport.conversation ? () => setContinuation({ type: "history" }) : undefined
            }
            onCompact={
              state.lists?.commands.some((command) => command.name === "compact")
                ? () => void store.send("/compact")
                : undefined
            }
            onGit={transport.git ? () => setGitOpen(true) : undefined}
            onTools={() => setDialog("tools")}
            terminal={
              terminals
                ? {
                    open: terminalOpen,
                    agent: agentCommandRunning && !terminalOpen ? agentName : null,
                    onToggle: () => terminals.toggle(chatId),
                  }
                : undefined
            }
            onExport={() => setDialog("export")}
            onDebug={() => setDialog("debug")}
            changesOpen={changesOpen}
            onChanges={transport.changes ? () => setChangesOpen((open) => !open) : undefined}
            browser={
              browserUsable
                ? { open: browserOpen, onToggle: () => setBrowserOpen(!browserOpen) }
                : undefined
            }
            device={
              deviceUsable
                ? {
                    open: deviceOpen,
                    agent: agentOnDevice ? agentName : null,
                    onToggle: () => setDeviceOpen(!deviceOpen),
                  }
                : undefined
            }
            onGame={gameUsable && !gameOffered ? () => setGameOpen(true) : undefined}
            game={
              gameOffered
                ? {
                    open: gameOpen,
                    agent: agentOnGame ? agentName : null,
                    onToggle: () => setGameOpen(!gameOpen),
                  }
                : undefined
            }
            view={
              state.chat && terminalSupported(state.chat.agent_id, agents)
                ? {
                    current: interfaceView,
                    unavailable:
                      status === "running" || status === "cancelling"
                        ? "Wait for the turn to finish, or stop it, before opening the terminal."
                        : null,
                    onChange: (next) => {
                      chatInterfaces.set(chatId, next);
                      // Back to Chat: the agent exits by itself first, then hands the session
                      // back, so Chat continues the same session.
                      if (next === "chat") void terminalChats.close(chatId);
                    },
                  }
                : undefined
            }
            run={
              run?.command && terminals
                ? {
                    label: runLabel(run.command),
                    port: run.port,
                    running: runningTab !== null,
                    onRun: startRun,
                    onStop: () => {
                      if (runningTab) void terminals.closeTab(runningTab);
                    },
                  }
                : undefined
            }
          />
          <div className="chat-work-area">
            <div className="chat-conversation">
              {setup && setup.state !== "succeeded" ? (
                <section className="chat-banner" aria-label="Setup status">
                  <span>
                    {setup.state === "running"
                      ? "Setup is running. You can queue messages below."
                      : (setup.detail ??
                        "Setup is waiting for review. You can queue messages below.")}
                  </span>
                  {terminals ? (
                    <button
                      id={`setup-review-${chatId}`}
                      type="button"
                      className="g-button g-button-24"
                      onClick={() =>
                        setup.state === "running"
                          ? terminals.show(chatId)
                          : terminals.showReview(chatId)
                      }
                    >
                      {setup.state === "running"
                        ? "Show setup terminal"
                        : setup.state === "awaiting"
                          ? "Review setup"
                          : "Retry setup"}
                    </button>
                  ) : null}
                </section>
              ) : null}
              {state.phase === "failed" ? (
                <div className="chat-banner" data-level="error">
                  <span role="alert" data-testid="chat-attach-error">
                    {state.attachError}
                  </span>
                  <button
                    type="button"
                    className="g-button"
                    data-testid="chat-reattach"
                    onClick={() => void store.reattach()}
                  >
                    Retry
                  </button>
                </div>
              ) : null}
              {interfaceView === "terminal" && switching !== null && switching.error === null ? (
                // Switching from the Terminal view: the old agent's terminal has closed and the
                // new one opens once the switch is saved. Nothing is shown in its frame meanwhile.
                <section
                  className="terminal-chat"
                  aria-label={`${agent?.name ?? state.chat.agent_name} in the terminal`}
                  data-testid="terminal-chat-switching"
                >
                  <div className="terminal-chat-frame">
                    <p className="terminal-chat-starting">
                      <span className="ui-pulse" aria-hidden="true" />
                      {switching.text}
                    </p>
                  </div>
                  <div className="terminal-chat-bar">
                    {agentPill}
                    {switchNotice}
                  </div>
                </section>
              ) : interfaceView === "terminal" ? (
                <TerminalChat
                  chatId={chatId}
                  agentName={agent?.name ?? state.chat.agent_name}
                  setupPending={setup?.state === "awaiting" || setup?.state === "running"}
                  onChat={() => {
                    chatInterfaces.set(chatId, "chat");
                    void terminalChats.close(chatId);
                  }}
                  bar={
                    <>
                      {agentPill}
                      {switchNotice}
                    </>
                  }
                />
              ) : (
                <>
                  {canvasOpen && transport.composer ? (
                    <CanvasPane
                      key={chatId}
                      chatId={chatId}
                      bridge={canvasBridge}
                      images={state.lists?.capabilities?.images ?? null}
                      dictation={transport.composer.dictation}
                      onClose={() => setCanvasOpen(false)}
                    />
                  ) : (
                    <TaskLinkContext.Provider value={taskLinks}>
                      {team}
                      <Transcript
                        dockedRequests={dockedRequests}
                        state={state}
                        live={live}
                        actions={actions}
                        onLoadEarlier={() => void store.loadEarlier()}
                        findRequest={findRequest}
                      />
                    </TaskLinkContext.Provider>
                  )}
                  <div className="chat-dock">
                    {gameUsable && gameStore && gameStore.freshAssets(chatId).length > 0 ? (
                      <NewAssets
                        assets={gameStore.freshAssets(chatId)}
                        onOpen={(path) => {
                          gameStore.wantAsset(chatId, path);
                          setGameOpen(true);
                        }}
                        onDismiss={() => gameStore.seenAssets(chatId)}
                      />
                    ) : null}
                    {handover ? (
                      <p
                        className="conversation-notice"
                        role={handover.error ? "alert" : "status"}
                        data-testid="plan-handover"
                      >
                        {handover.error
                          ? `The plan was not handed to ${handover.label}: ${handover.error}`
                          : `Handing the plan to ${handover.label}…`}
                        {handover.error ? (
                          <button
                            type="button"
                            className="g-button g-button-ghost g-button-24"
                            onClick={() => setHandover(null)}
                          >
                            Dismiss
                          </button>
                        ) : null}
                      </p>
                    ) : null}
                    {fileNote ? (
                      <p
                        className="conversation-notice"
                        role={fileNote.failed ? "alert" : "status"}
                        data-testid="file-note"
                      >
                        {fileNote.text}
                      </p>
                    ) : null}
                    {recreateNote ? (
                      <p
                        className="conversation-notice"
                        role={recreateNote.failed ? "alert" : "status"}
                        data-testid="recreate-note"
                      >
                        {recreateNote.text}
                      </p>
                    ) : null}
                    {canContinueHere ? (
                      <div className="conversation-notice" role="status">
                        <p>
                          New history arrived from another device. Review the context before
                          continuing.
                        </p>
                        <button
                          type="button"
                          className="g-button"
                          onClick={() => setContinuation({ type: "continue_here" })}
                        >
                          Continue here
                        </button>
                      </div>
                    ) : null}
                    {switchLater !== null && switching === null ? (
                      <p className="conversation-notice" role="status" data-testid="switch-later">
                        {nameOf(switchLater)} takes over when this turn ends.
                        <button
                          type="button"
                          className="g-button g-button-ghost g-button-24"
                          onClick={() => setSwitchLater(null)}
                        >
                          Cancel
                        </button>
                      </p>
                    ) : null}
                    {switchNotice}
                    {handoff && switching === null ? (
                      <PendingHandoffBanner
                        handoff={handoff}
                        name={nameOf(handoff.agent_id)}
                        switched={switchedFrom !== null && switchedFrom !== handoff.agent_id}
                        onUndo={
                          switchedFrom !== null &&
                          switchedFrom !== handoff.agent_id &&
                          switchWhen(status, queued, waitingRequests) === "now"
                            ? () => void runSwitch(switchedFrom, true)
                            : undefined
                        }
                      />
                    ) : null}
                    {handoffError ? (
                      <p className="conversation-notice" role="alert">
                        Could not verify the saved handoff. {handoffError}{" "}
                        <button
                          type="button"
                          className="g-button"
                          onClick={() => setHandoffRevision((value) => value + 1)}
                        >
                          Retry
                        </button>
                      </p>
                    ) : null}
                    {state.auth !== null &&
                    state.session?.account_id &&
                    takesAccounts(state.chat.agent_id) &&
                    transport.accounts ? (
                      // An added account's token was refused: the vendor sign-in would sign in the
                      // agent's own account, so the way on is another account.
                      <UsageLimitCard
                        key={`refused:${state.session.account_id}`}
                        refused
                        limit={{ message: state.auth.message, resets_at: null }}
                        chatId={chatId}
                        agentId={state.chat.agent_id}
                        agentName={agent?.name ?? state.chat.agent_name}
                        accountId={state.session.account_id}
                        api={transport.accounts}
                        status={status}
                        pending={state.session.account_switch ?? null}
                        model={modelText(state.lists?.options)}
                      />
                    ) : state.auth !== null ? (
                      <ChatAuthCard
                        key={state.chat.agent_id}
                        auth={state.auth}
                        agentId={state.chat.agent_id}
                        agentName={agent?.name ?? state.chat.agent_name}
                        transport={transport}
                        onRetry={() => void (held ? store.resumeQueue() : store.start(false))}
                      />
                    ) : null}
                    {state.session?.usage_limit ? (
                      <UsageLimitCard
                        key={`${state.chat.agent_id}:${state.session.account_id ?? ""}`}
                        limit={state.session.usage_limit}
                        chatId={chatId}
                        agentId={state.chat.agent_id}
                        agentName={agent?.name ?? state.chat.agent_name}
                        accountId={state.session.account_id ?? null}
                        api={takesAccounts(state.chat.agent_id) ? transport.accounts : undefined}
                        status={status}
                        pending={state.session.account_switch ?? null}
                        model={modelText(state.lists?.options)}
                        modelOption={
                          state.lists?.options?.find((option) => option.category === "model") ??
                          null
                        }
                        onModel={continueOnModel}
                        otherAgent={conversation ? otherAgent : null}
                        onOtherAgent={continueWithAgent}
                        startError={status === "failed" ? (state.lastError?.message ?? null) : null}
                      />
                    ) : null}
                    {state.stillWorkingMinutes !== null ? (
                      <StillWorking
                        minutes={state.stillWorkingMinutes}
                        onStop={() => void store.interrupt()}
                        onSendNow={
                          stallSendsNow && nextQueued !== null
                            ? () => void store.sendNow(nextQueued)
                            : undefined
                        }
                      />
                    ) : null}
                    <BackgroundTasks
                      tasks={tasks}
                      turnKey={newestTurnKey(state.transcript.segments)}
                      live={live}
                      liveTasks={state.liveTasks}
                      openTaskId={openTaskItem ? openTaskId : null}
                      onOpen={(taskId) =>
                        openTaskId === taskId ? setOpenTaskId(null) : openTask(taskId)
                      }
                    />
                    <QueueList
                      queue={state.queue}
                      held={held}
                      wait={queueWait}
                      onRemove={(promptId) => void store.cancelQueued(promptId)}
                      onSendQueued={() => void store.resumeQueue()}
                      onSendNow={(promptId) => void store.sendNow(promptId)}
                      onStart={() => startSession(false)}
                      onRecreate={missingTree ? () => void reviewRecreate() : undefined}
                      onSetup={() => document.getElementById(`setup-review-${chatId}`)?.click()}
                      onLoadText={(promptId) => store.queuedText(promptId)}
                      onEdit={(promptId, text) => store.editQueued(promptId, text)}
                      onMove={(promptId, index) => store.moveQueued(promptId, index)}
                    />
                    {pendingRequests.length > 0 ? (
                      <section
                        ref={requestDock}
                        tabIndex={-1}
                        className="chat-permission-dock"
                        aria-label="Waiting for your response"
                      >
                        {pendingRequests.slice(0, 1).map((item) => {
                          if (item.kind !== "permission" && item.kind !== "question") return null;
                          const segment = state.transcript.segments.find((entry) =>
                            entry.itemKeys.includes(item.key),
                          );
                          const user = segment?.itemKeys
                            .map((key) => state.transcript.items.get(key))
                            .find((entry) => entry?.kind === "user");
                          return (
                            <div
                              key={item.key}
                              data-test-segment-key={segment?.key}
                              data-test-kind={segment?.turnId ? "turn" : "outside"}
                              data-test-turn-id={segment?.turnId ?? ""}
                              data-test-prompt={user?.kind === "user" ? user.text : ""}
                              data-test-stop-reason={segment?.end?.stopReason ?? ""}
                              data-test-recovered={String(segment?.end?.recovered ?? false)}
                            >
                              {item.kind === "question" ? (
                                <QuestionCard
                                  item={item}
                                  request={state.requests.get(item.request.request_id)}
                                  onRespond={(answer) =>
                                    void store.respondUi(item.request.request_id, answer)
                                  }
                                />
                              ) : (
                                <PermissionCard
                                  item={item}
                                  request={state.requests.get(item.request.request_id)}
                                  onRespond={(optionId) =>
                                    void store.respondPermission(item.request.request_id, optionId)
                                  }
                                  agentId={state.chat?.agent_id}
                                  agentName={agent?.name ?? state.chat?.agent_name}
                                  onAddToPlan={addToPlan}
                                  onAcceptPlanEdited={planEdits ? acceptPlanEdited : undefined}
                                  planNotes={planNotes}
                                  planBuild={planBuild}
                                  blobs={state.blobs}
                                  onLoadBlob={(sha256) => void store.loadBlob(sha256)}
                                />
                              )}
                              <p className="chat-request-scope">
                                {segment?.turnId ? "Turn request" : "Session request"}
                                {user?.kind === "user" ? (
                                  <span className="chat-request-prompt" title={user.text}>
                                    {user.text.slice(0, 160)}
                                  </span>
                                ) : null}
                              </p>
                            </div>
                          );
                        })}
                        {pendingRequests.length > 1 ? (
                          <p className="chat-request-remaining" role="status">
                            {pendingRequests.length - 1} more{" "}
                            {pendingRequests.length === 2 ? "request" : "requests"} waiting
                          </p>
                        ) : null}
                      </section>
                    ) : null}
                    <div className="chat-compose-slot" hidden={pendingRequests.length > 0}>
                      <Composer
                        preferSteer={coordinator}
                        blocked={
                          pendingRequests.length > 0 ||
                          !handoffLoaded ||
                          canContinueHere ||
                          handoffError !== null ||
                          state.steeringPending ||
                          state.controlSaving !== null
                        }
                        chatId={chatId}
                        runningTasks={runningTasks}
                        contextApi={transport.composer}
                        variables={
                          projectId && project ? { projectId, projectName: project } : undefined
                        }
                        agentName={agent?.name ?? state.chat.agent_name}
                        controls={controls}
                        status={status}
                        commands={state.lists?.commands ?? []}
                        error={state.sendError}
                        onSend={(text, context) => store.send(text, context)}
                        onRedirect={
                          coordinator &&
                          state.phase === "live" &&
                          status === "running" &&
                          state.openTurnId &&
                          !state.queue.length &&
                          state.lists?.capabilities?.interrupt &&
                          !state.lists.capabilities.steer
                            ? (text, context) =>
                                store.send(text, context, state.openTurnId ?? undefined)
                            : undefined
                        }
                        onSteer={
                          state.phase === "live" &&
                          status === "running" &&
                          state.lists?.capabilities?.steer &&
                          transport.composer?.steer &&
                          state.openTurnId
                            ? (text, context) =>
                                store.steer(state.openTurnId as string, text, context)
                            : undefined
                        }
                        onStop={() => void store.interrupt()}
                        onForceStop={() => void store.forceStop()}
                        canvas={
                          transport.composer
                            ? {
                                open: canvasOpen,
                                onToggle: () => setCanvasOpen((open) => !open),
                                bridge: canvasBridge,
                              }
                            : undefined
                        }
                      />
                    </div>
                  </div>
                </>
              )}
              {terminals ? (
                <TerminalPanel
                  chatId={chatId}
                  panels={terminals}
                  agent={{ id: state.chat.agent_id, name: agentName }}
                  onHidden={focusComposer}
                  onRun={run?.command ? startRun : undefined}
                  review={
                    setup &&
                    setup.state !== "running" &&
                    setup.state !== "succeeded" &&
                    transport.setup ? (
                      <ChatSetup
                        key={`${chatId}:${setup.generation}`}
                        chatId={chatId}
                        attempt={setup}
                        api={transport.setup}
                        terminals={terminals}
                      />
                    ) : null
                  }
                />
              ) : null}
            </div>
            {gameOpen && gameStore ? (
              <GamePanel
                key={chatId}
                chatId={chatId}
                store={gameStore}
                narrow={!wide}
                onClose={() => setGameOpen(false)}
                agentId={state.chat.agent_id}
                agentName={agentName}
                toolsPossible={(state.chat.agent_host ?? { type: "native" }).type === "native"}
                onOpenBrowser={browserUsable ? () => setBrowserOpen(true) : undefined}
                annotation={annotationTarget}
              />
            ) : deviceOpen && mobileStore ? (
              <DevicePanel
                key={chatId}
                chatId={chatId}
                store={mobileStore}
                narrow={!wide}
                onClose={() => setDeviceOpen(false)}
                agentId={state.chat.agent_id}
                agentName={agentName}
                summoned={deviceSummoned}
              />
            ) : browserOpen && browserStore ? (
              <BrowserPanel
                key={chatId}
                chatId={chatId}
                store={browserStore}
                placement={placement}
                narrow={!wide}
                onPlacement={(change) => browserPanels.set(chatId, change)}
                onClose={() => setBrowserOpen(false)}
                runUrl={run?.command ? `http://localhost:${run.port}` : null}
                agentId={state.chat.agent_id}
                agentName={agentName}
                annotation={annotationTarget}
              />
            ) : changesOpen && transport.changes ? (
              <ChangesPanel
                state={state}
                composer={transport.composer}
                accounts={transport.accounts}
                agent={agent}
                chatId={chatId}
                api={transport.changes}
                status={status}
                transcript={state.transcript}
                onClose={() => {
                  setChangesOpen(false);
                  setRewind(null);
                }}
                onStop={() => void store.stop()}
                rewind={rewind}
                comments={reviewComments}
                onCommentsChange={changeReviewComments}
                // The comments go out as the person's own message, as the composer would send it.
                onSendReview={async (text) =>
                  (await store.send(text))
                    ? null
                    : (store.getSnapshot().sendError ?? "The message could not be sent.")
                }
                reviewBlocked={
                  pendingRequests.length > 0
                    ? `Answer ${agent?.name ?? state.chat?.agent_name ?? "the agent"}'s ${pendingRequests.length === 1 ? "request" : "requests"} first`
                    : !handoffLoaded ||
                        canContinueHere ||
                        handoffError !== null ||
                        state.steeringPending ||
                        state.controlSaving !== null
                      ? "Sending waits until the chat can take a message"
                      : null
                }
                onEditFrom={
                  transport.conversation
                    ? (turnId) => setContinuation({ type: "edit", turn_id: turnId })
                    : undefined
                }
              />
            ) : openTaskItem && !openTaskItem.placeholder ? (
              <TaskPanel
                item={openTaskItem}
                tasks={tasks}
                command={openTaskCommand}
                live={live}
                liveTasks={state.liveTasks}
                blobs={state.blobs}
                onLoadBlob={loadBlob}
                onOpen={openTask}
                onClose={() => setOpenTaskId(null)}
              />
            ) : null}
          </div>
          {askSwitch !== null && chatAgentId && askWhen !== "now" ? (
            <SwitchAgentDialog
              from={nameOf(chatAgentId)}
              to={nameOf(askSwitch)}
              when={askWhen}
              queued={queued}
              onLater={() => {
                setSwitchLater(askSwitch);
                setAskSwitch(null);
              }}
              onStopAndSwitch={() => void runSwitch(askSwitch)}
              onRemoveAndSwitch={() =>
                void (async () => {
                  for (const row of store.getSnapshot().queue)
                    await store.cancelQueued(row.prompt_id);
                  await runSwitch(askSwitch);
                })()
              }
              onClose={() => setAskSwitch(null)}
            />
          ) : null}
          {continuation && transport.conversation ? (
            <ConversationDialog
              chatId={chatId}
              api={transport.conversation}
              initial={continuation}
              agents={agents}
              status={status}
              queued={state.queue.length}
              onStop={() => void store.stop()}
              onClose={() => setContinuation(null)}
              onApplied={async (id) => {
                if (id === chatId) {
                  await store.reattach();
                  setHandoffRevision((value) => value + 1);
                }
                onOpenChat?.(id);
              }}
            />
          ) : null}
          {dialog === "tools" ? (
            <ProjectToolsDialog key={chatId} chatId={chatId} onClose={() => setDialog(null)} />
          ) : null}
          {dialog === "export" ? (
            <ChatExportDialog key={chatId} chatId={chatId} onClose={() => setDialog(null)} />
          ) : null}
          {dialog === "debug" ? (
            <DebugBundleDialog key={chatId} chatId={chatId} onClose={() => setDialog(null)} />
          ) : null}
          {recreate && transport.git ? (
            <RecreateWorktreeDialog
              chatId={chatId}
              review={recreate}
              api={transport.git}
              onClose={() => setRecreate(null)}
              onDone={(value) => {
                setRecreate(null);
                setMissingTree(null);
                setRecreateNote(
                  value.error
                    ? { text: value.error, failed: true }
                    : {
                        text: `The folder is back on ${value.worktree.branch} at its last commit. Uncommitted files from the deleted folder could not be restored. Retry to start ${agent?.name ?? state.chat?.agent_name ?? "the agent"}.`,
                        failed: false,
                      },
                );
                // The chat list reads the folder again, so the header stops calling it missing.
                onOpenChat?.(chatId);
              }}
            />
          ) : null}
          {gitOpen && transport.git ? (
            <GitDialog
              chatId={chatId}
              title={state.chat?.title ?? "work"}
              api={transport.git}
              live={working}
              agentName={agent?.name ?? state.chat?.agent_name}
              // The conflict message goes out as the person's own visible message, exactly as the
              // composer would send it, and only when the composer could send.
              onAskAgent={
                !handoffLoaded || canContinueHere || handoffError !== null || state.steeringPending
                  ? undefined
                  : async (text) => {
                      if (await store.send(text)) {
                        setGitOpen(false);
                        return null;
                      }
                      return store.getSnapshot().sendError ?? "The message could not be sent.";
                    }
              }
              projectTools={transport.projectTools}
              onStop={() => store.stop()}
              onClose={() => setGitOpen(false)}
              onChanged={() => {
                void store.reattach();
                setHandoffRevision((value) => value + 1);
                onOpenChat?.(chatId);
              }}
            />
          ) : null}
        </div>
      </FileLinkContext.Provider>
    </ChatImagesProvider>
  );
}

/**
 * A turn quiet for a minute or more: says so and offers Stop, and Send now when a message waits
 * behind it. Nothing is ever stopped by itself.
 */
export function StillWorking({
  minutes,
  onStop,
  onSendNow,
}: {
  readonly minutes: number;
  readonly onStop: () => void;
  /** Stops the turn and sends the next queued message. */
  readonly onSendNow?: () => void;
}) {
  return (
    <div className="chat-still" role="status" data-testid="still-working">
      <span>Still working (no output for {minutesLabel(minutes)})</span>
      {onSendNow ? (
        <button
          type="button"
          className="g-button g-button-28"
          data-testid="still-working-send-now"
          title="Stop this turn and send the next message"
          onClick={onSendNow}
        >
          Send now
        </button>
      ) : null}
      <button type="button" className="g-button g-button-28" onClick={onStop}>
        Stop
      </button>
    </div>
  );
}
