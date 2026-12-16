/**
 * The tour's stops, as data. The wing flies to each in turn and a card says what it is.
 *
 * The rule (owner, 22 November 2026): every feature with a UI joins the tour in the same pull
 * request. To add a stop, put `data-tour="<id>"` on the real control and add its entry here, in
 * the order the tour should visit it. A profile records the stops it has seen by id, so an update
 * that adds a stop offers a short flight of only the new ones. Never rename an id: a renamed
 * stop is a new one to everybody.
 *
 * `scripts/check-tour.mjs` flies every stop and fails when a target is missing; it also fails
 * when a control of the sidebar or of the chat's header has neither a stop nor a line in
 * `NOT_TOURED`, so a new button cannot ship unnoticed.
 */

/** Where a stop's control lives: always in the window, on the New chat page, or in an open chat. */
export type TourPlace = "window" | "new-chat" | "chat";

/** Which side of its control the wing settles on; the card sits beyond the wing. */
export type TourSide = "right" | "left" | "above" | "below";

export interface TourStop {
  /** The control's `data-tour` value and the name saved once seen: lowercase, digits, dashes. */
  readonly id: string;
  readonly place: TourPlace;
  readonly side: TourSide;
  readonly title: string;
  readonly body: string;
  /**
   * Shown only while this experiment is on (Settings > Experiments): a profile without it is
   * neither offered the stop nor flown to it, and is offered it once it turns the experiment on.
   */
  readonly experiment?: "software-factory";
}

export const TOUR_STOPS: readonly TourStop[] = [
  {
    id: "projects",
    place: "window",
    side: "right",
    title: "Projects and chats",
    body: "A project is a folder on this computer; its chats sit under it. The square folds it, the plus starts a chat in it. Folded to a rail, the sidebar keeps the chats that need you or are working.",
  },
  {
    id: "project-page",
    place: "window",
    side: "right",
    title: "A project's page",
    body: "Press a project's name for its page: its chats, the agents it uses, its settings, and the variables and secrets its agents get in their shells. The dots beside the name reach each directly.",
  },
  {
    id: "search",
    place: "window",
    side: "right",
    title: "Find anything",
    body: "Search every chat, or run a command by name. The shortcut on the button opens it from anywhere.",
  },
  {
    id: "customize",
    place: "window",
    side: "right",
    title: "Customize",
    body: "One press opens an agent to manage its plugins and MCP servers, beside the instructions and memory your agents read.",
  },
  {
    id: "dashboard",
    place: "window",
    side: "right",
    title: "Dashboard",
    body: "Every chat by what it needs from you, waiting on you, working or finished, over the window you are in. The number here counts the agents at work.",
  },
  {
    id: "software-factory",
    place: "window",
    side: "right",
    title: "Software Factory",
    body: "Start with a task. Each project keeps one coordinator chat. Follow the workers, their models and their reports there. Send changes in that chat to steer the team.",
    experiment: "software-factory",
  },
  {
    id: "automations",
    place: "window",
    side: "right",
    title: "Automations",
    body: "Start a task from outside Ghost: a failed build, a new issue, an alert. A webhook from GitHub, your CI or a monitor hands an agent your instruction.",
  },
  {
    id: "new-chat",
    place: "window",
    side: "right",
    title: "Start a chat",
    body: "Each chat runs one agent in one folder. You can hand a chat over to another agent later.",
  },
  {
    id: "agents",
    place: "new-chat",
    side: "below",
    title: "Pick the agent",
    body: "Every coding agent installed on this computer is in this list. The folder it works in is chosen beside it.",
  },
  {
    id: "first-message",
    place: "new-chat",
    side: "above",
    title: "Say what you want",
    body: "Write the task and send it. That creates the chat and starts the agent on it.",
  },
  {
    id: "chat-view",
    place: "chat",
    side: "below",
    title: "Chat or Terminal",
    body: "Read the agent through Ghost's chat, or switch to the agent's own interface in a terminal. You can switch back.",
  },
  {
    id: "browser",
    place: "chat",
    side: "below",
    title: "A browser beside the chat",
    body: "Open a page, choose Annotate and pick an element. Add to chat keeps your note, screenshot and element details together. Use the pencil to edit the note.",
  },
  {
    id: "device",
    place: "chat",
    side: "below",
    title: "A phone beside the chat",
    body: "An Android emulator, an iPhone simulator on a Mac, or your own phone on a cable, for building apps. Agents open it themselves when they work on an app; you both see it and use it.",
  },
  {
    id: "game",
    place: "chat",
    side: "below",
    title: "Your game beside the chat",
    body: "In a game's chat, the game runs here. You play it, and so does the agent, with time frozen while it thinks. Point at what is wrong, or send it the last 15 seconds you played.",
  },
  {
    id: "terminal",
    place: "chat",
    side: "below",
    title: "Terminals",
    body: "Your own shells in this chat's folder, docked under the conversation. When the agent runs a command here, it opens beside you: watch it, type into it or stop it.",
  },
  {
    id: "run",
    place: "chat",
    side: "below",
    title: "Run",
    body: "Starts the command this worktree saved, such as its dev server, on a port of its own.",
  },
  {
    id: "changes",
    place: "chat",
    side: "below",
    title: "Changes",
    body: "Every file the agent changed, as a diff. Comment on a line, send a review, or revert one change.",
  },
  {
    id: "chat-more",
    place: "chat",
    side: "below",
    title: "More",
    body: "How much of the context is used, the version that runs, and the session's own controls.",
  },
  {
    id: "composer",
    place: "chat",
    side: "above",
    title: "The message box",
    body: "+ adds files, images or a drawing. Dictate, and choose the model and how hard it thinks. A message sent while the agent works can wait its turn or steer it.",
  },
  {
    id: "review-plans",
    place: "chat",
    side: "above",
    title: "Review a plan",
    body: "Choose Plan when your agent supports it. Expand the plan to read it, jump to a section, then accept it or ask for changes.",
  },
  {
    id: "chat-agent",
    place: "chat",
    side: "above",
    title: "The chat's agent",
    body: "Which agent answers here, and a dot when it is signed out or missing, with the way to fix it. Switch to another and it gets a summary of the chat, in Chat or Terminal.",
  },
  {
    id: "read-aloud",
    place: "chat",
    side: "above",
    title: "Read aloud",
    body: "The speaker under an answer reads it to you, in a voice that runs on this computer. Settings has the voices to choose from.",
  },
  {
    id: "notifications",
    place: "window",
    side: "right",
    title: "Notifications",
    body: "Agent updates, edits to project memory and anything else that wants a look wait behind the bell.",
  },
  {
    id: "settings",
    place: "window",
    side: "right",
    title: "Settings",
    body: "Themes, agents, voices, a more accurate dictation model, phone access and updates. While phone access is on, a light beside the bell says who is connected. General has this tour again.",
  },
  {
    // Was "colorways" until Gruvbox (14 December 2026): a new name, so everyone sees it once more.
    id: "themes",
    place: "window",
    side: "right",
    title: "Themes",
    body: "New installs start in Gruvbox Dark. In Settings, Appearance, choose a Ghost colorway or an agent theme and set Light, Dark or System.",
  },
  {
    id: "assistants",
    place: "window",
    side: "right",
    title: "Your assistant",
    body: "Link Grok Bot, Hermes, OpenClaw or Muse in Settings, Remote access. Hand it whole tasks from anywhere: Ghost runs each on its own branch, has it reviewed and reports back.",
  },
];

