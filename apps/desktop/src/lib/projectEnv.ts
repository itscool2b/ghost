import { commands, type ProjectEnvInput, type ProjectEnvironment } from "../bindings";
import { settle } from "./ipc";

/**
 * A project's variables (docs/project-environment.md; owner, 5 December 2026: "open up the
 * dashboard, add an env variable and live, it will give it to it"). The core seals every value
 * and never returns a secret's; it checks every name too. The checks here only answer sooner.
 */
export interface ProjectEnvApi {
  read(projectId: string): Promise<ProjectEnvironment>;
  set(projectId: string, entries: ProjectEnvInput[]): Promise<ProjectEnvironment>;
  remove(projectId: string, name: string): Promise<ProjectEnvironment>;
}

export const projectEnvApi: ProjectEnvApi = {
  read: (projectId) => settle(commands.projectEnv(projectId)),
  set: (projectId, entries) => settle(commands.projectEnvSet(projectId, entries)),
  remove: (projectId, name) => settle(commands.projectEnvRemove(projectId, name)),
};

/** A secret shorter than this is kept, but a chat cannot hide it: it would hide ordinary words. */
export const SHORT_SECRET = 6;

const SECRET_WORDS = ["KEY", "TOKEN", "SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "PRIVATE"];
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whether a name reads as a secret's, so the Secret switch starts on for it. */
export function looksSecret(name: string): boolean {
  const upper = name.toUpperCase();
  return SECRET_WORDS.some((word) => upper.includes(word));
}

/** What is wrong with a name's shape, or `null`. The core refuses reserved names besides. */
export function nameProblem(name: string): string | null {
  if (name === "") return null;
  if (name.length > 128) return "A name has at most 128 characters.";
  if (/^[0-9]/.test(name)) return "A name begins with a letter or an underscore.";
  if (!NAME.test(name)) return "Use letters, digits and underscores only.";
  return null;
}

/** One variable read from pasted `.env` text. */
export interface DotenvEntry {
  readonly name: string;
  readonly value: string;
}

/** What pasted `.env` text holds: its variables (the last of a repeated name wins), and the lines
 * that held none. */
export interface Dotenv {
  readonly entries: DotenvEntry[];
  readonly skipped: number[];
}

/**
 * Reads `.env` text as dotenv does: `NAME=value` lines, an optional `export `, `#` comments, single
 * quotes taken as they are, double quotes with `\n`, `\t`, `\"` and `\\`, which may run over lines,
 * and an unquoted value's ` #` comment cut off.
 */
export function parseDotenv(text: string): Dotenv {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const found = new Map<string, string>();
  const skipped: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? "").trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s?(.*)$/.exec(line);
    if (!match) {
      skipped.push(index + 1);
      continue;
    }
    const name = match[1] ?? "";
    let rest = match[2] ?? "";
    let value: string;
    if (rest.startsWith('"')) {
      // A double-quoted value may go on over the next lines until its closing quote.
      let body = rest.slice(1);
      let end = closingQuote(body);
      while (end < 0 && index + 1 < lines.length) {
        index += 1;
        body += `\n${lines[index] ?? ""}`;
        end = closingQuote(body);
      }
      if (end < 0) {
        skipped.push(index + 1);
        continue;
      }
      value = body
        .slice(0, end)
        .replace(/\\(.)/g, (_, char: string) =>
          char === "n" ? "\n" : char === "t" ? "\t" : char === "r" ? "\r" : char,
        );
    } else if (rest.startsWith("'")) {
      const end = rest.indexOf("'", 1);
      if (end < 0) {
        skipped.push(index + 1);
        continue;
      }
      value = rest.slice(1, end);
    } else {
      const comment = rest.search(/\s#/);
      if (comment >= 0) rest = rest.slice(0, comment);
      value = rest.trim();
    }
    found.delete(name);
    found.set(name, value);
  }
  return {
    entries: [...found].map(([name, value]) => ({ name, value })),
    skipped,
  };
}

/** Where an unescaped `"` closes `body`, or -1. */
function closingQuote(body: string): number {
  for (let at = 0; at < body.length; at += 1) {
    if (body[at] === "\\") at += 1;
    else if (body[at] === '"') return at;
  }
  return -1;
}

/**
 * The cap on a project's variables, said once it is near: nothing while there is room for more
 * than eight (a constant "3 of 48" read like a list cut short), then how many more fit, then full.
 */
export function envRoom(count: number, max: number): string | null {
  const left = max - count;
  if (left > 8) return null;
  const holds = `a project holds up to ${max} ${max === 1 ? "variable" : "variables"}`;
  return left <= 0
    ? `Full: ${holds}. Delete one to add another.`
    : `Room for ${left} more: ${holds}.`;
}
