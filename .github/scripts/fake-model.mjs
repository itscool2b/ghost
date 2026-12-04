// A model that costs nothing: an OpenAI-compatible endpoint that answers the smoke scenarios'
// prompts (crates/ghost-cli/src/smoke.rs) from a script, so a real agent can run a whole chat on a
// GitHub runner with no key and no spend. The Hermes watch (.github/workflows/hermes.yml,
// docs/hermes.md) points Hermes at it as a custom provider.
//
//   node .github/scripts/fake-model.mjs [--port 8765] [--log <file>]
//
// It serves GET /v1/models and POST /v1/chat/completions (streamed or whole), and writes one JSON
// line per request to --log: what was asked and which rule answered, which is also how a run shows
// what an agent really sends a custom endpoint. Any other path answers 404 and is logged too.
//
// The script, by the newest user message:
//
// | The prompt holds | The answer |
// |---|---|
// | `Reply with exactly: ok` | `ok` |
// | `Plan aura-plan.txt` | a call of `ghost_submit_plan` with a one-step plan, when offered |
// | `aura-perm.txt`, `Create it now` | a call of the agent's file-writing tool: aura-perm.txt, empty |
// | `aura-auto.txt` | the same tool: aura-auto.txt holding `hi` |
// | `Count from 1 to 300` | the numbers, one a line, slowly enough to interrupt |
// | `What was the last number you wrote` | the last number of the last answer in the conversation |
// | `Which files did you create` | `aura-perm.txt and aura-auto.txt` |
// | anything else | `ok` |
//
// A tool's result (the newest message is the tool's) is answered `done`. The file-writing tool and
// its argument names are read from the request's own tool list, never assumed: an agent that
// renames them still gets a valid call. A request with no such tool gets `ok`, so a side request
// (a title, a summary) that quotes a prompt never receives a tool call it cannot run.

import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const MODEL = "ghost-fake";

/** How long the counting answer waits between numbers: 300 of them take about 7.5 s. */
const COUNT_GAP_MS = 25;

const WRITE_NAMES = ["write_file", "write", "create_file", "fs_write", "file_write"];
const PATH_KEYS = ["path", "file_path", "filepath", "filename", "file", "target_file"];
const CONTENT_KEYS = ["content", "contents", "text", "data", "file_text"];

/** A message's text: a string, or the text parts of a list. */
export function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      typeof part === "string" ? part : typeof part?.text === "string" ? part.text : "",
    )
    .join("");
}

function functionOf(tool) {
  return tool?.function && typeof tool.function === "object" ? tool.function : tool;
}

/** The request's file-writing tool with its argument names, or null when it offers none. */
export function writeTool(tools) {
  if (!Array.isArray(tools)) return null;
  const candidates = tools
    .map(functionOf)
    .filter((fn) => typeof fn?.name === "string")
    .map((fn) => {
      const properties = fn.parameters?.properties ?? {};
      const names = Object.keys(properties);
      return {
        name: fn.name,
        pathKey: PATH_KEYS.find((key) => names.includes(key)),
        contentKey: CONTENT_KEYS.find((key) => names.includes(key)),
      };
    })
    .filter((tool) => tool.pathKey && tool.contentKey);
  for (const name of WRITE_NAMES) {
    const exact = candidates.find((tool) => tool.name === name);
    if (exact) return exact;
  }
  return candidates.find((tool) => /write|create/i.test(tool.name)) ?? null;
}

/** Ghost's plan tool for Pi (crates/ghost-drivers/src/pi/ghost-control.ts) and the plan it is given. */
export const PLAN_TOOL = "ghost_submit_plan";
export const PLAN = "1. Write aura-plan.txt holding hi.";

/** Whether the request offers a tool named `name`. */
export function offers(tools, name) {
  return Array.isArray(tools) && tools.some((tool) => functionOf(tool)?.name === name);
}

/** The last whole number in `text`, or null. */
export function lastNumber(text) {
  const numbers = text.match(/\d+/g);
  return numbers ? numbers[numbers.length - 1] : null;
}

/**
 * What the script answers a chat request with: `{ rule, text }`, `{ rule, tool: { name, args } }`
 * or `{ rule, count: true }`.
 */
export function decide(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const last = messages[messages.length - 1];
  if (last?.role === "tool" || last?.role === "function")
    return { rule: "tool-result", text: "done" };
  const users = messages.filter((message) => message?.role === "user");
  const prompt = users.length ? textOf(users[users.length - 1].content) : "";
  const tool = writeTool(body?.tools);
  const write = (rule, path, content) =>
    tool
      ? {
          rule,
          tool: { name: tool.name, args: { [tool.pathKey]: path, [tool.contentKey]: content } },
        }
      : { rule: `${rule}-no-tool`, text: "ok" };
  if (prompt.includes("Reply with exactly: ok")) return { rule: "basic", text: "ok" };
  if (prompt.includes("Plan aura-plan.txt")) {
    return offers(body?.tools, PLAN_TOOL)
      ? { rule: "plan", tool: { name: PLAN_TOOL, args: { plan: PLAN } } }
      : { rule: "plan-no-tool", text: "ok" };
  }
  if (prompt.includes("aura-auto.txt")) return write("full-auto", "aura-auto.txt", "hi");
  if (prompt.includes("aura-perm.txt") || prompt.includes("Create it now")) {
    return write("permission", "aura-perm.txt", "");
  }
  if (prompt.includes("Count from 1 to 300")) return { rule: "interrupt", count: true };
  if (prompt.includes("What was the last number you wrote")) {
    const answers = messages.filter((message) => message?.role === "assistant");
    for (let index = answers.length - 1; index >= 0; index -= 1) {
      const number = lastNumber(textOf(answers[index].content));
      if (number) return { rule: "after-interrupt", text: number };
    }
    return { rule: "after-interrupt-none", text: "I wrote no number." };
  }
  if (prompt.includes("Which files did you create")) {
    return { rule: "resume", text: "aura-perm.txt and aura-auto.txt" };
  }
  return { rule: "default", text: "ok" };
}

