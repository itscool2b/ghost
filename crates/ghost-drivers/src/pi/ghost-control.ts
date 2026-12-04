// Ghost's control extension for Pi. Ghost passes it to every Pi session it starts. It:
//
// - asks Ghost before a tool call that can change something, unless the chat is on Full access:
//   the question is a confirm dialog that Ghost shows as its own approval card;
// - keeps Plan mode: the edit and write tools are off, anything else that can change something
//   is asked about, and the finished plan goes to the person through `ghost_submit_plan`;
// - takes Ghost's changes to both through the `ghost-control` command, which only works with
//   the token Ghost gave this process, and reports its state back as a status entry.
//
// It fails closed. A call it cannot ask about is blocked, a question nobody answers is a no, and
// when this extension throws, Pi blocks the call itself. Settings come from GHOST_PI_CONTROL,
// which is removed from the environment as soon as it is read.

interface ToolCallEvent {
  toolName: string;
  toolCallId: string;
  parentToolCallId?: string;
  input: Record<string, unknown>;
}

interface ToolCallResult {
  block?: boolean;
  reason?: string;
  terminate?: boolean;
}

interface GhostUi {
  confirm(title: string, message: string, options?: { signal?: AbortSignal }): Promise<boolean>;
  editor(title: string, prefill?: string): Promise<string | undefined>;
  setStatus(key: string, text: string | undefined): void;
}

interface GhostContext {
  hasUI: boolean;
  ui: GhostUi;
  signal?: AbortSignal;
}

interface ToolInfo {
  name: string;
  annotations?: { readOnlyHint?: boolean };
}

interface ToolText {
  content: { type: "text"; text: string }[];
  details: undefined;
  terminate?: boolean;
}

interface GhostPiApi {
  // Each event has its own shape; the handlers below name the one they take.
  on(event: string, handler: (event: never, ctx: GhostContext) => unknown): unknown;
  registerCommand(
    name: string,
    command: { description: string; handler: (args: string, ctx: GhostContext) => Promise<void> },
  ): void;
  registerTool?(tool: {
    name: string;
    label: string;
    description: string;
    parameters: unknown;
    defaultActive?: boolean;
    execute(
      toolCallId: string,
      params: { plan?: unknown },
      signal: AbortSignal | undefined,
      onUpdate: unknown,
      ctx: GhostContext,
    ): Promise<ToolText>;
  }): void;
  getActiveTools?(): string[];
  setActiveTools?(names: string[]): void;
  getAllTools?(): ToolInfo[];
}

/** The status key Ghost reads this extension's state from. Ghost never shows it. */
const STATUS = "ghost-control";
/** Titles Ghost recognizes, followed by the session's token. */
const APPROVAL = "ghost-approval:";
const PLAN_REVIEW = "ghost-plan:";
const PLAN_TOOL = "ghost_submit_plan";
const ACCESS = ["full_auto", "auto_edit", "ask"];
/** Pi's own tools that only look. Anything else can change something. */
const READ_ONLY = new Set(["read", "grep", "find", "ls"]);
/** Pi's own tools that change files: off in Plan mode. */
const EDITS = ["edit", "write"];
/** The most of one string argument sent with a question; the tool block shows the rest. */
const ARGUMENT_CHARS = 16 * 1024;

const PLAN_PROMPT = `Ghost has put this session in Plan mode. Do not change anything yet.
- The edit and write tools are off. Every other command needs the person's approval, so only run what you need to understand the task.
- Explore the code, then write a complete, concrete plan: what you will change, where, and how you will check it.
- When the plan is ready, call ${PLAN_TOOL} with the whole plan. The person approves it, sends it back with notes, or declines it.
- After approval, carry out the plan you submitted.`;

function text(value: string, terminate = false): ToolText {
  return {
    content: [{ type: "text", text: value }],
    details: undefined,
    ...(terminate ? { terminate } : {}),
  };
}

