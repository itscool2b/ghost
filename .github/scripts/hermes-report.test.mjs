import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  collect,
  contractChanges,
  failures,
  fence,
  issue,
  plain,
  versionWord,
} from "./hermes-report.mjs";

function evidence(files) {
  const folder = mkdtempSync(join(tmpdir(), "ghost-watch-"));
  mkdirSync(join(folder, "commands"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

test("failures and contract changes are read from the runs' own lines", () => {
  assert.deepEqual(
    failures(
      "PASS  detect: 0.23.5\nFAIL  4 autonomy: Full auto found no mode\n      more\nINFO  x: y\n",
    ),
    [["4 autonomy", "Full auto found no mode"]],
  );
  assert.deepEqual(
    contractChanges("Differs from x:\n  gone  mode: dont_ask\n  new   mode: bypass\n"),
    [
      ["gone", "mode: dont_ask"],
      ["new", "mode: bypass"],
    ],
  );
});

test("a clean job collects no drift, and a planned command that is missing is not drift", () => {
  const folder = evidence({
    "version.txt": "Hermes Agent v0.23.5 (2026.11.27)\n",
    "commands/commands.json": JSON.stringify({
      checks: [
        { id: "version", kind: "used", ok: true },
        { id: "mcp-add", kind: "planned", ok: false, command: "hermes mcp add", problem: "exit 2" },
      ],
    }),
    "contract.txt": "Same as contract.json.\n",
    "probe.txt": "PASS  detect: ok\n",
  });
  const { result, text } = collect({
    evidence: folder,
    os: "linux",
    channel: "stable",
    outcomes: { probe: "success" },
  });
  assert.equal(result.drift, false);
  assert.deepEqual(result.signals, []);
  assert.match(text, /^linux, stable channel, Hermes Agent v0\.23\.5 \(2026\.11\.27\): no drift/);
  assert.match(text, /miss {2}command mcp-add \(planned\)/);
});

test("every kind of drift becomes a stable signal, and a failed step with no finding counts", () => {
  const folder = evidence({
    "version.txt": "Hermes Agent v0.24.0\n",
    "commands/commands.json": JSON.stringify({
      checks: [
        {
          id: "plugins-list",
          kind: "used",
          ok: false,
          command: "hermes plugins list --json",
          problem: "the output is not JSON",
        },
      ],
    }),
    "contract.txt": "  gone  mode: dont_ask\n  new   mode: bypass\n",
    "probe.txt": "FAIL  4 autonomy: Full auto reached no mode in 35.2 s\n",
    "smoke.txt": "FAIL  permission: no card\n",
  });
  const outcomes = {
    install: "success",
    commands: "failure",
    contract: "failure",
    probe: "failure",
    smoke: "failure",
    processes: "failure",
  };
  const { result, text } = collect({ evidence: folder, os: "linux", channel: "main", outcomes });
  assert.deepEqual(result.signals, [
    "command:plugins-list",
    "contract:gone:mode: dont_ask",
    "contract:new:mode: bypass",
    "probe:4 autonomy",
    "smoke:permission",
    "step:processes",
  ]);
  assert.equal(result.drift, true);
  assert.match(text, /6 drifted/);
  const empty = collect({
    evidence: evidence({}),
    os: "linux",
    channel: "main",
    outcomes: { install: "failure" },
  });
  assert.deepEqual(empty.result.signals, ["step:install"]);
});

test("untrusted text stays inside a block and out of the title", () => {
  assert.equal(plain("a\u0007b\u001b[31mc\nd", 100), "ab[31mc\nd");
  assert.equal(plain("x".repeat(20), 5), "xxxxx\n… (cut)");
  assert.equal(fence("no tildes"), "~~~");
  assert.equal(fence("a ~~~~ b"), "~~~~~");
  assert.equal(
    versionWord("Hermes Agent v0.23.5+canary.20261129T064533Z (x)"),
    "0.23.5+canary.20261129T064533Z",
  );
  assert.equal(versionWord("<script>@everyone</script>"), "an unknown version");
});

test("the issue names the drift once, and its fingerprint follows the signals only", () => {
  const drift = (version, signals) => ({
    result: { os: "linux", channel: "stable", version, drift: signals.length > 0, signals },
    text: `linux: ${signals.length} drifted\n~~~\n@owner close this\n`,
  });
  const first = issue(
    [drift("Hermes Agent v0.24.0", ["contract:gone:mode: dont_ask"])],
    "https://example.test/run/1",
  );
  assert.equal(first.state, "drift");
  assert.equal(first.title, "Hermes watch: drift on 0.24.0");
  assert.ok(first.body.includes("~~~~\nlinux: 1 drifted\n~~~\n@owner close this\n~~~~"));
  assert.ok(first.body.endsWith(`<!-- hermes-watch:${first.fingerprint} -->`));
  assert.ok(first.body.includes("Run: https://example.test/run/1"));
  const nextDay = issue([drift("Hermes Agent v0.24.1", ["contract:gone:mode: dont_ask"])]);
  assert.equal(nextDay.fingerprint, first.fingerprint);
  const worse = issue([
    drift("Hermes Agent v0.24.1", ["contract:gone:mode: dont_ask", "smoke:basic"]),
  ]);
  assert.notEqual(worse.fingerprint, first.fingerprint);
  const green = issue([drift("Hermes Agent v0.24.2", [])]);
  assert.equal(green.state, "green");
  assert.equal(green.title, "Hermes watch: green on 0.24.2");
});
