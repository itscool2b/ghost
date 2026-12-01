// What Pi does over its RPC mode, as a sorted list of facts, taken from a real run that costs
// nothing: Pi is pointed at the scripted model (fake-model.mjs) as a provider of its own, asked
// the commands Ghost's Pi driver sends (crates/ghost-drivers/src/pi), and given one text turn and
// one turn that writes a file. The harness watch (.github/workflows/harness-watch.yml,
// docs/harness-watch.md) compares today's facts with the committed ones, so a renamed event or a
// dropped command is a named line in an issue the day Pi ships it.
//
//   node .github/scripts/pi-contract.mjs --entry <pi's cli.js> [--extension <file>]
//        [--against <file>] [--write <file>]
//
// It prints the facts. `--against` compares them with a committed contract: exit 0 when equal, 1
// with "gone" and "new" lines when not. `--write` saves the contract. Exit 2: Pi did not answer.
// `--extension` loads Ghost's session extension too and records whether Pi registered it.
//
// Pi runs with an agent folder of its own (PI_CODING_AGENT_DIR) and no session file, so nothing
// of the person's Pi is read or written, and the only endpoint it is given is on this computer.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { compare } from "./acp-contract.mjs";
import { MODEL, start } from "./fake-model.mjs";

/** The commands Ghost's driver sends that need no turn, in the order it first needs them. */
const QUERIES = [
  "get_state",
  "get_available_models",
  "get_available_thinking_levels",
  "get_commands",
  "get_session_stats",
  "clear_queue",
];

/** An event's name: its type, with the kind of assistant event a message update carries. */
export function eventName(message) {
  const inner = message?.assistantMessageEvent?.type;
  return typeof inner === "string" ? `${message.type}(${inner})` : String(message?.type);
}

/** The events that make a turn. The rest (a queue update, a settled notice) come when they come. */
const OF_A_TURN = /^(agent_start|agent_end|turn_start|turn_end|message_|tool_execution_)/u;

/**
 * A turn as its events' names in order, each once per run of the same name. Only the events
 * that make the turn count: what Pi says beside it arrives a moment sooner or later from run to
 * run, and a fact that depends on that moment would cry wolf.
 */
export function sequence(names) {
  const out = [];
  for (const name of names) if (OF_A_TURN.test(name) && out.at(-1) !== name) out.push(name);
  return out.join(" > ");
}

/**
 * The facts of one run. `record` holds `replies` (command name to its reply, or null when Pi
 * did not answer), `turns` (label to the events' names in order), `keys` (event name to its
 * keys), and what the run observed (`wrote`, `ready`, `slash`).
 */
export function factsOf(record) {
  const facts = new Set();
  for (const [name, reply] of Object.entries(record.replies ?? {})) {
    if (!reply?.success) continue;
    facts.add(`command: ${name}`);
    const data = reply.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) continue;
    for (const [key, value] of Object.entries(data)) {
      facts.add(`${name} reply: ${key}`);
      // One level into the model, which Ghost reads the provider, id and reasoning of.
      if (name === "get_state" && key === "model" && value && typeof value === "object")
        for (const inner of Object.keys(value)) facts.add(`${name} reply: model.${inner}`);
    }
  }
  for (const [label, names] of Object.entries(record.turns ?? {}))
    if (names.length > 0) facts.add(`${label} turn: ${sequence(names)}`);
  for (const [name, keys] of Object.entries(record.keys ?? {}))
    for (const key of keys) facts.add(`event ${name}: ${key}`);
  if (record.wrote) facts.add("tool turn: the file was written");
  if (record.ready) facts.add("extension: Ghost's session extension registered");
  for (const name of record.slash ?? []) facts.add(`slash command: ${name}`);
  return [...facts].sort();
}

