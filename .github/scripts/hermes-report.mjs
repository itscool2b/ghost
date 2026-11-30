// The Hermes watch's two reports (.github/workflows/hermes.yml, docs/hermes.md).
//
//   node .github/scripts/hermes-report.mjs collect --evidence <folder> --os <name> --channel <name>
//        --outcomes "<step>=<outcome>,..."
//   node .github/scripts/hermes-report.mjs issue --results <folder> --out <folder> [--run <url>]
//
// `collect` runs in the job that ran Hermes. From that job's evidence (the command checks, the
// contract comparison, the probe's and the smoke run's lines, each step's outcome) it writes
// result.json and result.md: what drifted, as short stable signals and as text.
//
// `issue` runs in a separate job that holds the right to write issues and runs nothing from
// Hermes. It reads every result and writes title.txt, body.md, fingerprint.txt and state.txt
// (`drift` or `green`). Everything a result holds is treated as untrusted text there: it only ever
// appears inside a code block, cut to a limit, and the title keeps version characters only. The
// fingerprint names the set of signals, so the same drift on the next day's build adds nothing to
// the issue, and a changed drift adds one comment.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const RESULT_LIMIT = 12_000;
const BODY_LIMIT = 55_000;

function read(path) {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** `FAIL  <step>: <text>` lines of a probe or smoke run, as `[step, text]`. */
export function failures(text) {
  const found = [];
  for (const line of text.split("\n")) {
    const match = /^FAIL {2}([^:]+): (.*)$/.exec(line.trimEnd());
    if (match) found.push([match[1].trim(), match[2]]);
  }
  return found;
}

/** `gone` and `new` lines of a contract comparison, as `[kind, fact]`. */
export function contractChanges(text) {
  const found = [];
  for (const line of text.split("\n")) {
    const match = /^ {2}(gone|new) {2,3}(.+)$/.exec(line.trimEnd());
    if (match) found.push([match[1], match[2].trim()]);
  }
  return found;
}

/** One job's result from its evidence. */
export function collect({ evidence, os, channel, outcomes }) {
  const signals = [];
  const lines = [];
  const version = read(join(evidence, "version.txt")).trim().split("\n")[0] ?? "";
  const failedSteps = Object.entries(outcomes).filter(
    ([, outcome]) => outcome === "failure" || outcome === "cancelled",
  );
  let commands = null;
  try {
    commands = JSON.parse(read(join(evidence, "commands", "commands.json")));
  } catch {
    commands = null;
  }
  for (const check of commands?.checks ?? []) {
    if (check.ok) continue;
    const drifted = check.kind === "used";
    if (drifted) signals.push(`command:${check.id}`);
    lines.push(
      `${drifted ? "DRIFT" : "miss "} command ${check.id} (${check.kind}): ${check.command}\n      ${check.problem}`,
    );
  }
  const contract = read(join(evidence, "contract.txt"));
  for (const [kind, fact] of contractChanges(contract)) {
    signals.push(`contract:${kind}:${fact}`);
    lines.push(`DRIFT contract ${kind}: ${fact}`);
  }
  for (const [name, file] of [
    ["probe", "probe.txt"],
    ["smoke", "smoke.txt"],
  ]) {
    for (const [step, text] of failures(read(join(evidence, file)))) {
      signals.push(`${name}:${step}`);
      lines.push(`DRIFT ${name} ${step}: ${text}`);
    }
  }
  // A step that failed without a line of its own above (the install, a crash) still counts.
  const explained = new Set(signals.map((signal) => signal.split(":")[0]));
  for (const [step] of failedSteps) {
    const covered =
      (step === "commands" && explained.has("command")) ||
      (step === "contract" && explained.has("contract")) ||
      (step === "probe" && explained.has("probe")) ||
      (step === "smoke" && explained.has("smoke"));
    if (covered) continue;
    signals.push(`step:${step}`);
    lines.push(`DRIFT step ${step} failed with no finding of its own: read its log`);
  }
  const unique = [...new Set(signals)].sort();
  const result = { os, channel, version, drift: unique.length > 0, signals: unique, outcomes };
  const text = [
    `${os}, ${channel} channel, ${version || "version unknown"}: ${unique.length === 0 ? "no drift" : `${unique.length} drifted`}`,
    // A step that fails twice the same way says so once.
    ...new Set(lines),
    "",
  ].join("\n");
  return { result, text };
}

/** Text safe inside a fenced block: no control characters, cut to `limit`. */
export function plain(text, limit) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is removed
  const clean = String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
  return clean.length > limit ? `${clean.slice(0, limit)}\n… (cut)` : clean;
}

/** A fence longer than any run of tildes in `text`. */
export function fence(text) {
  const longest = Math.max(2, ...(text.match(/~+/g) ?? []).map((run) => run.length));
  return "~".repeat(longest + 1);
}

