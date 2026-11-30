// Every Hermes command Ghost runs outside a chat, run against the Hermes that is installed, each
// checked for the shape Ghost reads. The Hermes watch (.github/workflows/hermes.yml,
// docs/hermes.md) runs it daily, so a command Hermes renamed or reshaped is a named line in an
// issue instead of an empty panel in someone's app.
//
//   node .github/scripts/hermes-commands.mjs --out <folder> [--hermes <program>] [--folder <dir>]
//
// It writes <folder>/commands.json (every check), <folder>/commands.md (the table) and each
// command's full output, and exits 1 when a command Ghost uses today no longer fits. Run it only
// against a throwaway Hermes home: it starts a chat, adds and removes an MCP server and a profile.
//
// | Kind | Meaning |
// |---|---|
// | used | Ghost runs this today; a miss is drift and fails the run |
// | planned | Ghost is about to rely on it (docs/hermes.md); a miss is reported, not failed |
// | info | recorded so a later change has something to compare with |
//
// `--mcp-stub` makes this file a minimal MCP server on stdio (one tool, `ping`), which is what the
// `hermes mcp add` check registers.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROFILE = "ghost-watch";
const SERVER = "ghost-watch";
const IDENTITY = ["config.yaml", ".env", "SOUL.md", "profile.yaml", "auth.json", "state.db"];

/** Hermes' home: `HERMES_HOME`, else where its installer puts it on this system. */
export function hermesHome(env = process.env, platform = process.platform) {
  if (env.HERMES_HOME) return env.HERMES_HOME;
  if (platform === "win32" && env.LOCALAPPDATA) return join(env.LOCALAPPDATA, "hermes");
  return join(homedir(), ".hermes");
}

/** The JSON value in `text`, which may have log lines around it; undefined when there is none. */
export function jsonIn(text) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through: find the first line that opens a value and parse from there.
  }
  const lines = trimmed.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^\s*[[{]/.test(lines[index])) continue;
    try {
      return JSON.parse(lines.slice(index).join("\n"));
    } catch {
      // Not this line.
    }
  }
  return undefined;
}

/** `hermes plugins list --json` as `crates/ghost-agents/src/plugins.rs` reads it. */
export function checkPlugins(stdout) {
  const value = jsonIn(stdout);
  if (value === undefined) return { problem: "the output is not JSON" };
  const list = Array.isArray(value) ? value : Array.isArray(value?.plugins) ? value.plugins : null;
  if (!list)
    return {
      problem: `the JSON is not a list (${typeof value}: ${Object.keys(value ?? {}).join(", ")})`,
    };
  const named = list.filter((item) => typeof item?.name === "string");
  if (list.length > 0 && named.length === 0) return { problem: "no entry has a name" };
  const keys = [...new Set(list.flatMap((item) => Object.keys(item ?? {})))].sort();
  const missing = ["version", "description", "status", "source"].filter(
    (key) => list.length > 0 && !keys.includes(key),
  );
  return {
    problem: Array.isArray(value) ? null : "the list moved under a `plugins` key",
    facts: [
      `${list.length} plugins`,
      `keys: ${keys.join(", ")}`,
      ...(missing.length ? [`not present: ${missing.join(", ")}`] : []),
    ],
  };
}

/**
 * The MCP server names in Hermes' `config.yaml`, read the way Ghost reads them
 * (`crates/ghost-config/src/extensions.rs`): only the block form, a line `mcp_servers:` at the
 * left edge and each server as `  name:` two spaces in. Ghost reads the file instead of running
 * Hermes, so nothing of Hermes runs before a chat starts and no value is ever read; the price is
 * this one assumption about how Hermes writes the block, which is why it is checked here against
 * what `hermes mcp add` really wrote. `notices` are the forms Ghost would refuse to read.
 */
