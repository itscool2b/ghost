// What an ACP agent says about itself, as a sorted list of facts read from Ghost's protocol logs
// (one JSON Lines file per agent process, spec 3.8; the replay fixtures have the same shape). The
// Hermes watch (.github/workflows/hermes.yml, docs/hermes.md) compares today's facts with the
// committed ones, so a renamed mode or a dropped capability is a named line in an issue the day
// the agent ships it, not a chat that quietly stops working.
//
//   node .github/scripts/acp-contract.mjs <log or folder>... [--against <file>] [--write <file>]
//
// It prints the facts. `--against` compares them with a committed contract: exit 0 when equal, 1
// with "gone" and "new" lines when not. `--write` saves the contract. Exit 2: no session in the
// logs, or wrong arguments.
//
// Only what the agent advertises is a fact: the protocol version, its capabilities, sign-in
// methods, the keys of its session reply, modes, options and their choices, and slash commands.
// What depends on the account stays out: model ids, the version, session ids.

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const OPEN_METHODS = ["session/new", "session/load", "session/resume"];

/** The records of a log's text; a line that is not JSON is skipped. */
export function parse(text) {
  const records = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A torn last line of a log still being written.
    }
  }
  return records;
}

/** `a.b` for every true or object leaf under `value`, `a.b=x` for other scalars; false is absent. */
function flatten(value, prefix, out) {
  if (value === true) out.push(prefix);
  else if (value === false || value === null || value === undefined) return;
  else if (Array.isArray(value)) out.push(`${prefix}[]`);
  else if (typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 0) out.push(prefix);
    for (const key of keys) flatten(value[key], prefix ? `${prefix}.${key}` : key, out);
  } else out.push(`${prefix}=${value}`);
}

/** The keys of an object, two levels deep under `_meta`, one level elsewhere. */
function keysOf(result) {
  const keys = [];
  for (const [key, value] of Object.entries(result ?? {})) {
    if (key === "_meta" && value && typeof value === "object") {
      for (const [owner, inner] of Object.entries(value)) {
        const names = inner && typeof inner === "object" ? Object.keys(inner) : [];
        if (names.length === 0) keys.push(`_meta.${owner}`);
        for (const name of names) keys.push(`_meta.${owner}.${name}`);
      }
    } else keys.push(key);
  }
  return keys;
}

/** The facts of one log's records. */
export function factsOf(records) {
  const facts = new Set();
  const asked = new Map();
  let agent = null;
  let version = null;
  for (const record of records) {
    const message = record?.msg;
    if (!message || typeof message !== "object") continue;
    if (record.d === "out" && typeof message.method === "string" && message.id !== undefined) {
      asked.set(message.id, message.method);
      continue;
    }
    if (record.d !== "in") continue;
    if (message.method === "session/update") {
      const update = message.params?.update;
      if (update?.sessionUpdate === "available_commands_update") {
        for (const command of update.availableCommands ?? []) {
          if (typeof command?.name === "string") facts.add(`command: ${command.name}`);
        }
      }
      continue;
    }
    if (message.id === undefined || !message.result || typeof message.result !== "object") continue;
    const method = asked.get(message.id);
    const result = message.result;
    if (method === "initialize") {
      agent = result.agentInfo?.name ?? agent;
      version = result.agentInfo?.version ?? version;
      facts.add(`protocol: ${result.protocolVersion}`);
      const capabilities = [];
      flatten(result.agentCapabilities, "", capabilities);
      for (const capability of capabilities) facts.add(`capability: ${capability}`);
      for (const auth of result.authMethods ?? []) {
        if (typeof auth?.id === "string")
          facts.add(`sign-in: ${auth.id} (${auth.type ?? "agent"})`);
      }
    } else if (OPEN_METHODS.includes(method)) {
      for (const key of keysOf(result)) facts.add(`${method} reply: ${key}`);
      for (const mode of result.modes?.availableModes ?? []) {
        if (typeof mode?.id === "string") facts.add(`mode: ${mode.id}`);
      }
      for (const option of result.configOptions ?? []) {
        if (typeof option?.id !== "string") continue;
        const category = option.category ?? "none";
        facts.add(`option: ${option.id} (${category}, ${option.type ?? "select"})`);
        // A model list is the account's, not the agent's.
        if (category === "model") continue;
        for (const choice of option.options ?? []) {
          const value = choice?.value ?? choice?.id;
          if (typeof value === "string") facts.add(`option ${option.id}: ${value}`);
        }
      }
    }
  }
  return { agent, version, facts: [...facts].sort() };
}

/** The contract of several logs: every fact any of them holds. */
export function contractOf(logs) {
  const facts = new Set();
  let agent = null;
  let version = null;
  for (const records of logs) {
    const one = factsOf(records);
    agent = one.agent ?? agent;
    version = one.version ?? version;
    for (const fact of one.facts) facts.add(fact);
  }
  return { agent, recordedWith: version, facts: [...facts].sort() };
}

/** What `now` lost and gained against `base`. */
export function compare(base, now) {
  const before = new Set(base.facts ?? []);
  const after = new Set(now.facts ?? []);
  return {
    gone: [...before].filter((fact) => !after.has(fact)).sort(),
    added: [...after].filter((fact) => !before.has(fact)).sort(),
  };
}

function logFiles(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = join(path, entry.name);
      if (entry.isDirectory()) return logFiles(full);
      return entry.name.endsWith(".jsonl") ? [full] : [];
    });
}

function main(argv) {
  const paths = [];
  let against = null;
  let write = null;
  for (let index = 0; index < argv.length; index += 1) {
    const word = argv[index];
    if (word === "--against" || word === "--write") {
      // The option's value is the next word; a missing one is caught below.
      index += 1;
      if (word === "--against") against = argv[index];
      else write = argv[index];
    } else paths.push(word);
  }
  if (paths.length === 0 || against === undefined || write === undefined) {
    console.error("usage: acp-contract.mjs <log or folder>... [--against <file>] [--write <file>]");
    return 2;
  }
  const files = paths.flatMap(logFiles);
  const contract = contractOf(files.map((file) => parse(readFileSync(file, "utf8"))));
  if (!contract.facts.some((fact) => fact.startsWith("protocol: "))) {
    console.error(`no initialize reply in ${files.length} log file(s): the agent never answered`);
    return 2;
  }
  console.log(
    `${contract.agent ?? "agent"} ${contract.recordedWith ?? ""}: ${contract.facts.length} facts from ${files.length} log file(s)`,
  );
  for (const fact of contract.facts) console.log(`  ${fact}`);
  if (write) writeFileSync(write, `${JSON.stringify(contract, null, 2)}\n`);
  if (!against) return 0;
  const base = JSON.parse(readFileSync(against, "utf8"));
  const { gone, added } = compare(base, contract);
  if (gone.length === 0 && added.length === 0) {
    console.log(`Same as ${against} (recorded with ${base.recordedWith ?? "an unknown version"}).`);
    return 0;
  }
  console.log(
    `Differs from ${against} (recorded with ${base.recordedWith ?? "an unknown version"}):`,
  );
  for (const fact of gone) console.log(`  gone  ${fact}`);
  for (const fact of added) console.log(`  new   ${fact}`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main(process.argv.slice(2));
}
