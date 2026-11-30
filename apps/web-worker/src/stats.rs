//! The numbers on the admin page (owner, 30 November 2026: "statistics about absolutely
//! everything like how many downloads, page visits, et cetera"), read only by a signed-in admin.
//!
//! Three sources, each read where it already is; nothing new is collected about anyone:
//! - **The site's own counts** (`count.rs`): downloads through the site, copies of Ghost that ran
//!   each day, and copies counting themselves for the first time, by system and version.
//! - **Cloudflare's traffic totals** for the site: page views, unique visitors, requests, data
//!   served, threats stopped and countries, by day. Cloudflare counts these for every site it
//!   serves; the site reads them with a read-only token the owner gives the admin page, kept in the
//!   site's database and never shown again. The site sets no cookie and runs no analytics script.
//! - **GitHub's public numbers** for the repository: stars, forks, watchers, open issues, and how
//!   often each release's files were downloaded (installers, and the packages installed copies
//!   update from) and its manifest read (update checks).
//!
//! The functions here shape what the database, Cloudflare and GitHub answer; the Worker (`lib.rs`)
//! asks them.

use serde::{Deserialize, Serialize};

/// How many days the charts cover, today included.
pub const DAYS: usize = 90;
/// The days the breakdowns by system and version cover.
pub const RECENT: usize = 30;
/// The repository whose public numbers are shown.
pub const REPOSITORY: &str = "itscool2b/ghost";
/// The site's zone at Cloudflare.
pub const ZONE: &str = "99e9603f5a9e6ffd580a383a065b29a3";

/// Each day's totals of each event since a day.
pub const DAILY: &str =
    "SELECT day, event, SUM(n) AS n FROM daily WHERE day >= ?1 GROUP BY day, event";
/// Every total since the first count.
pub const ALL_TIME: &str = "SELECT event, SUM(n) AS n FROM daily GROUP BY event";
/// Totals by system since a day.
pub const BY_PLATFORM: &str = "SELECT event, platform AS name, SUM(n) AS n FROM daily WHERE day >= ?1 GROUP BY event, platform";
/// Copies that ran, by version, since a day.
pub const BY_VERSION: &str = "SELECT version AS name, SUM(n) AS n FROM daily WHERE event = 'ran' AND day >= ?1 GROUP BY version";

/// The counted events, as the site keeps them.
pub const EVENTS: [&str; 3] = ["download", "ran", "installed"];

#[derive(Debug, Deserialize)]
pub struct DayRow {
    pub day: String,
    pub event: String,
    pub n: f64,
}

#[derive(Debug, Deserialize)]
pub struct EventRow {
    pub event: String,
    pub n: f64,
}

#[derive(Debug, Deserialize)]
pub struct NamedRow {
    #[serde(default)]
    pub event: Option<String>,
    pub name: String,
    pub n: f64,
}

/// A name and its number, largest first where it is a ranking.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Share {
    pub name: String,
    pub n: u64,
}

/// One series per event, a value a day.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Site {
    pub download: Vec<u64>,
    pub ran: Vec<u64>,
    pub installed: Vec<u64>,
    /// Every count since the first, per event.
    pub totals: Totals,
    /// Downloads and copies that ran in the last thirty days, by system.
    pub downloads_by_system: Vec<Share>,
    pub copies_by_system: Vec<Share>,
    /// Copies that ran in the last thirty days, by version, newest version first.
    pub copies_by_version: Vec<Share>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Totals {
    pub download: u64,
    pub ran: u64,
    pub installed: u64,
}

/// The `DAYS` days the charts cover, oldest first, ending `today` (`YYYY-MM-DD`).
pub fn days(today: &str) -> Vec<String> {
    let Some(end) = crate::legal::Day::parse(today) else {
        return Vec::new();
    };
    let end = day_number(end);
    (0..DAYS as i64)
        .rev()
        .map(|back| day_text(end - back))
        .collect()
}

