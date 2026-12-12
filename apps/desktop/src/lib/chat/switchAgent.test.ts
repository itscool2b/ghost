import { describe, expect, it, vi } from "vitest";
import type { ContinuationPreview, SessionStatus } from "../../bindings";
import { stepText, switchAgent, switchLaterGoes, switchWhen } from "./switchAgent";

const preview = (agent: string): ContinuationPreview => ({
  token: `token-${agent}`,
  source_chat_id: "chat",
  agent_id: agent,
  creates_chat: false,
  resumes_native: false,
  uses_native_fork: false,
  handoff: "Visible conversation handoff",
  prompt: null,
  warnings: [],
  expires_at: 0,
});

function fixture(initial: SessionStatus, stopsAfter = 1) {
  let status = initial;
  let looks = 0;
  const calls: string[] = [];
  return {
    calls,
    api: {
      preview: vi.fn(async (chat: string, action: { type: string; agent_id?: string }) => {
        calls.push(`preview:${chat}:${action.type}:${action.agent_id}`);
        return preview(action.agent_id ?? "");
      }),
      apply: vi.fn(async (chat: string, token: string) => {
        calls.push(`apply:${chat}:${token}`);
        return { chat_id: chat, prompt: null };
      }),
    },
    status: () => {
      // The agent takes a few looks to stop once asked.
      if (status === "stopping" && ++looks >= stopsAfter) status = "stopped";
      return status;
    },
    stop: vi.fn(async () => {
      calls.push("stop");
      status = "stopping";
    }),
  };
}

describe("switchWhen", () => {
  it("switches at once only when nothing is under way", () => {
    expect(switchWhen("ready", 0, 0)).toBe("now");
    expect(switchWhen("stopped", 0, 0)).toBe("now");
    expect(switchWhen("failed", 0, 0)).toBe("now");
    expect(switchWhen("auth_required", 0, 0)).toBe("now");
  });

  it("asks first while the agent works, waits for an answer, or has messages queued", () => {
    expect(switchWhen("running", 0, 0)).toBe("turn");
    expect(switchWhen("running", 2, 0)).toBe("turn");
    expect(switchWhen("running", 0, 1)).toBe("waiting");
    expect(switchWhen("ready", 0, 1)).toBe("waiting");
    expect(switchWhen("ready", 1, 0)).toBe("queued");
    expect(switchWhen("stopped", 3, 0)).toBe("queued");
    for (const status of ["starting", "stopping", "cancelling"] as const)
      expect(switchWhen(status, 0, 0)).toBe("busy");
  });
});

describe("switchLaterGoes", () => {
  it("goes ahead once nothing is under way, and after a turn a usage limit ended", () => {
    expect(switchLaterGoes("now", false)).toBe(true);
    // The limit's held message goes along with the switch.
    expect(switchLaterGoes("queued", true)).toBe(true);
    // Messages the person queued still go first, on the agent they were written for.
    expect(switchLaterGoes("queued", false)).toBe(false);
    for (const when of ["turn", "waiting", "busy"] as const) {
      expect(switchLaterGoes(when, false)).toBe(false);
      expect(switchLaterGoes(when, true)).toBe(false);
    }
  });
});

describe("switchAgent", () => {
  it("stops an idle agent, prepares the handoff and saves it, in that order", async () => {
    const chat = fixture("ready", 3);
    const steps: string[] = [];
    const { preview: made, result } = await switchAgent({
      api: chat.api,
      chatId: "chat",
      agentId: "codex",
      status: chat.status,
      stop: chat.stop,
      onStep: (step) => steps.push(step),
      every: 0,
    });
    expect(chat.calls).toEqual([
      "stop",
      "preview:chat:switch_agent:codex",
      "apply:chat:token-codex",
    ]);
    expect(steps).toEqual(["stopping", "preparing", "saving"]);
    expect(made.agent_id).toBe("codex");
    expect(result.chat_id).toBe("chat");
  });

  it("leaves a stopped chat's agent alone", async () => {
    const chat = fixture("stopped");
    const steps: string[] = [];
    await switchAgent({
      api: chat.api,
      chatId: "chat",
      agentId: "pi",
      status: chat.status,
      stop: chat.stop,
      onStep: (step) => steps.push(step),
    });
    expect(chat.stop).not.toHaveBeenCalled();
    expect(steps).toEqual(["preparing", "saving"]);
  });

  it("gives up on an agent that does not stop, and saves nothing", async () => {
    const chat = fixture("ready", Number.POSITIVE_INFINITY);
    await expect(
      switchAgent({
        api: chat.api,
        chatId: "chat",
        agentId: "codex",
        status: chat.status,
        stop: chat.stop,
        every: 0,
        tries: 3,
      }),
    ).rejects.toThrow("The agent did not stop in time.");
    expect(chat.api.preview).not.toHaveBeenCalled();
    expect(chat.api.apply).not.toHaveBeenCalled();
  });

  it("saves nothing when the handoff cannot be prepared", async () => {
    const chat = fixture("stopped");
    chat.api.preview.mockRejectedValueOnce(new Error("The chat changed. Try again."));
    await expect(
      switchAgent({
        api: chat.api,
        chatId: "chat",
        agentId: "codex",
        status: chat.status,
        stop: chat.stop,
      }),
    ).rejects.toThrow("The chat changed. Try again.");
    expect(chat.api.apply).not.toHaveBeenCalled();
  });
});

it("says each step in the agents' names", () => {
  expect(stepText("stopping", "Claude Code", "Codex")).toBe("Stopping Claude Code…");
  expect(stepText("preparing", "Claude Code", "Codex")).toBe("Preparing what Codex needs to know…");
  expect(stepText("saving", "Claude Code", "Codex")).toBe("Switching to Codex…");
});