export function yamlServerNames(text) {
  const names = [];
  const notices = [];
  let inServers = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const trimmed = line.trim();
    if (!line.startsWith(" ") && trimmed !== "" && !line.startsWith("#")) {
      inServers = trimmed === "mcp_servers:";
      if (trimmed.startsWith("mcp_servers:") && !inServers)
        notices.push("mcp_servers is not a block");
      continue;
    }
    if (inServers && line.startsWith("  ") && !line.startsWith("   ")) {
      const name = trimmed.endsWith(":") ? trimmed.slice(0, -1).trim() : null;
      if (name && /^[A-Za-z0-9_-]+$/.test(name)) names.push(name);
      else if (trimmed !== "" && !trimmed.startsWith("#"))
        notices.push(`not a server line: ${trimmed.slice(0, 60)}`);
    }
  }
  return { names, notices };
}

function sameFolder(a, b) {
  const real = (path) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  const [x, y] = [real(a), real(b)];
  return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/**
 * `hermes sessions export --format jsonl` as `crates/ghost-core/src/session/terminal_import.rs`
 * reads it: one session a line with `id`, `started_at`, `cwd` and `messages` of `role`, `content`
 * and `timestamp`. `expect` names the folder (and prompt) a session must be found for.
 */
export function checkExport(stdout, expect) {
  const sessions = [];
  let skipped = 0;
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    try {
      sessions.push(JSON.parse(line));
    } catch {
      skipped += 1;
    }
  }
  const facts = [`${sessions.length} sessions`];
  if (skipped > 0) facts.push(`${skipped} lines are not JSON`);
  if (sessions.length === 0) {
    return {
      problem: expect ? "no session was exported" : skipped > 0 ? "no line is JSON" : null,
      facts,
    };
  }
  const first = sessions[0];
  facts.push(`session keys: ${Object.keys(first).sort().join(", ")}`);
  const message = (first.messages ?? [])[0];
  if (message) facts.push(`message keys: ${Object.keys(message).sort().join(", ")}`);
  const problems = [];
  if (!sessions.every((session) => typeof session.id === "string"))
    problems.push("a session has no id");
  if (!sessions.every((session) => session.started_at !== undefined))
    problems.push("a session has no started_at");
  if (!sessions.every((session) => Array.isArray(session.messages)))
    problems.push("a session has no messages list");
  if (expect) {
    const here = sessions.filter(
      (session) => typeof session.cwd === "string" && sameFolder(session.cwd, expect.folder),
    );
    if (here.length === 0) problems.push("no session names the chat's folder in cwd");
    const asked = here.some((session) =>
      (session.messages ?? []).some(
        (item) =>
          item?.role === "user" && JSON.stringify(item.content ?? "").includes(expect.prompt),
      ),
    );
    if (here.length > 0 && !asked)
      problems.push("the session does not hold the prompt as a user message");
    const stamped = here.every((session) =>
      (session.messages ?? []).every((item) => item?.timestamp !== undefined),
    );
    if (here.length > 0 && !stamped) problems.push("a message has no timestamp");
  }
  return { problem: problems.join("; ") || null, facts, id: first.id };
}

function mentions(text, words) {
  const missing = words.filter((word) => !text.includes(word));
  return missing.length ? `the help no longer names ${missing.join(", ")}` : null;
}

function run(hermes, args, { cwd, timeout = 180_000, input } = {}) {
  const started = Date.now();
  const result = spawnSync(hermes, args, {
    cwd,
    encoding: "utf8",
    timeout,
    shell: process.platform === "win32",
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: "1", TERM: "dumb" },
    // A command that asks a question gets its answer here; the rest get no input at all.
    ...(input === undefined ? { stdio: ["ignore", "pipe", "pipe"] } : { input }),
  });
  return {
    exit: result.status,
    signal: result.signal,
    error: result.error ? String(result.error.message ?? result.error) : null,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    ms: Date.now() - started,
  };
}