fn day_number(day: crate::legal::Day) -> i64 {
    let text = day.to_string();
    let year: i64 = text[..4].parse().unwrap_or(2000);
    let month: i64 = text[5..7].parse().unwrap_or(1);
    let date: i64 = text[8..].parse().unwrap_or(1);
    crate::count::days_from_civil(year, month, date)
}

fn day_text(number: i64) -> String {
    let (year, month, date) = crate::count::civil(number);
    format!("{year:04}-{month:02}-{date:02}")
}

fn count(n: f64) -> u64 {
    if n.is_finite() && n > 0.0 {
        n.round() as u64
    } else {
        0
    }
}

/// The site's counts as the admin page shows them.
pub fn site(
    days: &[String],
    daily: &[DayRow],
    all_time: &[EventRow],
    by_platform: &[NamedRow],
    by_version: &[NamedRow],
) -> Site {
    let series = |event: &str| -> Vec<u64> {
        days.iter()
            .map(|day| {
                daily
                    .iter()
                    .filter(|row| row.event == event && &row.day == day)
                    .map(|row| count(row.n))
                    .sum()
            })
            .collect()
    };
    let total = |event: &str| -> u64 {
        all_time
            .iter()
            .filter(|row| row.event == event)
            .map(|row| count(row.n))
            .sum()
    };
    let shares = |event: &str| -> Vec<Share> {
        let mut out: Vec<Share> = by_platform
            .iter()
            .filter(|row| row.event.as_deref() == Some(event))
            .map(|row| Share {
                name: row.name.clone(),
                n: count(row.n),
            })
            .filter(|share| share.n > 0)
            .collect();
        out.sort_by(|a, b| b.n.cmp(&a.n).then_with(|| a.name.cmp(&b.name)));
        out
    };
    let mut copies_by_version: Vec<Share> = by_version
        .iter()
        .map(|row| Share {
            name: row.name.clone(),
            n: count(row.n),
        })
        .filter(|share| share.n > 0)
        .collect();
    copies_by_version.sort_by(|a, b| version_key(&b.name).cmp(&version_key(&a.name)));
    Site {
        download: series("download"),
        ran: series("ran"),
        installed: series("installed"),
        totals: Totals {
            download: total("download"),
            ran: total("ran"),
            installed: total("installed"),
        },
        downloads_by_system: shares("download"),
        copies_by_system: shares("ran"),
        copies_by_version,
    }
}

