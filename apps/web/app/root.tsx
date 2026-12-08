import type { ReactNode } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteError,
} from "react-router";
// Geist and Geist Mono, the site's only faces, come with Graphite.
import "@ghost/ui/graphite.css";
import "./styles/index.css";
import { BOOT_SCRIPT, Enhancements } from "./enhance";
import { ErrorPage, FAILED_META, MISSING_META } from "./error-page";
import { SiteFooter } from "./footer";
import { SiteHeader } from "./header";

export function Layout({ children }: { children: ReactNode }) {
  const path = useLocation().pathname;
  // The remote page is a tool that fills the screen: it has no site header or footer, and it
  // wears the paired computer's own theme and appearance.
  const tool = path === "/remote" || path.startsWith("/remote/");
  return (
    // The site is always dark (owner, 25 November 2026, and again on 26 November: "actually make it
    // dark mode"): pinned on the root, so the shared tokens do not turn light under a light system,
    // with no switch and nothing stored.
    <html
      lang="en"
      className="g-root"
      data-theme={tool ? undefined : "dark"}
      // The hashed boot script marks the root as scripted before React arrives.
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content={tool ? "dark light" : "dark"} />
        {/* The browser's own bars take the page's colour. */}
        {tool ? (
          <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        ) : null}
        <meta
          name="theme-color"
          content={tool ? "#0a0a0a" : "#000000"}
          media={tool ? "(prefers-color-scheme: dark)" : undefined}
        />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />
        {/* Google shows a site's icon in results from a raster that is a multiple of 48px, or an SVG. */}
        <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.json" />
        {/* Link previews: the opening of the home page in miniature (public/og.jpg, made by
            scripts/product-images.mjs); each page adds its own title, line and address (meta.ts). */}
        <meta property="og:site_name" content="Ghost ADE" />
        <meta property="og:type" content="website" />
        <meta property="og:locale" content="en_US" />
        <meta property="og:image" content="https://onghost.dev/og.jpg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta
          property="og:image:alt"
          content="Every coding agent, in one window: Ghost's window, a coding agent's chat beside the sidebar."
        />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="https://onghost.dev/og.jpg" />
        <meta
          name="twitter:image:alt"
          content="Every coding agent, in one window: Ghost's window, a coding agent's chat beside the sidebar."
        />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed, hashed boot script. */}
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        <Meta />
        <Links />
      </head>
      {/* Every public page has the site's top bar and its foot (header.tsx, footer.tsx). */}
      <body className={tool ? undefined : "site"}>
        <a href="#main" className="skip">
          Skip to content
        </a>
        {tool ? null : <SiteHeader />}
        {children}
        {tool ? null : <SiteFooter />}
        <Enhancements />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

/** Whether the router found nothing at the address. */
const missing = (error: unknown) => isRouteErrorResponse(error) && error.status === 404;

/** Nothing of its own for a page; for an error, what the error page says (error-page.tsx). */
export const meta = ({ error }: { error?: unknown }) =>
  error === undefined ? [] : missing(error) ? MISSING_META : FAILED_META;

export function ErrorBoundary() {
  return <ErrorPage missing={missing(useRouteError())} />;
}