function main(argv) {
  const option = (name) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const out = option("--out");
  if (!out) {
    console.error(
      "usage: hermes-commands.mjs --out <folder> [--hermes <program>] [--folder <dir>]",
    );
    return 2;
  }
  const hermes = option("--hermes") ?? "hermes";
  mkdirSync(out, { recursive: true });
  const folder = resolve(option("--folder") ?? join(out, "chat"));
  mkdirSync(folder, { recursive: true });
  const prompt = "Reply with exactly: ok";
  const self = fileURLToPath(import.meta.url);
  const checks = [];

  /** Runs one command and records the check. `judge` returns `{ problem, facts }`. */
  const check = (id, kind, use, args, judge, options = {}) => {
    const result = run(hermes, args, {
      cwd: options.cwd ?? folder,
      timeout: options.timeout,
      input: options.input,
    });
    writeFileSync(
      join(out, `${id}.txt`),
      `$ hermes ${args.join(" ")}\nexit ${result.exit}${result.signal ? ` (${result.signal})` : ""} in ${result.ms} ms\n\n--- stdout\n${result.stdout}\n--- stderr\n${result.stderr}\n`,
    );
    let verdict;
    if (result.error && result.exit === null)
      verdict = { problem: `it did not run: ${result.error}` };
    else {
      try {
        verdict = judge(result) ?? {};
      } catch (error) {
        verdict = { problem: `the check itself failed: ${error}` };
      }
    }
    const entry = {
      id,
      kind,
      use,
      command: `hermes ${args.join(" ")}`,
      exit: result.exit,
      ms: result.ms,
      ok: !verdict.problem,
      problem: verdict.problem ?? null,
      facts: verdict.facts ?? [],
    };
    checks.push(entry);
    console.log(
      `${entry.ok ? "PASS" : kind === "used" ? "FAIL" : "MISS"}  ${id} (${kind}): ${entry.problem ?? entry.facts.join("; ")}`,
    );
    return { ...result, ...verdict, ok: entry.ok };
  };
  const exited = (result) =>
    result.exit === 0
      ? null
      : `exit ${result.exit}: ${(result.stderr || result.stdout).trim().split("\n").slice(-3).join(" | ").slice(0, 400)}`;

  const version = check("version", "used", "detection", ["--version"], (r) => {
    const found = /\d+\.\d+\.\d+[^\s]*/.exec(r.stdout);
    return {
      problem: exited(r) ?? (found ? null : "no x.y.z in the output"),
      facts: [r.stdout.trim().split("\n")[0]],
    };
  });
  check("acp-check", "info", "the chat's server", ["acp", "--check"], (r) => ({
    problem: exited(r),
    facts: [(r.stdout || r.stderr).trim().split("\n").slice(-1)[0] ?? ""],
  }));

  const chat = check(
    "chat-oneshot",
    "info",
    "makes the session the export checks read",
    ["chat", "-q", prompt, "--oneshot", "-Q"],
    (r) => ({
      problem: exited(r) ?? (/\bok\b/.test(r.stdout) ? null : "the answer is not ok"),
      facts: [r.stdout.trim().slice(-80)],
    }),
  );
  const expect = chat.ok ? { folder, prompt } : null;
  const exported = check(
    "sessions-export-folder",
    "used",
    "bringing a terminal chat back (terminal_import.rs)",
    [
      "sessions",
      "export",
      "--format",
      "jsonl",
      "--yes",
      "--cwd",
      folder,
      "--newer-than",
      "2d",
      "-",
    ],
    (r) => {
      const problem = exited(r);
      return problem ? { problem } : checkExport(r.stdout, expect);
    },
  );
  if (exported.id) {
    check(
      "sessions-export-id",
      "used",
      "bringing a known terminal chat back (terminal_import.rs)",
      ["sessions", "export", "--format", "jsonl", "--yes", "--session-id", exported.id, "-"],
      (r) => {
        const problem = exited(r);
        if (problem) return { problem };
        const verdict = checkExport(r.stdout, expect);
        return verdict.id === exported.id
          ? verdict
          : { ...verdict, problem: verdict.problem ?? "another session came back" };
      },
    );
  }
  check(
    "plugins-list",
    "used",
    "the Plugin library (plugins.rs)",
    ["plugins", "list", "--json"],
    (r) => {
      const problem = exited(r);
      return problem ? { problem } : checkPlugins(r.stdout);
    },
  );
  check(
    "skills-tap",
    "used",
    "adding a skill source (config_vendor.rs)",
    ["skills", "tap", "--help"],
    (r) => ({
      problem: exited(r) ?? mentions(r.stdout + r.stderr, ["add", "remove"]),
    }),
  );
  check(
    "plugins-help",
    "used",
    "plugin actions (config_vendor.rs)",
    ["plugins", "--help"],
    (r) => ({
      problem:
        exited(r) ??
        mentions(r.stdout + r.stderr, ["install", "update", "remove", "enable", "disable"]),
    }),
  );
  check("auth", "used", "the sign-in command (maintenance.rs)", ["auth", "--help"], (r) => ({
    problem: exited(r),
  }));
  check("terminal-flags", "used", "terminal chats (terminal.rs)", ["--help"], (r) => ({
    problem: exited(r) ?? mentions(r.stdout + r.stderr, ["--resume", "--yolo"]),
  }));
  // Ghost's skill is one page on Ghost's site (apps/web/public/skill.md), which Hermes reads as a
  // skill as it stands. Ghost gives a Hermes owner this command (`HERMES_SKILL` in
  // RemotePanel.tsx), so it is run here as given, against the live page, and answered as Ghost
  // tells its owner to: Hermes 0.23 asks for a category (Enter for none), scans the skill, and
  // asks whether to install (y).
  check(
    "skill-inspect",
    "used",
    "Ghost's skill, as Hermes reads the page Ghost points assistants at",
    ["skills", "inspect", "https://onghost.dev/skill.md"],
    (r) => ({
      problem:
        exited(r) ??
        (/Skill: Ghost/.test(r.stdout) ? null : "Hermes does not read it as the skill Ghost"),
    }),
  );
  check(
    "skill-install",
    "used",
    "the command Ghost gives to teach Hermes its skill (RemotePanel.tsx)",
    ["skills", "install", "https://onghost.dev/skill.md"],
    (r) => ({
      problem:
        exited(r) ?? (/cancelled|aborted/i.test(r.stdout) ? "it asked and did not install" : null),
      facts: [(r.stdout || r.stderr).trim().split("\n").slice(-1)[0] ?? ""],
    }),
    { input: "\ny\n" },
  );
  check(
    "skill-list",
    "used",
    "the skill is then among Hermes' skills",
    ["skills", "list"],
    (r) => ({
      problem: exited(r) ?? (/ghost/i.test(r.stdout) ? null : "Ghost is not listed"),
    }),
  );

  // The command Ghost gives a person to connect Hermes on their computer (Settings, Remote
  // access; `hermesCommand` in RemotePanel.tsx) has this shape: a program, then `--args` with
  // everything after it as the server's own arguments, the first of which starts with dashes
  // (`--ghost-bot-helper --link-file <file>`). The stub stands in for Ghost's helper with the
  // same shape: a switch first, then a path, then two more switches.
  const helperArgs = ["--no-warnings", self, "--mcp-stub", "--link-file", join(out, "stub.link")];
  check(
    "mcp-add",
    "used",
    "the command Ghost gives to connect Hermes (RemotePanel.tsx)",
    ["mcp", "add", SERVER, "--command", process.execPath, "--args", ...helperArgs],
    (r) => ({
      problem:
        exited(r) ?? (/cancelled/i.test(r.stdout) ? "it asked a question and cancelled" : null),
      facts: [(r.stdout || r.stderr).trim().split("\n").slice(-1)[0] ?? ""],
    }),
    // Hermes connects, lists the server's tools and asks "Enable all N tools? [Y/n/select]".
    // Ghost tells the person to press Enter, so Enter alone is what answers here.
    { input: "\n" },
  );
  check(
    "config-get-mcp",
    "used",
    "what that command leaves in Hermes' settings: the program and its arguments, unchanged",
    ["config", "get", "mcp_servers", "--json"],
    (r) => {
      const problem = exited(r);
      if (problem) return { problem };
      const value = jsonIn(r.stdout);
      if (!value || typeof value !== "object")
        return { problem: "the output is not a JSON object" };
      const entry = value[SERVER];
      if (!entry)
        return {
          problem: `the server just added is not in it (${Object.keys(value).join(", ") || "empty"})`,
        };
      const kept =
        entry.command === process.execPath &&
        JSON.stringify(entry.args) === JSON.stringify(helperArgs);
      return {
        problem: kept
          ? null
          : `the entry is not what was added: ${JSON.stringify({ command: entry.command, args: entry.args }).slice(0, 300)}`,
        facts: [`entry keys: ${Object.keys(entry).sort().join(", ")}`],
      };
    },
  );
  check(
    "config-yaml-form",
    "used",
    "the server names Ghost reads from config.yaml (extensions.rs)",
    ["config", "path"],
    (r) => {
      const problem = exited(r);
      if (problem) return { problem };
      const path = r.stdout.trim().split("\n").slice(-1)[0] ?? "";
      if (!existsSync(path))
        return { problem: `no file at the path it printed (${path.slice(0, 120)})` };
      const { names, notices } = yamlServerNames(readFileSync(path, "utf8"));
      return {
        problem: notices.length
          ? `Ghost would not read this form: ${notices[0]}`
          : names.includes(SERVER)
            ? null
            : `the server just added is not found (${names.join(", ") || "no names"})`,
        facts: [`names: ${names.join(", ")}`],
      };
    },
  );
  check("mcp-test", "planned", "Connect Hermes", ["mcp", "test", SERVER], (r) => ({
    problem: exited(r),
    facts: [(r.stdout || r.stderr).trim().split("\n").slice(-1)[0] ?? ""],
  }));
  check("mcp-remove", "planned", "Connect Hermes", ["mcp", "remove", SERVER], (r) => ({
    problem: exited(r),
  }));

  const home = hermesHome();
  check(
    "profile-create",
    "planned",
    "a coding profile",
    ["profile", "create", PROFILE, "--clone", "--no-alias"],
    (r) => {
      const problem = exited(r);
      if (problem) return { problem };
      const dir = join(home, "profiles", PROFILE);
      const identity = IDENTITY.filter((name) => existsSync(join(dir, name)));
      return {
        problem: identity.length ? null : `no identity file under ${dir}`,
        facts: [`identity files: ${identity.join(", ")}`],
      };
    },
  );
  check("profile-list", "planned", "listing profiles", ["profile", "list"], (r) => ({
    problem: exited(r) ?? (r.stdout.includes(PROFILE) ? null : "the new profile is not listed"),
  }));
  check(
    "profile-acp",
    "planned",
    "a chat on a chosen profile",
    ["-p", PROFILE, "acp", "--check"],
    (r) => ({
      problem: exited(r),
      facts: [(r.stdout || r.stderr).trim().split("\n").slice(-1)[0] ?? ""],
    }),
  );
  // Which Hermes a chat runs on is Hermes' own choice: `hermes profile use <name>` makes a profile
  // the one every later `hermes` command runs on, `hermes acp` included (docs/hermes.md, "Which
  // Hermes"). Recorded here: where Hermes then says its settings are, and where for one command
  // run under another profile.
  const settingsPath = (r) => (r.stdout || "").trim().split("\n").slice(-1)[0] ?? "";
  check(
    "profile-use",
    "info",
    "the profile Hermes is set to",
    ["profile", "use", PROFILE],
    (r) => ({
      facts: [`exit ${r.exit}`],
    }),
  );
  check(
    "profile-active-path",
    "used",
    "the home Ghost reads follows the profile Hermes is set to (crates/ghost-agents/src/hermes.rs)",
    ["config", "path"],
    (r) => {
      const problem = exited(r);
      if (problem) return { problem };
      // Ghost finds that home the way hermes.rs does: the one line of `active_profile` at the top
      // of Hermes' root home names the profile, whose home is `profiles/<name>` under it. Hermes
      // says where its settings are; the two must agree.
      const said = settingsPath(r).replaceAll("\\", "/");
      const expected = join(home, "profiles", PROFILE, "config.yaml").replaceAll("\\", "/");
      let named = null;
      try {
        named = readFileSync(join(home, "active_profile"), "utf8").trim();
      } catch {
        named = null;
      }
      return {
        problem:
          named !== PROFILE
            ? `active_profile at the top of Hermes' home holds ${JSON.stringify(named)}, not the profile`
            : said !== expected
              ? `Hermes says its settings are at ${said}, not ${expected}`
              : null,
        facts: ["active_profile names it, and Hermes' settings are under profiles/<name>"],
      };
    },
  );
  check(
    "profile-use-default",
    "info",
    "back to the default",
    ["profile", "use", "default"],
    (r) => ({
      facts: [`exit ${r.exit}`],
    }),
  );
  check(
    "profile-one-command-path",
    "info",
    "where Hermes says its settings are, for one command under a profile",
    ["-p", PROFILE, "config", "path"],
    (r) => {
      const path = settingsPath(r);
      const under = path.replaceAll("\\", "/").includes(`/profiles/${PROFILE}/`);
      return {
        facts: [`exit ${r.exit}`, under ? "under the chosen profile" : `elsewhere: ${path}`],
      };
    },
  );
  check(
    "profile-delete",
    "planned",
    "cleaning up",
    ["profile", "delete", PROFILE, "--yes"],
    (r) => ({ problem: exited(r) }),
  );

  check(
    "webhook-subscribe",
    "planned",
    "the call-back in one step",
    ["webhook", "subscribe", "--help"],
    (r) => ({
      problem:
        exited(r) ?? mentions(r.stdout + r.stderr, ["--secret", "--deliver-only", "--prompt"]),
    }),
  );
  check("update-check", "info", "what an update would do", ["update", "--check"], (r) => ({
    facts: [`exit ${r.exit}`, (r.stdout || r.stderr).trim().split("\n").slice(-1)[0] ?? ""],
  }));
  check("gateway-status", "info", "the gateway", ["gateway", "status"], (r) => ({
    facts: [`exit ${r.exit}`, (r.stdout || r.stderr).trim().split("\n")[0] ?? ""],
  }));

  const drift = checks.filter((entry) => entry.kind === "used" && !entry.ok);
  const missed = checks.filter((entry) => entry.kind === "planned" && !entry.ok);
  const report = { hermes: version.stdout.trim().split("\n")[0] ?? "", home, checks };
  writeFileSync(join(out, "commands.json"), `${JSON.stringify(report, null, 2)}\n`);
  const cell = (text) => String(text).replaceAll("|", "\\|").replaceAll("\n", " ").slice(0, 300);
  const table = [
    `### Hermes commands: ${drift.length} drifted, ${missed.length} planned ones missing`,
    "",
    "| | Check | Kind | Command | Result |",
    "|---|---|---|---|---|",
    ...checks.map(
      (entry) =>
        `| ${entry.ok ? "ok" : entry.kind === "used" ? "DRIFT" : "miss"} | ${entry.id} | ${entry.kind} | \`${cell(entry.command)}\` | ${cell(entry.problem ?? entry.facts.join("; "))} |`,
    ),
    "",
  ].join("\n");
  writeFileSync(join(out, "commands.md"), table);
  console.log(
    `${checks.length} commands: ${drift.length} drifted, ${missed.length} planned ones missing`,
  );
  return drift.length > 0 ? 1 : 0;
}

/** A minimal MCP server on stdio: `initialize`, `tools/list` with one tool, `tools/call`. */
function mcpStub() {
  const reply = (id, result) =>
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  createInterface({ input: process.stdin }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.id === undefined) return;
    if (message.method === "initialize") {
      reply(message.id, {
        protocolVersion: message.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "ghost-watch", version: "1.0.0" },
      });
    } else if (message.method === "tools/list") {
      reply(message.id, {
        tools: [
          {
            name: "ping",
            description: "Answers pong.",
            inputSchema: { type: "object", properties: {} },
          },
        ],
      });
    } else if (message.method === "tools/call") {
      reply(message.id, { content: [{ type: "text", text: "pong" }] });
    } else if (message.method === "ping") {
      reply(message.id, {});
    } else {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "no such method" } })}\n`,
      );
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv.includes("--mcp-stub")) mcpStub();
  else process.exitCode = main(process.argv.slice(2));
}
