// Asks an ACP agent what it advertises, with no account and no model: it starts the agent's ACP
// server, sends `initialize` (and `session/new` with --session, for an agent that is signed in),
// and writes what went each way in the shape of Ghost's protocol logs, which
// `acp-contract.mjs` reads. No prompt is ever sent, so nothing is spent.
//
//   node .github/scripts/acp-probe.mjs --out <file.jsonl> [--session] [--wait <ms>] -- <program> [args...]
//
// Exit 0 when the agent answered `initialize`, 2 when it did not (or the arguments are wrong).
// The harness watch (.github/workflows/harness-watch.yml, docs/harness-watch.md) runs it against
// the newest release of an agent every day.

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The longest line of an agent's output that is kept: a reply is a few kilobytes. */
const LINE_LIMIT = 1024 * 1024;

/**
 * Runs the probe. `command` is the program and its arguments. Answers the records and whether
 * `initialize` was answered.
 */
export async function probe({ command, session = false, wait = 30_000, cwd }) {
  const [program, ...args] = command;
  const folder = cwd ?? mkdtempSync(join(tmpdir(), "acp-probe-"));
  const records = [];
  const child = spawn(program, args, { cwd: folder, stdio: ["pipe", "pipe", "pipe"] });
  const waiting = new Map();
  let buffer = "";
  let ended = false;
  const settle = (id, message) => {
    const done = waiting.get(id);
    if (!done) return;
    waiting.delete(id);
    done(message);
  };
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > LINE_LIMIT && !buffer.includes("\n")) buffer = "";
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
        // Not protocol: an agent that prints a banner on its output.
        continue;
      }
      records.push({ d: "in", msg: message });
      if (message && message.id !== undefined && message.method === undefined)
        settle(message.id, message);
    }
  });
  // What the agent says on its error stream is not protocol and is not kept.
  child.stderr.resume();
  const gone = new Promise((done) => {
    const finish = () => {
      ended = true;
      for (const id of [...waiting.keys()]) settle(id, null);
      done();
    };
    child.once("error", finish);
    child.once("exit", finish);
  });
  let next = 1;
  const ask = (method, params) =>
    new Promise((done) => {
      if (ended) {
        done(null);
        return;
      }
      const id = next;
      next += 1;
      const timer = setTimeout(() => settle(id, null), wait);
      waiting.set(id, (message) => {
        clearTimeout(timer);
        done(message);
      });
      const message = { jsonrpc: "2.0", id, method, params };
      records.push({ d: "out", msg: message });
      child.stdin.write(`${JSON.stringify(message)}\n`, () => {});
    });
  child.stdin.on("error", () => {});

  const initialized = await ask("initialize", {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: "ghost-harness-watch", version: "1" },
  });
  const answered = Boolean(initialized?.result);
  let opened = false;
  if (answered && session) {
    const reply = await ask("session/new", { cwd: folder, mcpServers: [] });
    opened = Boolean(reply?.result);
    // The commands an agent offers arrive a moment after the session opens.
    if (opened) await new Promise((done) => setTimeout(done, 2_000));
  }
  child.kill();
  await Promise.race([gone, new Promise((done) => setTimeout(done, 3_000))]);
  return { records, answered, opened };
}

async function main(argv) {
  const split = argv.indexOf("--");
  const options = split < 0 ? argv : argv.slice(0, split);
  const command = split < 0 ? [] : argv.slice(split + 1);
  let out = null;
  let session = false;
  let wait = 30_000;
  for (let index = 0; index < options.length; index += 1) {
    const word = options[index];
    if (word === "--session") session = true;
    else if (word === "--out") {
      index += 1;
      out = options[index];
    } else if (word === "--wait") {
      index += 1;
      wait = Number(options[index]);
    } else {
      out = undefined;
      break;
    }
  }
  if (!out || command.length === 0 || !Number.isFinite(wait) || wait <= 0) {
    console.error(
      "usage: acp-probe.mjs --out <file.jsonl> [--session] [--wait <ms>] -- <program> [args...]",
    );
    return 2;
  }
  const { records, answered, opened } = await probe({ command, session, wait });
  writeFileSync(out, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  if (!answered) {
    console.error("The agent did not answer initialize.");
    return 2;
  }
  console.log(
    session
      ? `initialize answered; session/new ${opened ? "answered" : "was not answered"}`
      : "initialize answered",
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exit(await main(process.argv.slice(2)));
}