/// A version's three numbers, for ordering; anything else sorts last.
fn version_key(version: &str) -> (u32, u32, u32) {
    let mut parts = version
        .split('.')
        .map(|part| part.parse::<u32>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

// ------------------------------------------------------------------------------------- traffic

/// The query for Cloudflare's daily traffic totals of the site.
pub const TRAFFIC_QUERY: &str = "query ($zone: string!, $since: Date!, $until: Date!) { viewer { zones(filter: { zoneTag: $zone }) { httpRequests1dGroups(limit: 100, filter: { date_geq: $since, date_leq: $until }, orderBy: [date_ASC]) { dimensions { date } sum { requests pageViews bytes threats countryMap { clientCountryName requests } } uniq { uniques } } } } }";

/// The request body asking for the traffic of `days`.
pub fn traffic_request(days: &[String]) -> String {
    serde_json::json!({
        "query": TRAFFIC_QUERY,
        "variables": {
            "zone": ZONE,
            "since": days.first(),
            "until": days.last(),
        },
    })
    .to_string()
}

/// Cloudflare's traffic totals, a value a day.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Traffic {
    pub page_views: Vec<u64>,
    pub visitors: Vec<u64>,
    pub requests: Vec<u64>,
    pub bytes: Vec<u64>,
    pub threats: Vec<u64>,
    /// Requests by country over the last thirty days, most first, the top twelve.
    pub countries: Vec<Share>,
}

#[derive(Deserialize)]
struct GraphQl {
    data: Option<GraphData>,
    #[serde(default)]
    errors: Option<Vec<GraphError>>,
}
#[derive(Deserialize)]
struct GraphError {
    message: String,
}
#[derive(Deserialize)]
struct GraphData {
    viewer: Viewer,
}
#[derive(Deserialize)]
struct Viewer {
    zones: Vec<Zone>,
}
#[derive(Deserialize)]
struct Zone {
    #[serde(rename = "httpRequests1dGroups")]
    groups: Vec<Group>,
}
#[derive(Deserialize)]
struct Group {
    dimensions: GroupDay,
    sum: GroupSum,
    uniq: GroupUniq,
}
#[derive(Deserialize)]
struct GroupDay {
    date: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GroupSum {
    requests: u64,
    page_views: u64,
    bytes: u64,
    threats: u64,
    #[serde(default)]
    country_map: Vec<Country>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Country {
    client_country_name: String,
    requests: u64,
}
#[derive(Deserialize)]
struct GroupUniq {
    uniques: u64,
}

/// Cloudflare's answer, laid over `days`; a sentence saying why when it is not one.
pub fn traffic(days: &[String], answer: &str) -> Result<Traffic, String> {
    let parsed: GraphQl = serde_json::from_str(answer)
        .map_err(|_| "Cloudflare's answer could not be read.".to_owned())?;
    if let Some(error) = parsed.errors.as_ref().and_then(|errors| errors.first()) {
        return Err(format!("Cloudflare said: {}", clip(&error.message)));
    }
    let groups = parsed
        .data
        .and_then(|data| data.viewer.zones.into_iter().next())
        .map(|zone| zone.groups)
        .ok_or_else(|| "Cloudflare has no traffic for this site under that token.".to_owned())?;
    let series = |pick: &dyn Fn(&Group) -> u64| -> Vec<u64> {
        days.iter()
            .map(|day| {
                groups
                    .iter()
                    .filter(|group| &group.dimensions.date == day)
                    .map(pick)
                    .sum()
            })
            .collect()
    };
    let recent = &days[days.len().saturating_sub(RECENT)..];
    let mut by_country: Vec<Share> = Vec::new();
    for group in groups
        .iter()
        .filter(|group| recent.contains(&group.dimensions.date))
    {
        for country in &group.sum.country_map {
            match by_country
                .iter_mut()
                .find(|share| share.name == country.client_country_name)
            {
                Some(share) => share.n += country.requests,
                None => by_country.push(Share {
                    name: country.client_country_name.clone(),
                    n: country.requests,
                }),
            }
        }
    }
    by_country.sort_by(|a, b| b.n.cmp(&a.n).then_with(|| a.name.cmp(&b.name)));
    by_country.truncate(12);
    Ok(Traffic {
        page_views: series(&|group| group.sum.page_views),
        visitors: series(&|group| group.uniq.uniques),
        requests: series(&|group| group.sum.requests),
        bytes: series(&|group| group.sum.bytes),
        threats: series(&|group| group.sum.threats),
        countries: by_country,
    })
}

/// A token the owner pastes: Cloudflare's API tokens are 40 characters of letters, digits, `-`
/// and `_`. Anything else is not one, and is never sent anywhere.
pub fn token_shape(token: &str) -> bool {
    (32..=128).contains(&token.len())
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

// -------------------------------------------------------------------------------------- GitHub

/// The repository's public numbers.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GitHub {
    pub stars: u64,
    pub forks: u64,
    pub watchers: u64,
    pub open_issues: u64,
    /// The newest releases, newest first.
    pub releases: Vec<Release>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Release {
    pub tag: String,
    pub published: String,
    /// Downloads of its installers and update packages from GitHub: the site's download buttons
    /// lead there, and installed copies update from there.
    pub files: u64,
    /// Reads of its update manifest while it was the newest: installed copies checking for an
    /// update.
    pub checks: u64,
}

#[derive(Deserialize)]
struct Repository {
    stargazers_count: u64,
    forks_count: u64,
    #[serde(default)]
    subscribers_count: u64,
    open_issues_count: u64,
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    download_count: u64,
}

/// GitHub's answers about the repository and its releases.
pub fn github(repository: &str, releases: &str) -> Result<GitHub, String> {
    let unreadable = || "GitHub's answer could not be read.".to_owned();
    let repository: Repository = serde_json::from_str(repository).map_err(|_| unreadable())?;
    let releases: Vec<GitHubRelease> = serde_json::from_str(releases).map_err(|_| unreadable())?;
    let releases = releases
        .into_iter()
        .filter(|release| !release.draft && release.tag_name.starts_with('v'))
        .map(|release| {
            let mut files = 0;
            let mut checks = 0;
            for asset in &release.assets {
                if asset.name == "latest.json" {
                    checks += asset.download_count;
                } else if !asset.name.ends_with(".sig") && asset.name != "SHA256SUMS" {
                    files += asset.download_count;
                }
            }
            Release {
                tag: release.tag_name,
                published: release.published_at.unwrap_or_default(),
                files,
                checks,
            }
        })
        .collect();
    Ok(GitHub {
        stars: repository.stargazers_count,
        forks: repository.forks_count,
        watchers: repository.subscribers_count,
        open_issues: repository.open_issues_count,
        releases,
    })
}

/// A message from elsewhere, short enough to show.
fn clip(text: &str) -> String {
    let mut out: String = text.chars().take(160).collect();
    if out.len() < text.len() {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_days_run_back_ninety_from_today() {
        let days = days("2026-11-30");
        assert_eq!(days.len(), DAYS);
        assert_eq!(days.last().map(String::as_str), Some("2026-11-30"));
        assert_eq!(days.first().map(String::as_str), Some("2026-09-02"));
        assert!(days.contains(&"2026-10-31".to_owned()) && days.contains(&"2026-11-01".to_owned()));
        assert!(super::days("not a day").is_empty());
    }

    #[test]
    fn the_sites_counts_line_up_by_day_system_and_version() {
        let days = vec![
            "2026-11-28".to_owned(),
            "2026-11-29".to_owned(),
            "2026-11-30".to_owned(),
        ];
        let row = |day: &str, event: &str, n: f64| DayRow {
            day: day.into(),
            event: event.into(),
            n,
        };
        let daily = [
            row("2026-11-28", "download", 4.0),
            row("2026-11-30", "download", 2.0),
            row("2026-11-30", "ran", 9.0),
            row("2026-11-29", "installed", 1.0),
            row("2026-11-01", "download", 50.0),
        ];
        let all = [
            EventRow {
                event: "download".into(),
                n: 56.0,
            },
            EventRow {
                event: "ran".into(),
                n: 9.0,
            },
        ];
        let named = |event: Option<&str>, name: &str, n: f64| NamedRow {
            event: event.map(Into::into),
            name: name.into(),
            n,
        };
        let platforms = [
            named(Some("download"), "linux-deb", 1.0),
            named(Some("download"), "windows-x64", 5.0),
            named(Some("ran"), "macos-arm64", 9.0),
            named(Some("installed"), "macos-arm64", 1.0),
        ];
        let versions = [
            named(None, "0.9.0", 2.0),
            named(None, "0.16.1", 7.0),
            named(None, "0.15.0", 0.0),
        ];
        let site = site(&days, &daily, &all, &platforms, &versions);
        assert_eq!(
            site.download,
            vec![4, 0, 2],
            "a day outside the range is left out"
        );
        assert_eq!(site.ran, vec![0, 0, 9]);
        assert_eq!(site.installed, vec![0, 1, 0]);
        assert_eq!(
            site.totals,
            Totals {
                download: 56,
                ran: 9,
                installed: 0
            }
        );
        assert_eq!(
            site.downloads_by_system
                .iter()
                .map(|s| (s.name.as_str(), s.n))
                .collect::<Vec<_>>(),
            vec![("windows-x64", 5), ("linux-deb", 1)]
        );
        assert_eq!(site.copies_by_system.len(), 1);
        assert_eq!(
            site.copies_by_version
                .iter()
                .map(|s| s.name.as_str())
                .collect::<Vec<_>>(),
            vec!["0.16.1", "0.9.0"],
            "newest version first, and none with nothing"
        );
    }

    #[test]
    fn cloudflare_traffic_lines_up_by_day_with_the_top_countries() {
        let days = vec!["2026-11-29".to_owned(), "2026-11-30".to_owned()];
        let answer = r#"{"data":{"viewer":{"zones":[{"httpRequests1dGroups":[
            {"dimensions":{"date":"2026-11-29"},"sum":{"requests":1071,"pageViews":331,"bytes":2048,"threats":1,"countryMap":[{"clientCountryName":"US","requests":600},{"clientCountryName":"AU","requests":44}]},"uniq":{"uniques":236}},
            {"dimensions":{"date":"2026-11-30"},"sum":{"requests":729,"pageViews":66,"bytes":1024,"threats":0,"countryMap":[{"clientCountryName":"AU","requests":100}]},"uniq":{"uniques":71}}
        ]}]}},"errors":null}"#;
        let traffic = traffic(&days, answer).unwrap();
        assert_eq!(traffic.page_views, vec![331, 66]);
        assert_eq!(traffic.visitors, vec![236, 71]);
        assert_eq!(traffic.requests, vec![1071, 729]);
        assert_eq!(traffic.bytes, vec![2048, 1024]);
        assert_eq!(traffic.threats, vec![1, 0]);
        assert_eq!(
            traffic.countries,
            vec![
                Share {
                    name: "US".into(),
                    n: 600
                },
                Share {
                    name: "AU".into(),
                    n: 144
                }
            ]
        );
        let refused = traffic(
            &days,
            r#"{"data":null,"errors":[{"message":"not authorized for that zone"}]}"#,
        );
        assert_eq!(
            refused.unwrap_err(),
            "Cloudflare said: not authorized for that zone"
        );
        assert!(super::traffic(&days, "<html>").is_err());
        let request: serde_json::Value = serde_json::from_str(&traffic_request(&days)).unwrap();
        assert_eq!(request["variables"]["since"], "2026-11-29");
        assert_eq!(request["variables"]["zone"], ZONE);
    }

    #[test]
    fn only_a_token_shaped_paste_is_taken() {
        assert!(token_shape(&"a".repeat(40)));
        assert!(token_shape("Ab3_-Ab3_-Ab3_-Ab3_-Ab3_-Ab3_-Ab3_-Ab3_"));
        for bad in [
            "",
            "short",
            &"a".repeat(129),
            "has space aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "quote\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        ] {
            assert!(!token_shape(bad), "{bad}");
        }
    }

    #[test]
    fn github_counts_files_and_update_checks_per_release() {
        let repository = r#"{"stargazers_count":12,"forks_count":3,"subscribers_count":2,"open_issues_count":1,"other":true}"#;
        let releases = r#"[
            {"tag_name":"v0.16.1","published_at":"2026-11-30T05:53:05Z","draft":false,"assets":[
                {"name":"Ghost_0.16.1_x64-setup.exe","download_count":30},
                {"name":"Ghost_0.16.1_x64-setup.exe.sig","download_count":30},
                {"name":"Ghost_0.16.1_universal.app.tar.gz","download_count":5},
                {"name":"latest.json","download_count":900},
                {"name":"SHA256SUMS","download_count":2}
            ]},
            {"tag_name":"staging-v0.17.0","assets":[]},
            {"tag_name":"v0.17.0","draft":true,"assets":[]}
        ]"#;
        let github = github(repository, releases).unwrap();
        assert_eq!(
            (
                github.stars,
                github.forks,
                github.watchers,
                github.open_issues
            ),
            (12, 3, 2, 1)
        );
        assert_eq!(
            github.releases,
            vec![Release {
                tag: "v0.16.1".into(),
                published: "2026-11-30T05:53:05Z".into(),
                files: 35,
                checks: 900
            }]
        );
        assert!(super::github("{}", "[]").is_err());
    }
}
