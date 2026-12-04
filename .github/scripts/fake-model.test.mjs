import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  decide,
  lastNumber,
  MODEL,
  PLAN,
  PLAN_TOOL,
  start,
  textOf,
  writeTool,
} from "./fake-model.mjs";

const HERMES_TOOLS = [
  { type: "function", function: { name: "terminal", parameters: { properties: { command: {} } } } },
  { type: "function", function: { name: "read_file", parameters: { properties: { path: {} } } } },
  {
    type: "function",
    function: { name: "write_file", parameters: { properties: { path: {}, content: {} } } },
  },
];

const user = (content) => ({ role: "user", content });

test("the file-writing tool and its argument names come from the request", () => {
  assert.deepEqual(writeTool(HERMES_TOOLS), {
    name: "write_file",
    pathKey: "path",
    contentKey: "content",
  });
  const renamed = [{ name: "fs_create", parameters: { properties: { file_path: {}, text: {} } } }];
  assert.deepEqual(writeTool(renamed), {
    name: "fs_create",
    pathKey: "file_path",
    contentKey: "text",
  });
  assert.equal(
    writeTool([{ function: { name: "terminal", parameters: { properties: { command: {} } } } }]),
    null,
  );
  assert.equal(writeTool(undefined), null);
});

test("each smoke prompt gets its scripted answer", () => {
  assert.deepEqual(decide({ messages: [user("Reply with exactly: ok")] }), {
    rule: "basic",
    text: "ok",
  });
  assert.deepEqual(
    decide({
      messages: [
        user(
          "Create an empty file named aura-perm.txt in the current folder using your write_file tool",
        ),
      ],
      tools: HERMES_TOOLS,
    }),
    {
      rule: "permission",
      tool: { name: "write_file", args: { path: "aura-perm.txt", content: "" } },
    },
  );
  assert.equal(
    decide({ messages: [user("Create it now with write_file.")], tools: HERMES_TOOLS }).rule,
    "permission",
  );
  assert.deepEqual(
    decide({
      messages: [user("Create a file named aura-auto.txt containing hi.")],
      tools: HERMES_TOOLS,
    }).tool,
    { name: "write_file", args: { path: "aura-auto.txt", content: "hi" } },
  );
  assert.deepEqual(decide({ messages: [user("Count from 1 to 300, one number per line.")] }), {
    rule: "interrupt",
    count: true,
  });
  assert.equal(
    decide({ messages: [user("Which files did you create in this chat?")] }).text,
    "aura-perm.txt and aura-auto.txt",
  );
  assert.deepEqual(decide({ messages: [user("Summarise this chat")] }), {
    rule: "default",
    text: "ok",
  });
});

test("a plan prompt calls Ghost's plan tool only when the request offers it", () => {
  const planTool = { type: "function", function: { name: PLAN_TOOL, parameters: {} } };
  assert.deepEqual(
    decide({ messages: [user("Plan aura-plan.txt")], tools: [...HERMES_TOOLS, planTool] }),
    { rule: "plan", tool: { name: PLAN_TOOL, args: { plan: PLAN } } },
  );
  assert.deepEqual(decide({ messages: [user("Plan aura-plan.txt")], tools: HERMES_TOOLS }), {
    rule: "plan-no-tool",
    text: "ok",
  });
});

test("a tool's result ends the turn, and a prompt without the tool never gets a call", () => {
  const messages = [
    user("Create a file named aura-auto.txt containing hi."),
    { role: "assistant" },
    { role: "tool", content: "ok" },
  ];
  assert.deepEqual(decide({ messages, tools: HERMES_TOOLS }), {
    rule: "tool-result",
    text: "done",
  });
  assert.deepEqual(
    decide({ messages: [user("Title for: Create a file named aura-auto.txt containing hi.")] }),
    {
      rule: "full-auto-no-tool",
      text: "ok",
    },
  );
});

test("the last number comes from the newest answer that holds one", () => {
  assert.equal(lastNumber("1\n2\n37\n"), "37");
  assert.equal(lastNumber("none"), null);
  const messages = [
    user("Count from 1 to 300, one number per line."),
    { role: "assistant", content: [{ type: "text", text: "1\n2\n3\n" }] },
    user("What was the last number you wrote? Reply with only the number."),
  ];
  assert.deepEqual(decide({ messages }), { rule: "after-interrupt", text: "3" });
  assert.equal(decide({ messages: [messages[2]] }).rule, "after-interrupt-none");
  assert.equal(textOf([{ type: "text", text: "a" }, { type: "image_url" }, "b"]), "ab");
});

let server;
let base;
const seen = [];

before(async () => {
  server = await start({ log: (record) => seen.push(record) });
  base = `http://127.0.0.1:${server.address().port}/v1`;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function chat(body) {
  return fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function events(text) {
  return text
    .split("\n\n")
    .map((block) => block.replace(/^data: /, "").trim())
    .filter(Boolean);
}

test("the endpoint lists its model and refuses what it does not serve", async () => {
  const models = await (await fetch(`${base}/models`)).json();
  assert.equal(models.data[0].id, MODEL);
  const missing = await fetch(`${base}/responses`, { method: "POST", body: "{}" });
  assert.equal(missing.status, 404);
  assert.equal(seen.at(-1).rule, "not-found");
  const bad = await fetch(`${base}/chat/completions`, { method: "POST", body: "not json" });
  assert.equal(bad.status, 400);
});

test("a whole answer carries text, a finish reason and usage", async () => {
  const reply = await (
    await chat({ model: "m", messages: [user("Reply with exactly: ok")] })
  ).json();
  assert.equal(reply.choices[0].message.content, "ok");
  assert.equal(reply.choices[0].finish_reason, "stop");
  assert.equal(reply.model, "m");
  assert.ok(reply.usage.total_tokens > 0);
  assert.equal(seen.at(-1).rule, "basic");
  assert.equal(seen.at(-1).stream, false);
});

test("a streamed tool call arrives as chunks that end in tool_calls, usage and DONE", async () => {
  const response = await chat({
    stream: true,
    messages: [user("Create a file named aura-auto.txt containing hi.")],
    tools: HERMES_TOOLS,
  });
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const blocks = events(await response.text());
  assert.equal(blocks.at(-1), "[DONE]");
  const chunks = blocks.slice(0, -1).map((block) => JSON.parse(block));
  const calls = chunks.flatMap((chunk) => chunk.choices[0]?.delta?.tool_calls ?? []);
  assert.equal(calls[0].function.name, "write_file");
  const args = calls.map((call) => call.function.arguments ?? "").join("");
  assert.deepEqual(JSON.parse(args), { path: "aura-auto.txt", content: "hi" });
  assert.ok(chunks.some((chunk) => chunk.choices[0]?.finish_reason === "tool_calls"));
  assert.ok(chunks.at(-1).usage.completion_tokens > 0);
  assert.deepEqual(seen.at(-1).tools, ["terminal", "read_file", "write_file"]);
});

test("the counting answer streams in pieces and stops when the client leaves", async () => {
  const controller = new AbortController();
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      stream: true,
      messages: [user("Count from 1 to 300, one number per line.")],
    }),
    signal: controller.signal,
  });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes('"content":"3\\n"')) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  controller.abort();
  assert.ok(text.includes('"content":"1\\n"'));
  assert.ok(!text.includes("[DONE]"), "the answer was still streaming when the client left");
});