function tokens(text) {
  return Math.max(1, Math.ceil(text.length / 4));
}

function usageOf(body, answer) {
  const prompt = tokens(JSON.stringify(body?.messages ?? []));
  const completion = tokens(answer);
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: prompt + completion,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let serial = 0;

async function streamAnswer(response, body, decision) {
  serial += 1;
  const id = `chatcmpl-ghost-${serial}`;
  const created = Math.floor(Date.now() / 1000);
  const model = typeof body?.model === "string" ? body.model : MODEL;
  let open = true;
  response.on("close", () => {
    open = false;
  });
  const send = (delta, finish = null) => {
    if (!open) return;
    const chunk = {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    };
    response.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  send({ role: "assistant", content: "" });
  let answer = "";
  let finish = "stop";
  if (decision.tool) {
    const args = JSON.stringify(decision.tool.args);
    answer = args;
    finish = "tool_calls";
    send({
      tool_calls: [
        {
          index: 0,
          id: `call_ghost_${serial}`,
          type: "function",
          function: { name: decision.tool.name, arguments: "" },
        },
      ],
    });
    send({ tool_calls: [{ index: 0, function: { arguments: args } }] });
  } else if (decision.count) {
    for (let number = 1; number <= 300 && open; number += 1) {
      const piece = `${number}\n`;
      answer += piece;
      send({ content: piece });
      await sleep(COUNT_GAP_MS);
    }
  } else {
    answer = decision.text;
    send({ content: decision.text });
  }
  if (!open) return;
  send({}, finish);
  const usage = {
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [],
    usage: usageOf(body, answer),
  };
  response.write(`data: ${JSON.stringify(usage)}\n\n`);
  response.end("data: [DONE]\n\n");
}

function wholeAnswer(response, body, decision) {
  serial += 1;
  const message = { role: "assistant", content: null };
  let answer = "";
  let finish = "stop";
  if (decision.tool) {
    answer = JSON.stringify(decision.tool.args);
    finish = "tool_calls";
    message.tool_calls = [
      {
        id: `call_ghost_${serial}`,
        type: "function",
        function: { name: decision.tool.name, arguments: answer },
      },
    ];
  } else if (decision.count) {
    answer = Array.from({ length: 300 }, (_, index) => `${index + 1}\n`).join("");
    message.content = answer;
  } else {
    answer = decision.text;
    message.content = answer;
  }
  json(response, 200, {
    id: `chatcmpl-ghost-${serial}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: typeof body?.model === "string" ? body.model : MODEL,
    choices: [{ index: 0, message, finish_reason: finish }],
    usage: usageOf(body, answer),
  });
}

function json(response, status, value) {
  const text = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
  });
  response.end(text);
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** Starts the endpoint. `log` receives one record per request. Resolves with the server. */
export function start({ port = 0, host = "127.0.0.1", log = () => {} } = {}) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://fake").pathname.replace(/\/+$/, "");
    try {
      if (request.method === "GET" && /\/models$/.test(path)) {
        log({ method: "GET", path, rule: "models" });
        json(response, 200, {
          object: "list",
          data: [
            { id: MODEL, object: "model", created: 0, owned_by: "ghost", context_length: 200000 },
          ],
        });
        return;
      }
      if (request.method === "POST" && /\/chat\/completions$/.test(path)) {
        const raw = await readBody(request);
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          log({ method: "POST", path, rule: "bad-json" });
          json(response, 400, {
            error: { message: "the body is not JSON", type: "invalid_request_error" },
          });
          return;
        }
        const decision = decide(body);
        const messages = Array.isArray(body.messages) ? body.messages : [];
        const users = messages.filter((message) => message?.role === "user");
        log({
          method: "POST",
          path,
          rule: decision.rule,
          model: body.model,
          stream: body.stream === true,
          messages: messages.length,
          roles: messages.map((message) => message?.role).join(","),
          tools: Array.isArray(body.tools) ? body.tools.map((tool) => functionOf(tool)?.name) : [],
          keys: Object.keys(body).sort(),
          prompt: users.length ? textOf(users[users.length - 1].content).slice(0, 300) : "",
        });
        if (body.stream === true) await streamAnswer(response, body, decision);
        else wholeAnswer(response, body, decision);
        return;
      }
      const raw = request.method === "POST" ? await readBody(request) : "";
      log({ method: request.method, path, rule: "not-found", body: raw.slice(0, 500) });
      json(response, 404, {
        error: { message: `the fake model has no ${request.method} ${path}`, type: "not_found" },
      });
    } catch (error) {
      log({ method: request.method, path, rule: "error", error: String(error) });
      if (!response.headersSent)
        json(response, 500, { error: { message: String(error), type: "server_error" } });
      else response.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const port = Number(option(args, "--port") ?? 8765);
  const file = option(args, "--log");
  const log = (record) => {
    const line = JSON.stringify({ at: new Date().toISOString(), ...record });
    if (file) appendFileSync(file, `${line}\n`);
    else console.log(line);
  };
  const server = await start({ port, log });
  console.error(
    `fake model listening on http://127.0.0.1:${server.address().port}/v1 (model ${MODEL})`,
  );
  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