/** The version characters of `text`, for a title. */
export function versionWord(text) {
  const match = /\d+\.\d+\.\d+[0-9A-Za-z.+-]*/.exec(String(text));
  return match ? match[0].slice(0, 60) : "an unknown version";
}

/** The issue's parts from every job's result. */
export function issue(results, run) {
  const drifted = results.filter((entry) => entry.result?.drift);
  const signals = [
    ...new Set(drifted.flatMap((entry) => entry.result.signals ?? []).map(String)),
  ].sort();
  const fingerprint = createHash("sha256").update(signals.join("\n")).digest("hex").slice(0, 16);
  const versions = [...new Set(results.map((entry) => versionWord(entry.result?.version)))];
  const state = drifted.length > 0 ? "drift" : "green";
  const title =
    state === "drift"
      ? `Hermes watch: drift on ${versionWord(drifted[0].result.version)}`
      : `Hermes watch: green on ${versions.join(", ")}`;
  const parts = [
    state === "drift"
      ? "The daily Hermes watch found Hermes behaving differently from what Ghost expects. What follows is the watch's own output, shown as text."
      : "The daily Hermes watch is green again.",
    "",
  ];
  for (const entry of results) {
    const text = plain(entry.text ?? "", RESULT_LIMIT);
    const mark = fence(text);
    parts.push(mark, text.trimEnd(), mark, "");
  }
  if (state === "drift") {
    parts.push(
      "What to do is in `docs/hermes.md` (\"When the watch goes red\"): the run's artifacts hold the protocol logs, each command's output and the new contract.",
      "",
    );
  }
  if (run) parts.push(`Run: ${run}`, "");
  parts.push(`<!-- hermes-watch:${fingerprint} -->`);
  let body = parts.join("\n");
  if (body.length > BODY_LIMIT)
    body = `${body.slice(0, BODY_LIMIT)}\n… (cut)\n<!-- hermes-watch:${fingerprint} -->`;
  return { state, title, body, fingerprint };
}

function options(argv) {
  const values = {};
  for (let index = 0; index + 1 < argv.length; index += 1) {
    if (!argv[index].startsWith("--")) continue;
    values[argv[index].slice(2)] = argv[index + 1];
    index += 1;
  }
  return values;
}

function main(argv) {
  const [command, ...rest] = argv;
  const args = options(rest);
  if (command === "collect" && args.evidence && args.os && args.channel) {
    const outcomes = Object.fromEntries(
      (args.outcomes ?? "")
        .split(",")
        .map((pair) => pair.split("="))
        .filter(([step, outcome]) => step && outcome),
    );
    const { result, text } = collect({
      evidence: args.evidence,
      os: args.os,
      channel: args.channel,
      outcomes,
    });
    writeFileSync(join(args.evidence, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    writeFileSync(join(args.evidence, "result.md"), text);
    console.log(text);
    return result.drift ? 1 : 0;
  }
  if (command === "issue" && args.results && args.out) {
    const results = [];
    // One folder per job; a lone job's files arrive in the folder itself.
    const folders = readdirSync(args.results, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ name: entry.name, folder: join(args.results, entry.name) }));
    if (existsSync(join(args.results, "result.json")))
      folders.push({ name: "watch", folder: args.results });
    for (const entry of folders) {
      const folder = entry.folder;
      let result = null;
      try {
        result = JSON.parse(read(join(folder, "result.json")));
      } catch {
        result = null;
      }
      if (!result || typeof result !== "object") {
        // A job that left no result did not finish: that is a finding too.
        result = {
          os: entry.name,
          channel: "",
          version: "",
          drift: true,
          signals: [`step:no-result:${entry.name}`],
        };
      }
      results.push({
        result,
        text: read(join(folder, "result.md")) || `${entry.name}: the job left no result`,
      });
    }
    if (results.length === 0) {
      console.error(`no results under ${args.results}`);
      return 2;
    }
    // The released Hermes first: it names the issue when both channels drifted.
    const order = (entry) =>
      `${entry.result.channel === "stable" ? 0 : 1}${entry.result.os}${entry.result.channel}`;
    results.sort((a, b) => order(a).localeCompare(order(b)));
    const made = issue(results, args.run);
    mkdirSync(args.out, { recursive: true });
    writeFileSync(join(args.out, "title.txt"), made.title);
    writeFileSync(join(args.out, "body.md"), made.body);
    writeFileSync(join(args.out, "fingerprint.txt"), made.fingerprint);
    writeFileSync(join(args.out, "state.txt"), made.state);
    console.log(`${made.state}: ${made.title} (${made.fingerprint})`);
    return 0;
  }
  console.error(
    "usage: hermes-report.mjs collect --evidence <folder> --os <name> --channel <name> --outcomes <list>\n       hermes-report.mjs issue --results <folder> --out <folder> [--run <url>]",
  );
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main(process.argv.slice(2));
}