/**
 * The input with long strings and long lists cut, so a question stays small, and whether anything
 * was cut: the card then says the call holds more than it shows.
 */
function shortened(input: unknown): { value: unknown; cut: boolean } {
  let cut = false;
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (value.length <= ARGUMENT_CHARS) return value;
      cut = true;
      return `${value.slice(0, ARGUMENT_CHARS)} [cut]`;
    }
    if (Array.isArray(value)) {
      if (value.length > 256) cut = true;
      return value.slice(0, 256).map(walk);
    }
    if (value && typeof value === "object") {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length > 256) cut = true;
      return Object.fromEntries(entries.slice(0, 256).map(([key, item]) => [key, walk(item)]));
    }
    return value;
  };
  const value = walk(input);
  return { value, cut };
}

export default function (pi: GhostPiApi) {
  if (typeof pi.on !== "function" || typeof pi.registerCommand !== "function") {
    throw new Error("This Pi version cannot run Ghost's approvals. Pi 1.0.2 or newer is required.");
  }
  let settings: { token?: unknown; access?: unknown; workflow?: unknown } = {};
  try {
    settings = JSON.parse(process.env.GHOST_PI_CONTROL ?? "{}") ?? {};
  } catch {
    settings = {};
  }
  delete process.env.GHOST_PI_CONTROL;
  const token =
    typeof settings.token === "string" && /^[A-Za-z0-9-]{16,128}$/.test(settings.token)
      ? settings.token
      : null;
  // Anything Ghost did not say clearly is the strictest level.
  let access = ACCESS.includes(settings.access as string) ? (settings.access as string) : "ask";
  const planSupported =
    typeof pi.registerTool === "function" &&
    typeof pi.getActiveTools === "function" &&
    typeof pi.setActiveTools === "function";
  let workflow = settings.workflow === "plan" && planSupported ? "plan" : "execute";
  /** Pi's edit tools this extension turned off for Plan mode, to turn back on after it. */
  let switchedOff: string[] = [];

  const report = (ctx: GhostContext, seq: string) => {
    if (!token) return;
    ctx.ui.setStatus(STATUS, JSON.stringify({ token, seq, access, workflow, plan: planSupported }));
  };

  const applyTools = () => {
    if (!planSupported || !pi.getActiveTools || !pi.setActiveTools) return;
    const active = pi.getActiveTools();
    if (workflow === "plan") {
      switchedOff = [
        ...new Set([...switchedOff, ...EDITS.filter((name) => active.includes(name))]),
      ];
      pi.setActiveTools([
        ...active.filter((name) => !EDITS.includes(name) && name !== PLAN_TOOL),
        PLAN_TOOL,
      ]);
    } else {
      const back = switchedOff.filter((name) => !active.includes(name));
      switchedOff = [];
      pi.setActiveTools([...active.filter((name) => name !== PLAN_TOOL), ...back]);
    }
  };

  const readOnly = (name: string) => {
    if (READ_ONLY.has(name)) return true;
    // An MCP server's own hint, as Pi documents for permission extensions.
    const tool = pi.getAllTools?.().find((one) => one.name === name);
    return tool?.annotations?.readOnlyHint === true;
  };

  const ask = async (
    event: ToolCallEvent,
    ctx: GhostContext,
  ): Promise<ToolCallResult | undefined> => {
    if (!token || !ctx.hasUI) {
      return {
        block: true,
        reason: "Ghost could not ask the person about this tool call, so it did not run.",
      };
    }
    const input = shortened(event.input);
    const question = JSON.stringify({
      toolCallId: event.toolCallId,
      parentToolCallId: event.parentToolCallId ?? null,
      toolName: event.toolName,
      input: input.value,
      cut: input.cut,
      plan: workflow === "plan",
    });
    let allowed = false;
    try {
      allowed =
        (await ctx.ui.confirm(`${APPROVAL}${token}`, question, { signal: ctx.signal })) === true;
    } catch {
      allowed = false;
    }
    return allowed
      ? undefined
      : { block: true, reason: `The person did not allow ${event.toolName} in Ghost.` };
  };

  pi.on("tool_call", async (event: ToolCallEvent, ctx: GhostContext) => {
    const name = event.toolName;
    if (name === PLAN_TOOL) {
      return workflow === "plan"
        ? undefined
        : { block: true, reason: "Plan mode is off: carry on with the task." };
    }
    if (workflow === "plan") {
      if (EDITS.includes(name)) {
        return {
          block: true,
          reason: `Plan mode: ${name} is off until the person approves the plan. Submit it with ${PLAN_TOOL}.`,
        };
      }
      return readOnly(name) ? undefined : ask(event, ctx);
    }
    if (access === "full_auto" || readOnly(name)) return undefined;
    return ask(event, ctx);
  });

  pi.on("before_agent_start", async (event: { systemPrompt?: unknown }) => {
    if (workflow !== "plan") return undefined;
    if (typeof event?.systemPrompt === "string") {
      return { systemPrompt: `${event.systemPrompt}\n\n${PLAN_PROMPT}` };
    }
    return { message: { customType: "ghost-plan-mode", content: PLAN_PROMPT, display: false } };
  });

  pi.on("session_start", async (_event: unknown, ctx: GhostContext) => {
    applyTools();
    report(ctx, "start");
  });

  if (planSupported && pi.registerTool) {
    pi.registerTool({
      name: PLAN_TOOL,
      label: "Submit plan",
      description:
        "Plan mode only: hand your finished plan to the person. They approve it, send it back with notes, or decline it. Call it once, with the whole plan.",
      parameters: {
        type: "object",
        properties: {
          plan: { type: "string", description: "The complete plan, in Markdown." },
        },
        required: ["plan"],
        additionalProperties: false,
      },
      defaultActive: false,
      async execute(_id, params, _signal, _onUpdate, ctx) {
        if (workflow !== "plan") return text("Plan mode is off: carry on with the task.");
        const plan = typeof params?.plan === "string" ? params.plan.trim() : "";
        if (!plan) return text(`The plan is empty. Call ${PLAN_TOOL} with the whole plan.`);
        if (!token || !ctx.hasUI) {
          return text("Ghost could not show the plan to the person. Stop and wait for them.", true);
        }
        let answer: { decision?: unknown; plan?: unknown; note?: unknown } = {};
        try {
          answer = JSON.parse((await ctx.ui.editor(`${PLAN_REVIEW}${token}`, plan)) ?? "{}") ?? {};
        } catch {
          answer = {};
        }
        if (answer.decision === "approve") {
          const approved =
            typeof answer.plan === "string" && answer.plan.trim() ? answer.plan : plan;
          workflow = "execute";
          applyTools();
          report(ctx, "plan");
          return text(
            `The person approved the plan. Plan mode is off. Carry it out now:\n\n${approved}`,
          );
        }
        if (answer.decision === "revise" && typeof answer.note === "string" && answer.note.trim()) {
          return text(
            `The person sent the plan back with this note:\n\n${answer.note}\n\nRevise the plan and submit it again with ${PLAN_TOOL}.`,
          );
        }
        return text(
          "The person declined the plan. Stop here and wait for their next message.",
          true,
        );
      },
    });
  }

  pi.registerCommand("ghost-control", {
    description: "Ghost's session controls. Ghost sends it; typing it does nothing.",
    handler: async (args, ctx) => {
      const [given, seq, key, value] = String(args ?? "")
        .trim()
        .split(/\s+/);
      if (!token || given !== token || !seq) return;
      if (key === "access" && ACCESS.includes(value)) access = value;
      if (key === "workflow" && planSupported && (value === "plan" || value === "execute")) {
        workflow = value;
        applyTools();
      }
      report(ctx, seq);
    },
  });
}
