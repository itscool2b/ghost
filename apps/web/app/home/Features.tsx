import { type PictureName, Shot } from "./Shot";

const views = [
  {
    name: "browser",
    label: "Browser annotations",
    title: "Point to a change.",
    copy: "Click Annotate to send a note with a screenshot and HTML.",
    alt: "Ghost’s Annotate tool on Cadence, an audio editor. The note asks to show the file size when you hover over Download.",
  },
  {
    name: "terminal",
    label: "Terminal",
    title: "Run the fix.",
    copy: "Start a server or run tests in the terminal below your chat.",
    alt: "The agent terminal docked under a chat with separate tabs for a test run and a development server.",
  },
  {
    name: "changes",
    label: "Diff review",
    title: "Check the diff.",
    copy: "Comment on any line. Undo the changes you don’t want.",
    alt: "A reviewer comments on a changed line of Sidebar.tsx and asks to keep the active chat in view.",
  },
  {
    name: "project",
    label: "Project activity",
    title: "Compare chats.",
    copy: "Track time, tokens and lines changed in each chat.",
    alt: "Project activity shows chats, turns, time worked, lines changed, tokens and activity over the last 30 days.",
  },
  {
    name: "environment",
    label: "Variables and secrets",
    title: "Set a variable once.",
    copy: "Every chat in the project gets it, with no restart.",
    alt: "The project’s Variables tab shows three variables, including one masked secret.",
  },
  {
    name: "dashboard",
    label: "Dashboard",
    title: "See all your chats.",
    copy: "See who’s working and who needs your input.",
    alt: "The dashboard shows chats by status and a year of changes made by agents.",
  },
  {
    name: "appearance",
    label: "Themes",
    title: "Choose your theme.",
    copy: "Try Void in dark mode or match your agent’s colors.",
    alt: "Settings previews Void in dark mode and the six available colorways.",
  },
] as const satisfies readonly {
  name: PictureName;
  label: string;
  title: string;
  copy: string;
  alt: string;
}[];

const groups = [
  {
    name: "Project settings",
    items: [
      [
        "worktrees",
        "Git worktrees",
        "Keep each chat’s edits on its own branch in a separate worktree.",
      ],
      ["memory", "Shared memory", "Review or undo changes to the project notes your agents share."],
      [
        "secrets",
        "Secrets",
        "Secrets stay sealed on your computer. Chats receive the secrets you add. Only share what the project needs.",
      ],
    ],
  },
  {
    name: "Working with agents",
    items: [
      ["queue", "Queue and steer", "Send a follow-up now or queue it for the next turn."],
      ["tasks", "Background tasks", "Check running commands and subagents above the message box."],
      [
        "phone",
        "Mobile testing",
        "Share an Android emulator or, on a Mac, an iPhone simulator with your agent.",
      ],
      [
        "tui",
        "Chat or terminal",
        "Use your agent’s terminal and return to Chat with the same history.",
      ],
    ],
  },
  {
    name: "Voice and appearance",
    items: [
      ["dictation", "Dictation", "Turn speech into text on your computer."],
      ["aloud", "Read aloud", "Listen to a reply with a voice that runs locally."],
      ["canvas", "Drawing", "Sketch while you talk and send the drawing with your message."],
      [
        "colorways",
        "Ghost colorways",
        "Ghost, Void, Bone, Obsidian, Moss and Orchid each come in light and dark.",
      ],
    ],
  },
] as const;

export function Features() {
  return (
    <section className="section features" id="features" aria-labelledby="features-title">
      <h2 className="title" id="features-title">
        From the first edit to the final review
      </h2>
      <div className="feature-grid" role="radiogroup" aria-label="Explore the workspace">
        {views.map(({ name, label, title, copy, alt }, i) => (
          <div className="feature-option" key={name} data-id={name}>
            <label className="feature-label">
              <input
                type="radio"
                name="workspace"
                value={name}
                defaultChecked={i === 0}
                aria-describedby={`about-${name}`}
              />
              {label}
            </label>
            <div className="feature-screen">
              <Shot name={name} alt={alt} />
            </div>
            <p id={`about-${name}`} className="feature-caption">
              <strong>{title}</strong> {copy}
            </p>
          </div>
        ))}
      </div>
      <div className="feature-library">
        {groups.map(({ name, items }) => (
          <div key={name}>
            <h3>{name}</h3>
            <ul>
              {items.map(([id, title, copy]) => (
                <li key={id} id={id}>
                  <strong>{title}.</strong> {copy}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
