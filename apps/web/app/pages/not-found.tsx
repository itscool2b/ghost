import { ErrorPage, MISSING_META } from "../error-page";

export const meta = () => MISSING_META;

/**
 * The page for a page that is not there, prerendered at /404 so the Worker can answer every
 * address the site does not have with it, and status 404 (apps/web-worker/src/lib.rs).
 */
export default function NotFound() {
  return <ErrorPage missing />;
}