/**
 * Controls of the sidebar and the chat's header that the tour leaves out on purpose, each with
 * why. Keyed by the control's `data-testid`, else its accessible name.
 */
export const NOT_TOURED: Readonly<Record<string, string>> = {
  "project-fold": "The Projects stop names the square that folds a project.",
  "project-new-chat": "The Projects stop names the plus that starts a chat in a project.",
  "project-menu": "The project's page stop names the dots beside a project's name.",
  "Collapse sidebar": "Its name and shortcut say all there is to it.",
  "Expand sidebar": "Its name and shortcut say all there is to it.",
  "app-update-start": "Shown only while a newer Ghost is on offer, and it says what it does.",
  "remote-light":
    "Shown only while remote access is on; its words say who is connected, and the Settings stop names it.",
};

/** What the tour's card offers before a flight. */
export interface TourOffer {
  /** `full`: this profile never met the tour. `more`: stops added, or reachable, since. */
  readonly kind: "full" | "more";
  readonly stops: readonly TourStop[];
}

/**
 * The stops a flight can visit: those in an open chat only when there is a chat, and an
 * experiment's only while it is on.
 */
export function reachable(
  stops: readonly TourStop[],
  hasChat: boolean,
  factory = false,
): readonly TourStop[] {
  return stops.filter(
    (stop) =>
      (stop.place !== "chat" || hasChat) && (stop.experiment !== "software-factory" || factory),
  );
}

/**
 * What to offer a profile that has seen `seen`: nothing once it has seen every stop it can be
 * shown, the whole tour when it has seen none, and otherwise the stops it has not met. A stop
 * inside a chat waits until there is a chat to show it in, and an experiment's until it is on.
 */
export function tourOffer(
  seen: readonly string[],
  hasChat: boolean,
  factory = false,
): TourOffer | null {
  const met = new Set(seen);
  const stops = reachable(TOUR_STOPS, hasChat, factory).filter((stop) => !met.has(stop.id));
  if (stops.length === 0) return null;
  const known = TOUR_STOPS.some((stop) => met.has(stop.id));
  return { kind: known ? "more" : "full", stops };
}

/** The offer's words. */
export function offerWords(offer: TourOffer): {
  readonly title: string;
  readonly body: string;
  readonly take: string;
} {
  if (offer.kind === "full")
    return {
      title: "Want the tour?",
      body: "About a minute. The wing shows you around, and you can stop it at any stop.",
      take: "Take the tour",
    };
  const count = offer.stops.length;
  return {
    // Several stops are not counted out: a chat may lack some of them (a browser, Run), and
    // those are passed.
    title: count === 1 ? "One more thing to see" : "More to see",
    body:
      count === 1
        ? `${offer.stops[0]?.title ?? "A new stop"} joined the tour since you last took it.`
        : "A few stops joined the tour, or came within reach, since you last took it.",
    take: "Show me",
  };
}

/**
 * What a flight records once it is over. Finished to its end, the stops it reached and the ones
 * it had to pass (a control this chat does not have); a stop it never got to stays new. Stopped
 * early or declined, everything: the person said no, so nothing is offered again.
 */
export function seenAfter(
  outcome: "finished" | "stopped" | "declined",
  visited: readonly string[],
): readonly string[] {
  return outcome === "finished" ? visited : TOUR_STOPS.map((stop) => stop.id);
}
