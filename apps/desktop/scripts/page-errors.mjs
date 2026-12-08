/** WebKit's report of a module import cancelled by navigation, with or without its type. */
const CANCELLED_IMPORT = /^(?:TypeError: )?Importing a module script failed\.$/u;

/**
 * A browser check's uncaught page errors, less one the check itself causes. Going to the next page
 * while the last one still loads a lazily imported module cancels that request, and WebKit reports
 * "Importing a module script failed" on the page being left, just before the next one commits
 * (Chromium reports nothing). On a server no other engine had warmed, WebKit met it in a third of
 * the checks on GitHub's Macs (8 December 2026). Only that error, and only between the start of a
 * navigation and its commit, is left out: a module that fails to load on a page in use still counts.
 *
 * @param {import("playwright").Page} page
 * @param {string[]} errors receives each counted error's message
 * @param {(message: string) => boolean} [ignore] a check's own errors to leave out
 */
export function collectPageErrors(page, errors, ignore = () => false) {
  let leaving = false;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = true;
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) leaving = false;
  });
  page.on("pageerror", (error) => {
    if (leaving && CANCELLED_IMPORT.test(error.message)) return;
    if (!ignore(error.message)) errors.push(error.message);
  });
}
