import assert from "node:assert/strict";
import { test } from "node:test";

import { eventName, factsOf, sequence } from "./pi-contract.mjs";

test("an event is named by its type and the kind of assistant event it carries", () => {
  assert.equal(eventName({ type: "turn_start" }), "turn_start");
  assert.equal(
    eventName({ type: "message_update", assistantMessageEvent: { type: "text_delta" } }),
    "message_update(text_delta)",
  );
});

test("a turn's sequence keeps the turn's own events, each run of one name once", () => {
  assert.equal(
    sequence([
      "agent_settled",
      "agent_start",
      "queue_update",
      "message_update(text_delta)",
      "message_update(text_delta)",
      "message_update(text_delta)",
      "extension_ui_request",
      "message_end",
      "agent_end",
      "agent_settled",
    ]),
    "agent_start > message_update(text_delta) > message_end > agent_end",
  );
  assert.equal(sequence(["queue_update"]), "");
});

test("facts name what answered, what each reply and event holds, and what the run saw", () => {
  const facts = factsOf({
    replies: {
      get_state: {
        success: true,
        data: { model: { id: "m", provider: "p" }, thinkingLevel: "low" },
      },
      get_commands: { success: true, data: { commands: [] } },
      // A command Pi refused, or never answered, is no fact.
      clear_queue: { success: false, error: "unknown command" },
      abort: null,
      set_thinking_level: { success: true },
    },
    turns: { text: ["agent_start", "agent_end"], tool: [] },
    keys: { agent_end: ["messages", "type"] },
    wrote: true,
    ready: true,
    slash: ["mcp"],
  });
  assert.deepEqual(facts, [
    "command: get_commands",
    "command: get_state",
    "command: set_thinking_level",
    "event agent_end: messages",
    "event agent_end: type",
    "extension: Ghost's session extension registered",
    "get_commands reply: commands",
    "get_state reply: model",
    "get_state reply: model.id",
    "get_state reply: model.provider",
    "get_state reply: thinkingLevel",
    "slash command: mcp",
    "text turn: agent_start > agent_end",
    "tool turn: the file was written",
  ]);
  // Nothing observed is nothing claimed.
  assert.deepEqual(factsOf({}), []);
});
