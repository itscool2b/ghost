// Ghost's control extension for Pi (crates/ghost-drivers/src/pi/ghost-control.ts), run in a real
// Pi against the scripted model (fake-model.mjs), as a sorted list of facts. It plays Ghost's part:
// it answers the approval questions and the plan review the way Ghost's Pi driver does, and checks
// what really happened to the files. Nothing of the person's own Pi is read or written: Pi runs
// with an agent folder made for the run and no session file.
//
//   node .github/scripts/pi-control.mjs --entry <pi's cli.js> --extension <ghost-control.ts>
//
// It prints the facts and exits 0 when every expected fact holds, 1 when one is gone (it says
// which), and 2 when Pi did not start. The harness watch runs it on the newest Pi every day
// (harness-watch.sh, docs/harness-watch.md). It is not part of CI: it needs a real Pi.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { MODEL, PLAN, PLAN_TOOL, start } from "./fake-model.mjs";

/** Every fact a working extension shows, in the order the run finds them. */
export const EXPECTED = [
  "control: the extension registered its command",
  "control: the extension reported its state at start",
  "control: a change is reported before the command's reply",
  "control: a command with the wrong token changes nothing",
  "approval: Pi asks Ghost before a write under Ask",
  "approval: the question names the tool and its input",
  "approval: a refused write does not run",
  "approval: an allowed write runs",
  "approval: a dismissed question does not run the write",
  "approval: Full access writes without asking",
  "plan: the write tool is not offered in Plan mode",
  "plan: the plan tool is offered in Plan mode",
  "plan: the plan reaches Ghost for review",
  "plan: an approved plan leaves Plan mode",
  "plan: the write tool is back after the plan",
];

