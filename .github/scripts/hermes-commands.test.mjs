import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkExport,
  checkPlugins,
  hermesHome,
  jsonIn,
  yamlServerNames,
} from "./hermes-commands.mjs";

test("server names are read from config.yaml only in the block form Ghost reads", () => {
  const block = [
    "model:",
    "  provider: custom",
    "mcp_servers:",
    "  ghost-watch:",
    "    command: node",
    "    args:",
    "    - a.mjs",
    "  # a comment",
    "  other_one:",
    "    url: https://example.test",
    "approvals:",
    "  mode: manual",
    "  not-a-server:",
  ].join("\r\n");
  assert.deepEqual(yamlServerNames(block), { names: ["ghost-watch", "other_one"], notices: [] });
  assert.deepEqual(yamlServerNames("mcp_servers: {a: {command: x}}\n").notices, [
    "mcp_servers is not a block",
  ]);
  assert.deepEqual(yamlServerNames("mcp_servers:\n  - name: a\n"), {
    names: [],
    notices: ["not a server line: - name: a"],
  });
  assert.deepEqual(yamlServerNames("model:\n  default: x\n"), { names: [], notices: [] });
});

test("Hermes' home follows HERMES_HOME, then the installer's place on each system", () => {
  assert.equal(hermesHome({ HERMES_HOME: "/x/h" }, "linux"), "/x/h");
  assert.equal(hermesHome({ LOCALAPPDATA: "C:\\L" }, "win32"), join("C:\\L", "hermes"));
  assert.ok(hermesHome({}, "linux").endsWith(".hermes"));
});

test("JSON is found with log lines before it", () => {
  assert.deepEqual(jsonIn('[{"name":"a"}]'), [{ name: "a" }]);
  assert.deepEqual(jsonIn('Loading plugins\n{\n  "a": 1\n}\n'), { a: 1 });
  assert.equal(jsonIn("no json here"), undefined);
});

test("the plugin list is read as Ghost reads it", () => {
  const good = checkPlugins(
    '[{"name":"a","version":"1","description":"d","status":"enabled","source":"user"}]',
  );
  assert.equal(good.problem, null);
  assert.deepEqual(good.facts, ["1 plugins", "keys: description, name, source, status, version"]);
  assert.equal(checkPlugins("[]").problem, null);
  assert.match(checkPlugins("Plugins:\n  a  enabled").problem, /not JSON/);
  assert.match(checkPlugins('{"plugins":[{"name":"a"}]}').problem, /moved under/);
  assert.match(checkPlugins('{"count":0}').problem, /not a list/);
  assert.match(checkPlugins('[{"id":"a"}]').problem, /no entry has a name/);
  assert.ok(
    checkPlugins('[{"name":"a"}]').facts.some((fact) => fact.startsWith("not present: version")),
  );
});

test("a session export is read as Ghost reads it", () => {
  const folder = mkdtempSync(join(tmpdir(), "ghost-export-"));
  const session = {
    id: "20261129_1",
    started_at: 1764400000,
    cwd: folder,
    messages: [
      { role: "user", content: "Reply with exactly: ok", timestamp: 1764400001 },
      { role: "assistant", content: "ok", timestamp: 1764400002 },
    ],
  };
  const expect = { folder, prompt: "Reply with exactly: ok" };
  const good = checkExport(`${JSON.stringify(session)}\n`, expect);
  assert.equal(good.problem, null);
  assert.equal(good.id, "20261129_1");
  assert.ok(good.facts.includes("session keys: cwd, id, messages, started_at"));
  assert.equal(checkExport("", null).problem, null);
  assert.equal(checkExport("", expect).problem, "no session was exported");
  assert.equal(checkExport("Exported 1 session\n", null).problem, "no line is JSON");
  const elsewhere = checkExport(JSON.stringify({ ...session, cwd: join(folder, "other") }), expect);
  assert.match(elsewhere.problem, /no session names the chat's folder/);
  const renamed = checkExport(JSON.stringify({ session_id: "x", messages: [] }), null);
  assert.match(renamed.problem, /no id/);
  assert.match(renamed.problem, /no started_at/);
  const unstamped = { ...session, messages: [{ role: "user", content: "Reply with exactly: ok" }] };
  assert.match(checkExport(JSON.stringify(unstamped), expect).problem, /no timestamp/);
});

test("the MCP stub answers the three calls a client makes", async () => {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./hermes-commands.mjs", import.meta.url)), "--mcp-stub"],
    {
      stdio: ["pipe", "pipe", "inherit"],
    },
  );
  const replies = [];
  let buffer = "";
  const done = new Promise((resolve) => {
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) replies.push(JSON.parse(line));
      if (replies.length === 3) resolve();
    });
  });
  for (const [id, method] of [
    [1, "initialize"],
    [2, "tools/list"],
    [3, "tools/call"],
  ]) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params: {} })}\n`);
  }
  await done;
  child.kill();
  assert.equal(replies[0].result.serverInfo.name, "ghost-watch");
  assert.equal(replies[1].result.tools[0].name, "ping");
  assert.equal(replies[2].result.content[0].text, "pong");
});
