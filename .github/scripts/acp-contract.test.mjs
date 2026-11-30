import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { compare, contractOf, factsOf, parse } from "./acp-contract.mjs";

const fixture = (name) =>
  parse(
    readFileSync(
      fileURLToPath(
        new URL(
          `../../crates/ghost-drivers/tests/fixtures/acp/hermes/${name}.jsonl`,
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  );

test("a recorded Hermes session yields what Hermes advertised", () => {
  const { agent, version, facts } = factsOf(fixture("probe-session"));
  assert.equal(agent, "hermes-agent");
  assert.equal(version, "0.22.5");
  for (const fact of [
    "protocol: 1",
    "capability: loadSession",
    "capability: promptCapabilities.image",
    "capability: sessionCapabilities.resume",
    "sign-in: hermes-setup (terminal)",
    "sign-in: nous (agent)",
    "session/new reply: _meta.hermes.sessionProvenance",
    "session/new reply: models",
    "session/new reply: modes",
    "mode: accept_edits",
    "mode: default",
    "mode: dont_ask",
    "command: model",
    "command: steer",
  ]) {
    assert.ok(facts.includes(fact), `missing "${fact}" in:\n${facts.join("\n")}`);
  }
  assert.ok(
    !facts.some((fact) => fact.includes("nous/welcome")),
    "a model id is the account's, not a fact",
  );
  assert.deepEqual(facts, [...facts].sort());
});

test("facts are read by the request each reply answers, and torn lines are skipped", () => {
  const records = parse(
    [
      '{"d":"out","msg":{"jsonrpc":"2.0","id":7,"method":"initialize","params":{}}}',
      '{"d":"in","msg":{"jsonrpc":"2.0","id":7,"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":false,"mcpCapabilities":{"http":true},"limit":3,"list":[1]},"authMethods":[{"id":"key"}]}}}',
      '{"d":"out","msg":{"jsonrpc":"2.0","id":8,"method":"session/new","params":{}}}',
      '{"d":"in","msg":{"jsonrpc":"2.0","id":8,"result":{"sessionId":"s","configOptions":[{"id":"mode","category":"mode","type":"select","options":[{"value":"ask"},{"value":"yolo"}]},{"id":"model","category":"model","options":[{"value":"secret-model"}]}],"_meta":{"x":{}}}}}',
      '{"d":"in","msg":{"jsonrpc":"2.0","id":9,"result":{"protocolVersion":99}}}',
      '{"d":"err","line":"noise"}',
      '{"d":"in","msg":{"jsonrpc":"2.0","method":"session/upd',
    ].join("\n"),
  );
  assert.deepEqual(factsOf(records).facts, [
    "capability: limit=3",
    "capability: list[]",
    "capability: mcpCapabilities.http",
    "option mode: ask",
    "option mode: yolo",
    "option: mode (mode, select)",
    "option: model (model, select)",
    "protocol: 1",
    "session/new reply: _meta.x",
    "session/new reply: configOptions",
    "session/new reply: sessionId",
    "sign-in: key (agent)",
  ]);
});

test("several logs make one contract, and a comparison names what went and what came", () => {
  const whole = contractOf([fixture("probe-session"), fixture("probe-resume")]);
  assert.equal(whole.recordedWith, "0.22.5");
  assert.ok(whole.facts.includes("mode: dont_ask"));
  const renamed = {
    ...whole,
    facts: whole.facts.map((fact) => (fact === "mode: dont_ask" ? "mode: bypass" : fact)),
  };
  assert.deepEqual(compare(whole, renamed), { gone: ["mode: dont_ask"], added: ["mode: bypass"] });
  assert.deepEqual(compare(whole, whole), { gone: [], added: [] });
});