/** Runs the scenario and answers the facts it saw. */
export async function run({ entry, extension, wait = 30_000 }) {
  const requests = [];
  const server = await start({ port: 0, log: (record) => requests.push(record) });
  const port = server.address().port;
  const agentDir = mkdtempSync(join(tmpdir(), "pi-control-agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "pi-control-work-"));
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
  // A token made for the run, as the driver makes one per session.
  const token = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.padEnd(24, "0");
  const env = {
    ...process.env,
    PI_CODING_AGENT_DIR: agentDir,
    GHOST_PI_CONTROL: JSON.stringify({ token, access: "ask", workflow: "execute" }),
  };
  const child = spawn(
    process.execPath,
    [entry, "--mode", "rpc", "--no-session", "--extension", extension],
    { cwd, env, stdio: ["pipe", "pipe", "pipe"] },
  );
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const facts = new Set();
  const waiting = new Map();
  const statuses = [];
  /** What the next question is answered with: a function of the request. */
  let answer = () => ({ cancelled: true });
  const questions = [];
  let settle = null;
  let buffer = "";
  const write = (value) => child.stdin.write(`${JSON.stringify(value)}\n`);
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
      } else if (message.type === "extension_ui_request") {
        if (message.method === "setStatus" && message.statusKey === "ghost-control") {
          try {
            statuses.push(JSON.parse(message.statusText));
          } catch {
            statuses.push(null);
          }
        } else if (["confirm", "editor", "select", "input"].includes(message.method)) {
          questions.push(message);
          write({ type: "extension_ui_response", id: message.id, ...answer(message) });
        }
      } else if (message.type === "agent_settled") {
        settle?.();
      }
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
      const id = `c${next}`;
      next += 1;
      const timer = setTimeout(() => {
        waiting.delete(id);
        done(null);
      }, wait);
      waiting.set(id, (message) => {
        clearTimeout(timer);
        done(message);
      });
      write({ ...command, id });
    });
  const turn = async (message) => {
    const ended = new Promise((done) => {
      settle = done;
      setTimeout(done, wait);
    });
    const reply = await ask({ type: "prompt", message });
    if (reply?.success && reply.data?.disposition !== "handled") await ended;
    settle = null;
    return reply;
  };
  const control = async (seq, words, as = token) => {
    const before = statuses.length;
    const reply = await ask({ type: "prompt", message: `/ghost-control ${as} ${seq} ${words}` });
    // The report comes before the reply that the command was handled.
    const report = statuses.slice(before).find((status) => status?.seq === String(seq));
    return { reply, report };
  };
  const file = (name) => join(cwd, name);

  const started = await ask({ type: "get_state" });
  if (!started?.success) {
    child.kill();
    await new Promise((done) => server.close(done));
    return { started: false, facts: [] };
  }
  const commands = await ask({ type: "get_commands" });
  if (commands?.data?.commands?.some((one) => one?.name === "ghost-control"))
    facts.add("control: the extension registered its command");
  if (statuses.some((status) => status?.seq === "start" && status.token === token))
    facts.add("control: the extension reported its state at start");
  await ask({ type: "set_model", provider: "fake", modelId: MODEL });

  // Ask: refused, allowed, then dismissed.
  answer = () => ({ confirmed: false });
  questions.length = 0;
  await turn("Create it now: aura-perm.txt");
  const first = questions.find((one) => one.title === `ghost-approval:${token}`);
  if (first && first.method === "confirm")
    facts.add("approval: Pi asks Ghost before a write under Ask");
  try {
    const asked = JSON.parse(first?.message ?? "");
    if (asked.toolName === "write" && asked.input?.path === "aura-perm.txt" && asked.toolCallId)
      facts.add("approval: the question names the tool and its input");
  } catch {
    // Not a question Ghost reads.
  }
  if (first && !existsSync(file("aura-perm.txt")))
    facts.add("approval: a refused write does not run");
  answer = () => ({ confirmed: true });
  await turn("Create it now: aura-perm.txt");
  if (existsSync(file("aura-perm.txt"))) facts.add("approval: an allowed write runs");
  rmSync(file("aura-perm.txt"), { force: true });
  answer = () => ({ cancelled: true });
  questions.length = 0;
  await turn("Create it now: aura-perm.txt");
  if (questions.length > 0 && !existsSync(file("aura-perm.txt")))
    facts.add("approval: a dismissed question does not run the write");

  // The token guards the controls; Full access asks nothing.
  const wrong = await control(9, "access full_auto", "x".repeat(24));
  const afterWrong = await control(10, "access ask");
  if (wrong.reply?.success && !wrong.report && afterWrong.report?.access === "ask")
    facts.add("control: a command with the wrong token changes nothing");
  const full = await control(11, "access full_auto");
  if (full.reply?.success && full.report?.access === "full_auto")
    facts.add("control: a change is reported before the command's reply");
  questions.length = 0;
  await turn("Create it now: aura-auto.txt");
  if (questions.length === 0 && readFileSync(file("aura-auto.txt"), "utf8") === "hi")
    facts.add("approval: Full access writes without asking");
  rmSync(file("aura-auto.txt"), { force: true });

  // Plan mode: no edit tools, the plan reaches Ghost, approval turns Plan mode off.
  await control(12, "access ask");
  const plan = await control(13, "workflow plan");
  if (plan.report?.workflow === "plan") {
    answer = (request) =>
      request.method === "editor"
        ? { value: JSON.stringify({ decision: "approve", plan: request.prefill }) }
        : { cancelled: true };
    questions.length = 0;
    const seen = requests.length;
    await turn("Plan aura-plan.txt");
    const asked = requests.slice(seen).find((record) => record.rule?.startsWith("plan"));
    if (asked && !asked.tools.includes("write") && !asked.tools.includes("edit"))
      facts.add("plan: the write tool is not offered in Plan mode");
    if (asked?.tools.includes(PLAN_TOOL)) facts.add("plan: the plan tool is offered in Plan mode");
    const review = questions.find((one) => one.title === `ghost-plan:${token}`);
    if (review?.method === "editor" && review.prefill === PLAN)
      facts.add("plan: the plan reaches Ghost for review");
    if (statuses.some((status) => status?.seq === "plan" && status.workflow === "execute"))
      facts.add("plan: an approved plan leaves Plan mode");
    answer = () => ({ confirmed: true });
    await turn("Create it now: aura-auto.txt");
    if (existsSync(file("aura-auto.txt"))) facts.add("plan: the write tool is back after the plan");
  }

  child.stdin.end();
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
  return { started: true, facts: [...facts] };
}

async function main(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const word = argv[index];
    if (!["--entry", "--extension"].includes(word) || !argv[index + 1]) {
      console.error("usage: pi-control.mjs --entry <pi's cli.js> --extension <ghost-control.ts>");
      return 2;
    }
    options[word.slice(2)] = argv[index + 1];
  }
  if (!options.entry || !options.extension) {
    console.error("usage: pi-control.mjs --entry <pi's cli.js> --extension <ghost-control.ts>");
    return 2;
  }
  const result = await run({
    entry: resolve(options.entry),
    extension: resolve(options.extension),
  });
  if (!result.started) {
    console.error("Pi did not answer get_state: it never started in RPC mode.");
    return 2;
  }
  const missing = EXPECTED.filter((fact) => !result.facts.includes(fact));
  // `gone` as in the contract's comparison, so the harness watch's issue names it the same way.
  for (const fact of EXPECTED) console.log(`  ${missing.includes(fact) ? "gone" : "ok  "} ${fact}`);
  return missing.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exit(await main(process.argv.slice(2)));
}