/** Runs Pi against the scripted model and answers the record `factsOf` reads. */
export async function run({ entry, extension = null, wait = 30_000 }) {
  const server = await start({ port: 0 });
  const port = server.address().port;
  const agentDir = mkdtempSync(join(tmpdir(), "pi-contract-agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "pi-contract-work-"));
  // A provider of Pi's own: the scripted endpoint. The key is a placeholder made here.
  writeFileSync(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        fake: {
          name: "Scripted",
          baseUrl: `http://127.0.0.1:${port}/v1`,
          apiKey: ["no", "key"].join("-"),
          api: "openai-completions",
          authHeader: true,
          models: [{ id: MODEL, name: "Scripted" }],
        },
      },
    }),
  );
  const args = [entry, "--mode", "rpc", "--no-session"];
  const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir };
  if (extension) {
    args.push("--extension", extension);
    // No server to register: the extension still says it is ready, which is what Ghost waits for.
    env.GHOST_SHARED_MCP = "{}";
  }
  const child = spawn(process.execPath, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const waiting = new Map();
  const keys = {};
  let events = [];
  let settle = null;
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let at = buffer.indexOf("\n");
    while (at >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      at = buffer.indexOf("\n");
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.type === "response") {
        waiting.get(message.id)?.(message);
        waiting.delete(message.id);
        continue;
      }
      const name = eventName(message);
      events.push(name);
      keys[name] = [...new Set([...(keys[name] ?? []), ...Object.keys(message)])].sort();
      if (message.type === "agent_end") settle?.();
    }
  });
  let gone = false;
  child.once("exit", () => {
    gone = true;
    for (const done of [...waiting.values()]) done(null);
    waiting.clear();
    settle?.();
  });
  let next = 1;
  const ask = (command) =>
    new Promise((done) => {
      if (gone) {
        done(null);
        return;
      }
      const id = `q${next}`;
      next += 1;
      const timer = setTimeout(() => {
        waiting.delete(id);
        done(null);
      }, wait);
      waiting.set(id, (message) => {
        clearTimeout(timer);
        done(message);
      });
      child.stdin.write(`${JSON.stringify({ ...command, id })}\n`);
    });
  const replies = {};
  const turns = {};
  for (const type of QUERIES) replies[type] = await ask({ type });
  const commands = replies.get_commands?.data?.commands ?? [];
  const names = commands.map((one) => one?.name).filter((name) => typeof name === "string");
  replies.set_model = await ask({ type: "set_model", provider: "fake", modelId: MODEL });
  replies.set_thinking_level = await ask({ type: "set_thinking_level", level: "low" });
  const turn = async (label, message) => {
    events = [];
    const ended = new Promise((done) => {
      settle = done;
      setTimeout(done, wait);
    });
    const reply = await ask({ type: "prompt", message });
    replies.prompt = replies.prompt?.success === false ? replies.prompt : reply;
    if (reply?.success) await ended;
    // What Pi says after the turn has ended arrives a moment later.
    await new Promise((done) => setTimeout(done, 300));
    turns[label] = events;
  };
  if (replies.set_model?.success) {
    await turn("text", "Reply with exactly: ok");
    await turn("tool", "Create it now: aura-auto.txt");
  }
  replies.abort = await ask({ type: "abort" });
  const written = join(cwd, "aura-auto.txt");
  const wrote = existsSync(written) && readFileSync(written, "utf8") === "hi";
  child.stdin.write(`${JSON.stringify({ type: "shutdown", id: "bye" })}\n`);
  await new Promise((done) => {
    if (gone) {
      done();
      return;
    }
    child.once("exit", done);
    setTimeout(() => {
      child.kill();
      done();
    }, 3_000);
  });
  await new Promise((done) => server.close(done));
  return {
    replies,
    turns,
    keys,
    wrote,
    ready: names.includes("ghost-shared-mcp-ready"),
    // The command Customize names for Pi (apps/desktop/src/lib/plugins/customize.ts).
    slash: names.filter((name) => name === "mcp"),
  };
}

/** Pi's version, from the package the entry belongs to. */
function versionOf(entry) {
  let folder = dirname(entry);
  for (let up = 0; up < 6; up += 1) {
    const manifest = join(folder, "package.json");
    if (existsSync(manifest)) {
      try {
        const value = JSON.parse(readFileSync(manifest, "utf8"));
        if (typeof value.version === "string" && typeof value.name === "string")
          return value.version;
      } catch {
        // Not that one.
      }
    }
    folder = dirname(folder);
  }
  return null;
}

async function main(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const word = argv[index];
    if (!["--entry", "--extension", "--against", "--write"].includes(word) || !argv[index + 1]) {
      console.error(
        "usage: pi-contract.mjs --entry <pi's cli.js> [--extension <file>] [--against <file>] [--write <file>]",
      );
      return 2;
    }
    options[word.slice(2)] = argv[index + 1];
  }
  if (!options.entry) {
    console.error("usage: pi-contract.mjs --entry <pi's cli.js> ...");
    return 2;
  }
  // Pi runs in a folder of its own, so both paths are made whole first.
  const entry = resolve(options.entry);
  const extension = options.extension ? resolve(options.extension) : null;
  const record = await run({ entry, extension });
  const contract = { agent: "pi", recordedWith: versionOf(entry), facts: factsOf(record) };
  if (!contract.facts.includes("command: get_state")) {
    console.error("Pi did not answer get_state: it never started in RPC mode.");
    return 2;
  }
  console.log(`pi ${contract.recordedWith ?? ""}: ${contract.facts.length} facts`);
  for (const fact of contract.facts) console.log(`  ${fact}`);
  if (options.write) writeFileSync(options.write, `${JSON.stringify(contract, null, 2)}\n`);
  if (!options.against) return 0;
  const base = JSON.parse(readFileSync(options.against, "utf8"));
  const { gone, added } = compare(base, contract);
  if (gone.length === 0 && added.length === 0) {
    console.log(
      `Same as ${options.against} (recorded with ${base.recordedWith ?? "an unknown version"}).`,
    );
    return 0;
  }
  console.log(
    `Differs from ${options.against} (recorded with ${base.recordedWith ?? "an unknown version"}):`,
  );
  for (const fact of gone) console.log(`  gone  ${fact}`);
  for (const fact of added) console.log(`  new   ${fact}`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exit(await main(process.argv.slice(2)));
}
