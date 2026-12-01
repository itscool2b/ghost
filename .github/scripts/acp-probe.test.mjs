import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { contractOf } from "./acp-contract.mjs";
import { probe } from "./acp-probe.mjs";

/** A small ACP agent as a script: what it does is chosen by its first argument. */
function agent(source) {
  const folder = mkdtempSync(join(tmpdir(), "acp-probe-test-"));
  const file = join(folder, "agent.mjs");
  writeFileSync(
    file,
    `import { createInterface } from "node:readline";
const say = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const mode = process.argv[2];
if (mode === "banner") process.stdout.write("Welcome to the agent\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  ${source}
});
`,
  );
  return (mode) => [process.execPath, file, mode];
}

const full = agent(`
  if (mode === "silent") return;
  if (method === "initialize")
    say({ jsonrpc: "2.0", id, result: {
      protocolVersion: 1,
      agentInfo: { name: "toy", version: "9.9.9" },
      agentCapabilities: { loadSession: true, promptCapabilities: { image: true, audio: false } },
      authMethods: [{ id: "cached_token", name: "cached_token" }],
    } });
  if (method === "session/new") {
    if (mode === "signed-out") {
      say({ jsonrpc: "2.0", id, error: { code: -32000, message: "Authentication required" } });
      return;
    }
    say({ jsonrpc: "2.0", id, result: {
      sessionId: "s1",
      configOptions: [{ id: "reasoning_effort", category: "thought_level", type: "select",
        options: [{ value: "high" }, { value: "low" }] }],
    } });
    say({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: {
      sessionUpdate: "available_commands_update", availableCommands: [{ name: "plugins" }] } } });
  }
`);

test("initialize alone yields the agent's capabilities and sign-in methods", async () => {
  const { records, answered, opened } = await probe({ command: full("banner"), wait: 10_000 });
  assert.equal(answered, true);
  assert.equal(opened, false);
  // What went out and what came back, in the protocol log's shape; the banner is not a record.
  assert.deepEqual(
    records.map((record) => [record.d, record.msg.method ?? "reply"]),
    [
      ["out", "initialize"],
      ["in", "reply"],
    ],
  );
  const contract = contractOf([records]);
  assert.equal(contract.agent, "toy");
  assert.deepEqual(contract.facts, [
    "capability: loadSession",
    "capability: promptCapabilities.image",
    "protocol: 1",
    "sign-in: cached_token (agent)",
  ]);
});

test("with --session a signed-in agent's options and commands are facts too", async () => {
  const { records, answered, opened } = await probe({
    command: full("signed-in"),
    session: true,
    wait: 10_000,
  });
  assert.equal(answered && opened, true);
  const { facts } = contractOf([records]);
  for (const fact of [
    "session/new reply: configOptions",
    "option: reasoning_effort (thought_level, select)",
    "option reasoning_effort: high",
    "command: plugins",
  ])
    assert.ok(facts.includes(fact), fact);
});

test("an agent that refuses a session without an account still answered initialize", async () => {
  const { answered, opened, records } = await probe({
    command: full("signed-out"),
    session: true,
    wait: 10_000,
  });
  assert.equal(answered, true);
  assert.equal(opened, false);
  assert.ok(contractOf([records]).facts.includes("protocol: 1"));
});

test("an agent that says nothing, or is not there, is not answered", async () => {
  const silent = await probe({ command: full("silent"), wait: 400 });
  assert.equal(silent.answered, false);
  const missing = await probe({ command: [join(tmpdir(), "no-such-agent-program")], wait: 400 });
  assert.equal(missing.answered, false);
});
