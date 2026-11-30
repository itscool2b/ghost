// What's new (src/components/whatsNew): the changelog's lines as the card shows them, read when the
// app is built and written into src/lib/whatsNewData.ts as that module loads (vite.config.ts).
// Every pull request that changes the app adds its line to CHANGELOG.md in the same pull request
// (docs/developing-in-ghost.md, "Changelog"), so a build carries every change it has, and the card
// shows the ones the person has not seen yet (src/lib/whatsNew.ts).
//
// The data replaces a real module, as the website's changelog does (apps/web/scripts/changelog.ts),
// so the module's stand-in keeps its types and an empty list wherever this plugin does not run.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { entries } from "../../../.github/scripts/release-notes.mjs";

const CHANGELOG = fileURLToPath(new URL("../../../CHANGELOG.md", import.meta.url));
const DATA = "/src/lib/whatsNewData.ts";

/**
 * How many of the newest changes the app carries the words of. The card shows a dozen at most;
 * every change's number is carried, so a copy knows what it has however long the changelog grows.
 */
export const WORDED = 120;

/**
 * A line's opening statement and what follows it. The statement ends at the first full stop or
 * colon followed by a space, the rule the release notes use (.github/scripts/release-notes.mjs),
 * so the card leads with the same words the Update panel and the download page show.
 */
export function split(words) {
  const end = /[.:](?=\s|$)/u.exec(words);
  if (!end) return { head: words, rest: "" };
  return { head: words.slice(0, end.index + 1), rest: words.slice(end.index + 1).trim() };
}

/** The card's data: the newest changes with their words, newest first, and every change's number. */
export function whatsNewData(changelog, worded = WORDED) {
  const found = entries(changelog);
  return {
    changes: found
      .slice(0, worded)
      .map(({ number, day, words }) => ({ pull: number, day, ...split(words) })),
    known: [...new Set(found.map((entry) => entry.number))].sort((a, b) => a - b),
  };
}

/** Fills src/lib/whatsNewData.ts as it loads, and reloads it in development when the file changes. */
export function whatsNewPlugin() {
  return {
    name: "ghost-whats-new",
    enforce: "pre",
    transform(_code, id) {
      const path = (id.split("?")[0] ?? "").replaceAll("\\", "/");
      if (!path.endsWith(DATA)) return null;
      this.addWatchFile(CHANGELOG);
      const data = whatsNewData(readFileSync(CHANGELOG, "utf8"));
      if (data.known.length === 0) throw new Error(`No changes could be read from ${CHANGELOG}.`);
      return { code: `export default ${JSON.stringify(data)};`, map: null };
    },
  };
}
