import { Break } from "./home/Paper";
import { BoilWing } from "./ui";

/** A page that is not there, in the tab and to search engines. */
export const MISSING_META = [
  { title: "Page not found · Ghost" },
  { name: "robots", content: "noindex" },
];

/** A page that failed in the browser. */
export const FAILED_META = [
  { title: "Something went wrong · Ghost" },
  { name: "robots", content: "noindex" },
];

/**
 * What a page that is not there shows, and a page that failed: the wing drawn by hand and
 * boiling, what happened in two tones, and the way on. The Worker answers every page it does not have with the
 * prerendered /404 (pages/not-found.tsx) and status 404; the root's error boundary shows the same
 * page, so the one served for /anything hydrates as what the router finds there.
 */
export function ErrorPage({ missing }: { missing: boolean }) {
  return (
    <main id="main" className="page error-page">
      <div className="wrap center-head">
        <div className="error-illustration">
          <Break />
          <div className="sculpture" data-model="error">
            <BoilWing id="boil-error" />
          </div>
        </div>
        <h1 className="title">
          {missing ? "This page does not exist." : "This page could not load."}{" "}
          <span className="title-line">
            {missing ? "It may have moved." : "Your local workspace is unaffected."}
          </span>
        </h1>
        <div className="error-actions">
          <a className="btn btn-primary btn-lg" href="/">
            Go home
          </a>
          <a className="btn btn-quiet btn-lg" href="/download">
            Download Ghost
          </a>
        </div>
      </div>
    </main>
  );
}
