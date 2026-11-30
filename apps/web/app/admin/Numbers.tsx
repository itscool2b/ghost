import { type FormEvent, useState } from "react";
import { type AdminError, admin, type Stats } from "./api";
import {
  Columns,
  count,
  countryName,
  Ranking,
  StatTile,
  shortDay,
  size,
  sum,
  systemName,
} from "./charts";

const SPANS = [7, 30, 90] as const;
type Span = (typeof SPANS)[number];

/**
 * The site's numbers (owner, 30 November 2026: "statistics about absolutely everything like how
 * many downloads, page visits"): downloads, copies of Ghost that ran and new copies from the site's
 * own counts; page views, visitors and countries from Cloudflare's traffic totals once a read-only
 * token is given; stars and each release's downloads from GitHub. One span, chosen above
 * everything, scopes every tile and chart.
 */
export function Numbers({
  stats,
  onReload,
}: {
  readonly stats: Stats;
  readonly onReload: () => Promise<void>;
}) {
  const [span, setSpan] = useState<Span>(30);
  const [reloading, setReloading] = useState(false);
  const slice = (values: readonly number[]) => values.slice(-span);
  const before = (values: readonly number[]) =>
    values.length >= span * 2 ? sum(values.slice(-span * 2, -span)) : null;
  const days = stats.days.slice(-span);
  const site = stats.site;
  const traffic = stats.traffic;
  const average = (values: readonly number[]) =>
    Math.round(sum(values) / Math.max(1, values.length));
  return (
    <div className="numbers">
      <div className="numbers-bar">
        <div className="segmented" role="radiogroup" aria-label="Span">
          {SPANS.map((choice) => (
            // biome-ignore lint/a11y/useSemanticElements: a pill row of three spans.
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={span === choice}
              className="segmented-option"
              onClick={() => setSpan(choice)}
            >
              {choice} days
            </button>
          ))}
        </div>
        <p className="note numbers-span">
          {shortDay(days[0] ?? "")} to {shortDay(days.at(-1) ?? "")}, US Eastern days
        </p>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          disabled={reloading}
          onClick={() => {
            setReloading(true);
            void onReload().finally(() => setReloading(false));
          }}
        >
          {reloading ? "Reading…" : "Read again"}
        </button>
      </div>

      <div className="stats" aria-busy={reloading}>
        <StatTile
          label="Downloads"
          value={site ? sum(slice(site.download)) : 0}
          previous={site ? before(site.download) : null}
        />
        <StatTile
          label="New copies"
          value={site ? sum(slice(site.installed)) : 0}
          previous={site ? before(site.installed) : null}
        />
        <StatTile
          label="Copies that ran, a day"
          value={site ? average(slice(site.ran)) : 0}
          note="On average, copies with update checks on"
        />
        {traffic ? (
          <>
            <StatTile
              label="Page views"
              value={sum(slice(traffic.page_views))}
              previous={before(traffic.page_views)}
            />
            <StatTile
              label="Visitors, a day"
              value={average(slice(traffic.visitors))}
              note="On average, as Cloudflare counts them"
            />
          </>
        ) : null}
        {stats.github ? <StatTile label="Stars on GitHub" value={stats.github.stars} /> : null}
      </div>

      {site ? (
        <section className="numbers-section" aria-labelledby="numbers-app">
          <h2 id="numbers-app" className="numbers-heading">
            The app
          </h2>
          <p className="note numbers-lead">
            Downloads through the site's buttons; copies of Ghost that ran on a day and copies
            counting themselves for the first time, from copies with automatic update checks on. All
            time: {count(site.totals.download)} downloads, {count(site.totals.installed)} new
            copies.
          </p>
          <div className="charts">
            <Columns title="Downloads" unit="downloads" days={days} values={slice(site.download)} />
            <Columns title="Copies that ran" unit="copies" days={days} values={slice(site.ran)} />
            <Columns
              title="New copies"
              unit="new copies"
              days={days}
              values={slice(site.installed)}
            />
          </div>
          <div className="rankings">
            <Ranking
              title="Downloads by system, last 30 days"
              shares={site.downloads_by_system}
              name={systemName}
            />
            <Ranking
              title="Copies by system, last 30 days"
              shares={site.copies_by_system}
              name={systemName}
            />
            <Ranking
              title="Copies by version, last 30 days"
              shares={site.copies_by_version}
              name={(version) => `Ghost ${version}`}
            />
          </div>
        </section>
      ) : (
        <p className="note">The site's counts are not reachable from here.</p>
      )}

      <section className="numbers-section" aria-labelledby="numbers-site">
        <h2 id="numbers-site" className="numbers-heading">
          The site
        </h2>
        {traffic ? (
          <>
            <p className="note numbers-lead">
              Cloudflare's own totals for onghost.dev. The site sets no cookie and runs no analytics
              script; these are what Cloudflare counts as it serves the site.{" "}
              {size(sum(slice(traffic.bytes)))} served, {count(sum(slice(traffic.threats)))} threats
              stopped, {count(sum(slice(traffic.requests)))} requests.
            </p>
            <div className="charts">
              <Columns
                title="Page views"
                unit="page views"
                days={days}
                values={slice(traffic.page_views)}
              />
              <Columns
                title="Visitors"
                unit="visitors"
                days={days}
                values={slice(traffic.visitors)}
              />
            </div>
            <div className="rankings">
              <Ranking
                title="Requests by country, last 30 days"
                shares={traffic.countries}
                name={countryName}
              />
            </div>
          </>
        ) : null}
        {stats.trafficError ? (
          <p className="note numbers-error" role="alert">
            {stats.trafficError}
          </p>
        ) : null}
        <Cloudflare connected={stats.cloudflare} onChange={onReload} />
      </section>

      <section className="numbers-section" aria-labelledby="numbers-github">
        <h2 id="numbers-github" className="numbers-heading">
          GitHub
        </h2>
        {stats.github ? (
          <>
            <dl className="data-rows numbers-facts">
              <div className="data-row">
                <dt>Stars</dt>
                <dd>{count(stats.github.stars)}</dd>
              </div>
              <div className="data-row">
                <dt>Forks</dt>
                <dd>{count(stats.github.forks)}</dd>
              </div>
              <div className="data-row">
                <dt>Watching</dt>
                <dd>{count(stats.github.watchers)}</dd>
              </div>
              <div className="data-row">
                <dt>Open issues and pull requests</dt>
                <dd>{count(stats.github.open_issues)}</dd>
              </div>
            </dl>
            <div className="table-wrap">
              <table className="numbers-table">
                <caption>
                  Each release's files downloaded from GitHub (installers, and the packages
                  installed copies update from), and its update manifest read by installed copies
                  while it was the newest.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Release</th>
                    <th scope="col">Published</th>
                    <th scope="col">Files downloaded</th>
                    <th scope="col">Update checks</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.github.releases.map((release) => (
                    <tr key={release.tag}>
                      <th scope="row">{release.tag.replace(/^v/, "Ghost ")}</th>
                      <td>
                        {release.published ? shortDay(release.published.slice(0, 10)) : "Not yet"}
                      </td>
                      <td>{count(release.files)}</td>
                      <td>{count(release.checks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="note numbers-error" role="status">
            {stats.githubError ?? "GitHub's numbers are not here yet."}
          </p>
        )}
      </section>
    </div>
  );
}

/** Gives the site a read-only Cloudflare token, or takes it back. */
function Cloudflare({
  connected,
  onChange,
}: {
  readonly connected: boolean;
  readonly onChange: () => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await admin.cloudflare(token.trim());
      setToken("");
      await onChange();
    } catch (failure) {
      setError((failure as AdminError).message);
    } finally {
      setBusy(false);
    }
  };
  if (connected)
    return (
      <div className="connect">
        <p className="note">
          Page views and visitors are read with a read-only Cloudflare token the site keeps and
          never shows again.
        </p>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await admin.cloudflare(null);
              await onChange();
            } catch (failure) {
              setError((failure as AdminError).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Forget the token
        </button>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  return (
    <form className="connect" onSubmit={submit}>
      <h3 className="chart-title">Page views and visitors</h3>
      <p className="note">
        Cloudflare already counts the site's page views and visitors as it serves it. To show them
        here, make a read-only token at{" "}
        <a className="text-link" href="https://dash.cloudflare.com/profile/api-tokens">
          Cloudflare, API Tokens
        </a>
        : Create Token, Create Custom Token, permission Zone, Analytics, Read, for the zone
        onghost.dev. Paste it here once; the site checks it, keeps it, and never shows it again.
      </p>
      <div className="connect-row">
        <label className="field">
          <span className="field-label">Token</span>
          <input
            className="field-input mono"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || token.trim() === ""}>
          {busy ? "Checking…" : "Connect"}
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
