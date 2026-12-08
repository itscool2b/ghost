/**
 * The browser engines the checks run in. Both by default; `CHECK_ENGINES` (a comma-separated
 * list of chromium and webkit) narrows them, so CI runs each check's Chromium half on Linux and
 * its WebKit half on macOS, each on a machine of its own (8 December 2026). A name it does not
 * know is refused, so a typo cannot quietly check nothing.
 */
const KNOWN = ["chromium", "webkit"];

/** The engines named by `CHECK_ENGINES`, or both, as a list of names. */
export function engineNames(env = process.env) {
  const given = env.CHECK_ENGINES?.trim();
  if (!given) return [...KNOWN];
  const names = given.split(",").map((name) => name.trim());
  for (const name of names)
    if (!KNOWN.includes(name))
      throw new Error(`CHECK_ENGINES names chromium and webkit only, not "${name}"`);
  return KNOWN.filter((name) => names.includes(name));
}

/** The same as one comma-separated string, the form an `--engines` option takes. */
export function engineList(env = process.env) {
  return engineNames(env).join(",");
}

/** `Object.entries(launchers)` for the engines this run checks, in a stable order. */
export function checkEngines(launchers, env = process.env) {
  const names = engineNames(env);
  return Object.entries(launchers).filter(([name]) => names.includes(name));
}
