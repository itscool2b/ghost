/**
 * Noticing that a sign-in worked while its command is still running.
 *
 * An agent's sign-in opens the browser and then waits: Claude Code sits at "Paste code here if
 * prompted" long after the browser has finished, so a sheet that only watched for the command to
 * end looked stuck while the person was in fact signed in (owner, 1 December 2026: "i clicked
 * authorize logged in, but the UI was hanging cuz it expected a code. but i clicked x and it
 * signed in"). The agent's own status command is the authority here; what its sign-in prints is
 * only a reason to ask it again.
 */

/** The agent's own status check: signed in, signed out, or `null` when it cannot tell. */
export type SignedIn = () => Promise<boolean | null>;

/** The first look is at once: it is what the sign-in started from. */
export const SIGN_IN_POLL_MS = 2000;

const SAID = [
  /\blog(?:ged)?[ -]?in (?:was )?successful/iu,
  /\bsuccessfully (?:logged|signed) in\b/iu,
  /\b(?:logged|signed) in as\b/iu,
  /\byou(?:'re| are) (?:now )?(?:logged|signed) in\b/iu,
  /\bauthentication (?:complete|successful|succeeded)\b/iu,
  /\bsign[ -]?in (?:complete|successful|succeeded)\b/iu,
];

/** Whether a sign-in command's screen says it worked. */
export function saysSignedIn(lines: readonly string[]): boolean {
  return lines.some(
    (line) => !/\bnot (?:logged|signed) in\b/iu.test(line) && SAID.some((said) => said.test(line)),
  );
}

/**
 * Asks the status check now and then while the sign-in runs, and calls `done` once when it
 * turns to signed in. Returns the function that stops it.
 *
 * A check that already said "signed in" before the sign-in began proves nothing by saying it
 * again (expired credentials still count as present), so then the sign-in's own words are needed
 * as well.
 */
export function watchSignIn(options: {
  readonly signedIn: SignedIn;
  /** The sign-in's screen as text, read when the status check says "signed in". */
  readonly screen: () => readonly string[];
  readonly done: () => void;
  readonly every?: number;
}): () => void {
  const every = options.every ?? SIGN_IN_POLL_MS;
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let before: boolean | null | undefined;
  const look = async () => {
    let now: boolean | null = null;
    try {
      now = await options.signedIn();
    } catch {
      now = null;
    }
    if (!live) return;
    if (before === undefined) before = now;
    else if (now === true && (before !== true || saysSignedIn(options.screen()))) {
      live = false;
      options.done();
      return;
    }
    timer = setTimeout(() => void look(), every);
  };
  void look();
  return () => {
    live = false;
    if (timer !== undefined) clearTimeout(timer);
  };
}
