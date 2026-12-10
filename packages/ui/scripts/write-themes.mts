/**
 * Writes what is generated from themes.ts: `node packages/ui/scripts/write-themes.mts`.
 * src/graphite/themes.css holds every theme's palette, and the desktop's theme_colors.rs the
 * colours its native window takes from each.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nativeColorsRust, themesCss } from "../src/graphite/themes.ts";
import { GRAPHITE_THEMES } from "../src/graphite/tokens.ts";

for (const [path, text] of [
  ["../src/graphite/themes.css", themesCss()],
  ["../../../apps/desktop/src-tauri/src/theme_colors.rs", nativeColorsRust(GRAPHITE_THEMES)],
] as const) {
  const target = fileURLToPath(new URL(path, import.meta.url));
  writeFileSync(target, text);
  console.log(`Wrote ${target}`);
}
