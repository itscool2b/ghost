//! The Worker's dynamic answers, around the static pages: the Terms of Service and the Privacy
//! Policy as last published (`legal.rs`), their version for installed copies (`/api/legal`), and
//! the admin page's API (`/api/admin/*`: `admin.rs` for who may do what, `stats.rs` for the
//! numbers). Each keeps its records in the site's database, `SITE` (`site.sql`); the counts are
//! the `COUNTS` database's (`count.rs`).

use serde::Deserialize;
use serde_json::{Value, json};
use worker::js_sys::{self, Function, Reflect, Uint8Array};
use worker::wasm_bindgen::{JsCast, JsValue};
use worker::*;

use crate::admin;
use crate::legal::{self, Day, Doc, Version};
use crate::stats;

/// The largest request body the admin page sends: a document at its longest, as JSON.
const MAX_REQUEST: usize = 300_000;

fn now() -> i64 {
    (Date::now().as_millis() / 1000) as i64
}

fn int(value: i64) -> JsValue {
    JsValue::from_f64(value as f64)
}

fn text(value: &str) -> JsValue {
    JsValue::from_str(value)
}

fn json_response(
    status: u16,
    value: &Value,
    common: &[(&str, &str)],
    cookie: Option<&str>,
) -> Result<Response> {
    let headers = Headers::new();
    for (name, value) in common {
        headers.set(name, value)?;
    }
    headers.set("content-type", "application/json; charset=utf-8")?;
    headers.set("cache-control", "no-store")?;
    headers.set("x-robots-tag", "noindex, nofollow")?;
    if let Some(cookie) = cookie {
        headers.set("set-cookie", cookie)?;
    }
    Ok(Response::ok(value.to_string())?
        .with_status(status)
        .with_headers(headers))
}

fn refusal(status: u16, message: &str, common: &[(&str, &str)]) -> Result<Response> {
    json_response(status, &json!({ "error": message }), common, None)
}

// ------------------------------------------------------------------------------- the documents

/// Each document as published now: its newest revision, or the text the site was built with.
struct Current {
    doc: Doc,
    body: String,
    version: Version,
    effective: Day,
    published_at: Option<i64>,
    revision: Option<i64>,
}

#[derive(Deserialize)]
struct RevisionRow {
    id: f64,
    doc: String,
    body: String,
    version: String,
    effective: String,
    published_at: f64,
}

async fn current(db: Option<&D1Database>) -> Vec<Current> {
    let built = Version::built();
    let mut out: Vec<Current> = Doc::ALL
        .into_iter()
        .map(|doc| Current {
            doc,
            body: doc.built_in().replace("\r\n", "\n").trim().to_owned(),
            version: built,
            effective: built.day,
            published_at: None,
            revision: None,
        })
        .collect();
    let Some(db) = db else {
        return out;
    };
    let rows = db
        .prepare(
            "SELECT id, doc, body, version, effective, published_at FROM legal \
             WHERE id IN (SELECT MAX(id) FROM legal GROUP BY doc)",
        )
        .all()
        .await
        .and_then(|result| result.results::<RevisionRow>());
    match rows {
        Ok(rows) => {
            for row in rows {
                let (Some(doc), Some(version), Some(effective)) = (
                    Doc::parse(&row.doc),
                    Version::parse(&row.version),
                    Day::parse(&row.effective),
                ) else {
                    continue;
                };
                if let Some(slot) = out.iter_mut().find(|current| current.doc == doc) {
                    *slot = Current {
                        doc,
                        body: row.body,
                        version,
                        effective,
                        published_at: Some(row.published_at as i64),
                        revision: Some(row.id as i64),
                    };
                }
            }
        }
        Err(error) => console_error!("legal revisions not read: {error}"),
    }
    out
}

/// The documents' version: the newest either has.
fn version_of(current: &[Current]) -> Version {
    current
        .iter()
        .map(|doc| doc.version)
        .max()
        .unwrap_or_else(Version::built)
}

/// `/api/legal`: the documents' version and the day it takes effect, for installed copies to ask
/// their person to accept a new one. Public, and the same for everyone.
pub async fn legal_version(env: &Env, common: &[(&str, &str)]) -> Result<Response> {
    let db = env.d1("SITE").ok();
    let current = current(db.as_ref()).await;
    let version = version_of(&current);
    let headers = Headers::new();
    for (name, value) in common {
        headers.set(name, value)?;
    }
    headers.set("content-type", "application/json; charset=utf-8")?;
    headers.set("cache-control", "public, max-age=300")?;
    let body = json!({ "version": version.to_string(), "date": version.day.human() });
    Ok(Response::ok(body.to_string())?.with_headers(headers))
}

/// A document's page as last published, when an edit has been published; None to serve the page
/// as built.
pub async fn legal_page(
    env: &Env,
    doc: Doc,
    built: &crate::ResponsePlan,
    head: bool,
    if_none_match: Option<&str>,
) -> Result<Option<Response>> {
    if built.status != 200 {
        return Ok(None);
    }
    let Ok(db) = env.d1("SITE") else {
        return Ok(None);
    };
    let current = current(Some(&db)).await;
    let Some(published) = current
        .iter()
        .find(|current| current.doc == doc && current.revision.is_some())
    else {
        return Ok(None);
    };
    let Some(page) = legal::page(
        built.body,
        doc,
        &legal::html(&published.body),
        &published.effective.human(),
    ) else {
        console_error!(
            "the {} page has no legal markers; serving it as built",
            doc.name()
        );
        return Ok(None);
    };
    let etag = format!("\"{}\"", &admin::hex(&admin::sha256(&page))[..32]);
    let headers = Headers::new();
    for (name, value) in &built.headers {
        if name != "etag" && name != "content-length" {
            headers.set(name, value)?;
        }
    }
    headers.set("etag", &etag)?;
    let fresh = if_none_match.is_some_and(|tags| {
        tags.split(',')
            .any(|tag| tag.trim().trim_start_matches("W/") == etag)
    });
    if fresh {
        return Ok(Some(
            Response::empty()?.with_status(304).with_headers(headers),
        ));
    }
    headers.set("content-length", &page.len().to_string())?;
    let response = if head {
        Response::empty()?
    } else {
        Response::from_bytes(page)?
    };
    Ok(Some(response.with_headers(headers)))
}

// ------------------------------------------------------------------------------- WebCrypto glue

/// 32 bytes from the platform's cryptographic random source, for a session token.
fn random() -> Result<[u8; 32]> {
    let crypto = Reflect::get(&js_sys::global(), &text("crypto"))?;
    let fill: Function = Reflect::get(&crypto, &text("getRandomValues"))?.dyn_into()?;
    let array = Uint8Array::new_with_length(32);
    fill.call1(&crypto, &array)?;
    let mut out = [0u8; 32];
    array.copy_to(&mut out);
    Ok(out)
}

// ------------------------------------------------------------------------------- the admin API

struct Admin<'a> {
    db: D1Database,
    counts: Option<D1Database>,
    env: &'a Env,
    common: &'a [(&'a str, &'a str)],
    now: i64,
}

/// `/api/admin/*`: answers only at the site and its preview, and only with the site's database.
pub async fn admin(
    mut request: Request,
    env: &Env,
    host: &str,
    path: &str,
    common: &[(&str, &str)],
) -> Result<Response> {
    let Some(site) = admin::site(host) else {
        return refusal(404, "Not found", common);
    };
    // Each address may make so many requests a minute, counted by Cloudflare and kept nowhere by
    // the site. Nothing counts everyone together, which anyone could use up to lock the owner out;
    // and guessing the owner's long random password is hopeless at any rate.
    if limited(env, &request).await {
        return refusal(
            429,
            "Too many requests from here. Wait a minute, then try again.",
            common,
        );
    }
    let Ok(db) = env.d1("SITE") else {
        return refusal(
            503,
            "The admin page's database is not set up on this site.",
            common,
        );
    };
    let admin = Admin {
        db,
        counts: env.d1("COUNTS").ok(),
        env,
        common,
        now: now(),
    };
    let method = request.method();
    let cookie = request.headers().get("Cookie")?;
    let session = admin.session(cookie.as_deref()).await?;
    if method == Method::Get {
        return match path {
            "/api/admin/state" => admin.state(session.is_some()).await,
            "/api/admin/legal" if session.is_some() => admin.legal_state().await,
            "/api/admin/legal/revision" if session.is_some() => {
                let id = request
                    .url()?
                    .query_pairs()
                    .find(|(key, _)| key == "id")
                    .and_then(|(_, value)| value.parse::<i64>().ok());
                admin.revision(id).await
            }
            "/api/admin/stats" if session.is_some() => admin.stats().await,
            "/api/admin/legal" | "/api/admin/legal/revision" | "/api/admin/stats" => {
                refusal(401, "Sign in first.", common)
            }
            _ => refusal(404, "Not found", common),
        };
    }
    if method != Method::Post {
        return refusal(405, "Not allowed", common);
    }
    // A change comes from the admin page itself, as JSON.
    let origin = request.headers().get("Origin")?;
    let content_type = request.headers().get("Content-Type")?.unwrap_or_default();
    if !admin::same_origin(origin.as_deref(), site) || !content_type.starts_with("application/json")
    {
        return refusal(
            403,
            "That request did not come from the admin page.",
            common,
        );
    }
    let length = request
        .headers()
        .get("Content-Length")?
        .and_then(|length| length.parse::<usize>().ok())
        .unwrap_or(0);
    if length > MAX_REQUEST {
        return refusal(413, "That is more than the admin page sends.", common);
    }
    let body = request.text().await?;
    if body.len() > MAX_REQUEST {
        return refusal(413, "That is more than the admin page sends.", common);
    }
    let Ok(body) = serde_json::from_str::<Value>(&body) else {
        return refusal(400, "That request could not be read.", common);
    };
    match path {
        "/api/admin/sign-in" => admin.sign_in(&body).await,
        "/api/admin/sign-out" => admin.sign_out(session.as_deref()).await,
        "/api/admin/legal" | "/api/admin/cloudflare" if session.is_none() => {
            refusal(401, "Sign in first.", common)
        }
        "/api/admin/legal" => admin.publish(&body).await,
        "/api/admin/cloudflare" => admin.cloudflare(&body).await,
        _ => refusal(404, "Not found", common),
    }
}

/// Whether this address has made more admin requests this minute than it may (`ADMIN_LIMIT`).
async fn limited(env: &Env, request: &Request) -> bool {
    let Ok(limiter) = env.rate_limiter("ADMIN_LIMIT") else {
        return false;
    };
    let address = request
        .headers()
        .get("CF-Connecting-IP")
        .ok()
        .flatten()
        .unwrap_or_else(|| "unknown".into());
    limiter
        .limit(format!("admin:{address}"))
        .await
        .is_ok_and(|outcome| !outcome.success)
}

fn field<'a>(body: &'a Value, key: &str) -> Option<&'a str> {
    body.get(key).and_then(Value::as_str)
}

impl Admin<'_> {
    fn ok(&self, value: &Value) -> Result<Response> {
        json_response(200, value, self.common, None)
    }

    fn refuse(&self, status: u16, message: &str) -> Result<Response> {
        refusal(status, message, self.common)
    }

    /// The session's kept hash, when the cookie names one that has not run out.
    async fn session(&self, cookie: Option<&str>) -> Result<Option<String>> {
        let Some(token) = admin::session_token(cookie) else {
            return Ok(None);
        };
        let kept = admin::kept(token);
        let found = self
            .db
            .prepare("SELECT token_hash FROM sessions WHERE token_hash = ?1 AND expires_at > ?2")
            .bind(&[text(&kept), int(self.now)])?
            .first::<Value>(None)
            .await?;
        Ok(found.map(|_| kept))
    }

    /// Signs in: a new session, and its cookie.
    async fn open_session(&self, value: &Value) -> Result<Response> {
        let token = admin::encode(&random()?);
        let keep = self
            .db
            .prepare("INSERT INTO sessions (token_hash, expires_at) VALUES (?1, ?2)")
            .bind(&[
                text(&admin::kept(&token)),
                int(self.now + admin::SESSION_SECONDS),
            ])?;
        let forget = self
            .db
            .prepare("DELETE FROM sessions WHERE expires_at <= ?1")
            .bind(&[int(self.now)])?;
        self.db.batch(vec![forget, keep]).await?;
        json_response(
            200,
            value,
            self.common,
            Some(&admin::session_cookie(&token)),
        )
    }

    /// The owner's username and password as the Worker keeps them (`ADMIN_LOGIN`), if set.
    fn login(&self) -> Option<String> {
        self.env
            .secret("ADMIN_LOGIN")
            .ok()
            .map(|secret| secret.to_string())
    }

    /// Whether the visitor is signed in, and whether signing in is set up on this site.
    async fn state(&self, signed_in: bool) -> Result<Response> {
        let configured = self
            .login()
            .is_some_and(|secret| admin::Login::parse(&secret).is_some());
        self.ok(&json!({ "signedIn": signed_in, "configured": configured }))
    }

    /// Signs in with the owner's username and password.
    async fn sign_in(&self, body: &Value) -> Result<Response> {
        let secret = self.login();
        match admin::sign_in_allows(
            secret.as_deref(),
            field(body, "username").unwrap_or_default(),
            field(body, "password").unwrap_or_default(),
        ) {
            Ok(()) => self.open_session(&json!({ "signedIn": true })).await,
            Err(why) => self.refuse(403, why),
        }
    }

    async fn sign_out(&self, session: Option<&str>) -> Result<Response> {
        if let Some(kept) = session {
            self.db
                .prepare("DELETE FROM sessions WHERE token_hash = ?1")
                .bind(&[text(kept)])?
                .run()
                .await?;
        }
        json_response(
            200,
            &json!({ "signedIn": false }),
            self.common,
            Some(&admin::clear_cookie()),
        )
    }

    // ------------------------------------------------------------------------- the documents

    async fn legal_state(&self) -> Result<Response> {
        let current = current(Some(&self.db)).await;
        let version = version_of(&current);
        let documents: serde_json::Map<String, Value> = current
            .iter()
            .map(|doc| {
                (
                    doc.doc.name().to_owned(),
                    json!({
                        "body": doc.body,
                        "version": doc.version.to_string(),
                        "effective": doc.effective.to_string(),
                        "date": doc.effective.human(),
                        "publishedAt": doc.published_at,
                        "builtIn": doc.revision.is_none(),
                    }),
                )
            })
            .collect();
        #[derive(Deserialize)]
        struct Row {
            id: f64,
            doc: String,
            version: String,
            effective: String,
            material: f64,
            published_at: f64,
        }
        let history = self
            .db
            .prepare("SELECT id, doc, version, effective, material, published_at FROM legal ORDER BY id DESC LIMIT 40")
            .all()
            .await?
            .results::<Row>()?
            .into_iter()
            .map(|row| {
                json!({
                    "id": row.id as i64,
                    "doc": row.doc,
                    "version": row.version,
                    "date": Day::parse(&row.effective).map(Day::human).unwrap_or(row.effective),
                    "material": row.material != 0.0,
                    "publishedAt": row.published_at as i64,
                })
            })
            .collect::<Vec<_>>();
        self.ok(&json!({
            "version": version.to_string(),
            "date": version.day.human(),
            "today": Day::eastern(self.now).to_string(),
            "documents": documents,
            "history": history,
        }))
    }

    async fn revision(&self, id: Option<i64>) -> Result<Response> {
        let Some(id) = id else {
            return self.refuse(400, "Which revision?");
        };
        let row = self
            .db
            .prepare(
                "SELECT id, doc, body, version, effective, published_at FROM legal WHERE id = ?1",
            )
            .bind(&[int(id)])?
            .first::<RevisionRow>(None)
            .await?;
        match row {
            Some(row) => self.ok(&json!({ "id": row.id as i64, "doc": row.doc, "body": row.body })),
            None => self.refuse(404, "That revision is not kept."),
        }
    }

    /// Publishes a document. A material change takes a new version, effective on the day given
    /// (today unless later); any other edit keeps the version and the day.
    async fn publish(&self, body: &Value) -> Result<Response> {
        let Some(doc) = field(body, "doc").and_then(Doc::parse) else {
            return self.refuse(400, "Which document?");
        };
        let text_body = match legal::prepare(field(body, "body").unwrap_or_default()) {
            Ok(text) => text,
            Err(why) => return self.refuse(400, why),
        };
        let material = body
            .get("material")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let current = current(Some(&self.db)).await;
        let Some(mine) = current.iter().find(|current| current.doc == doc) else {
            return self.refuse(500, "The document could not be read.");
        };
        let today = Day::eastern(self.now);
        let (version, effective) = if material {
            let day = match field(body, "effective") {
                None | Some("") => today,
                Some(given) => match Day::parse(given) {
                    Some(day) => day,
                    None => return self.refuse(400, "That effective date is not a day."),
                },
            };
            if day < today {
                return self.refuse(400, "A new version cannot take effect in the past.");
            }
            let Some(version) = Version::next(version_of(&current), day) else {
                return self.refuse(
                    400,
                    "A new version must take effect on or after the current one's day.",
                );
            };
            (version, day)
        } else {
            if text_body == mine.body {
                return self.refuse(400, "Nothing in the text changed.");
            }
            (mine.version, mine.effective)
        };
        if let Some(stated) = legal::stated_date(&text_body)
            && stated != effective.human()
        {
            return self.refuse(
                400,
                if material {
                    "The text's Effective date line gives another day than the one this version takes effect. Make them the same."
                } else {
                    "The text's Effective date line no longer matches the day it took effect. Keep it, or publish this as a new version."
                },
            );
        }
        self.db
            .prepare(
                "INSERT INTO legal (doc, body, version, effective, material, published_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )
            .bind(&[
                text(doc.name()),
                text(&text_body),
                text(&version.to_string()),
                text(&effective.to_string()),
                int(i64::from(material)),
                int(self.now),
            ])?
            .run()
            .await?;
        self.legal_state().await
    }

    // ---------------------------------------------------------------------------- the numbers

    async fn stats(&self) -> Result<Response> {
        let days = stats::days(&Day::eastern(self.now).to_string());
        let since = days.first().cloned().unwrap_or_default();
        let recent = days[days.len().saturating_sub(stats::RECENT)..]
            .first()
            .cloned()
            .unwrap_or_default();
        let site = match &self.counts {
            Some(counts) => {
                let daily: Vec<stats::DayRow> = counts
                    .prepare(stats::DAILY)
                    .bind(&[text(&since)])?
                    .all()
                    .await?
                    .results()?;
                let all: Vec<stats::EventRow> =
                    counts.prepare(stats::ALL_TIME).all().await?.results()?;
                let platforms: Vec<stats::NamedRow> = counts
                    .prepare(stats::BY_PLATFORM)
                    .bind(&[text(&recent)])?
                    .all()
                    .await?
                    .results()?;
                let versions: Vec<stats::NamedRow> = counts
                    .prepare(stats::BY_VERSION)
                    .bind(&[text(&recent)])?
                    .all()
                    .await?
                    .results()?;
                Some(stats::site(&days, &daily, &all, &platforms, &versions))
            }
            None => None,
        };
        let token = self.setting("cloudflare_token").await?;
        let (traffic, traffic_error) = match &token {
            Some(token) => match traffic(token, &days).await {
                Ok(traffic) => (Some(traffic), None),
                Err(why) => (None, Some(why)),
            },
            None => (None, None),
        };
        let (github, github_error) = match github().await {
            Ok(github) => (Some(github), None),
            Err(why) => (None, Some(why)),
        };
        self.ok(&json!({
            "days": days,
            "site": site,
            "cloudflare": token.is_some(),
            "traffic": traffic,
            "trafficError": traffic_error,
            "github": github,
            "githubError": github_error,
        }))
    }

    async fn setting(&self, key: &str) -> Result<Option<String>> {
        let row = self
            .db
            .prepare("SELECT value FROM settings WHERE key = ?1")
            .bind(&[text(key)])?
            .first::<Value>(None)
            .await?;
        Ok(row.and_then(|row| row.get("value").and_then(Value::as_str).map(str::to_owned)))
    }

    /// Keeps the owner's read-only Cloudflare token once it has read the site's traffic, or
    /// forgets it. It is never sent back.
    async fn cloudflare(&self, body: &Value) -> Result<Response> {
        match body.get("token") {
            Some(Value::Null) => {
                self.db
                    .prepare("DELETE FROM settings WHERE key = 'cloudflare_token'")
                    .run()
                    .await?;
                self.ok(&json!({ "cloudflare": false }))
            }
            Some(Value::String(token)) => {
                let token = token.trim();
                if !stats::token_shape(token) {
                    return self.refuse(400, "That is not a Cloudflare API token.");
                }
                let days = stats::days(&Day::eastern(self.now).to_string());
                if let Err(why) = traffic(token, &days[days.len() - 2..]).await {
                    return self.refuse(400, &why);
                }
                self.db
                    .prepare(
                        "INSERT INTO settings (key, value) VALUES ('cloudflare_token', ?1) \
                         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                    )
                    .bind(&[text(token)])?
                    .run()
                    .await?;
                self.ok(&json!({ "cloudflare": true }))
            }
            _ => self.refuse(400, "That request could not be read."),
        }
    }
}

/// Cloudflare's traffic totals for `days`, read with the owner's token.
async fn traffic(token: &str, days: &[String]) -> std::result::Result<stats::Traffic, String> {
    let headers = Headers::new();
    let set = |name: &str, value: &str| {
        headers
            .set(name, value)
            .map_err(|_| "The request could not be made.".to_owned())
    };
    set("Authorization", &format!("Bearer {token}"))?;
    set("Content-Type", "application/json")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(text(&stats::traffic_request(days))));
    let request = Request::new_with_init("https://api.cloudflare.com/client/v4/graphql", &init)
        .map_err(|_| "The request could not be made.".to_owned())?;
    let mut response = Fetch::Request(request)
        .send()
        .await
        .map_err(|_| "Cloudflare did not answer.".to_owned())?;
    let answer = response
        .text()
        .await
        .map_err(|_| "Cloudflare's answer could not be read.".to_owned())?;
    if response.status_code() == 401 || response.status_code() == 403 {
        return Err(
            "Cloudflare did not take that token. It needs Zone, Analytics, Read for onghost.dev."
                .into(),
        );
    }
    stats::traffic(days, &answer)
}

/// GitHub's public numbers for the repository, kept ten minutes in this place's cache so the page
/// can be reloaded freely without GitHub's limit on unsigned requests.
async fn github() -> std::result::Result<stats::GitHub, String> {
    const KEY: &str = "https://onghost.dev/api/admin/stats/github-cache";
    let cache = Cache::default();
    if let Ok(Some(mut hit)) = cache.get(KEY, true).await
        && let Ok(body) = hit.text().await
        && let Some((repository, releases)) = body.split_once('\u{1e}')
    {
        return stats::github(repository, releases);
    }
    let get = |path: String| async move {
        let headers = Headers::new();
        let _ = headers.set("User-Agent", "onghost.dev admin");
        let _ = headers.set("Accept", "application/vnd.github+json");
        let mut init = RequestInit::new();
        init.with_method(Method::Get).with_headers(headers);
        let request = Request::new_with_init(
            &format!("https://api.github.com/repos/{}{path}", stats::REPOSITORY),
            &init,
        )
        .map_err(|_| "The request could not be made.".to_owned())?;
        let mut response = Fetch::Request(request)
            .send()
            .await
            .map_err(|_| "GitHub did not answer.".to_owned())?;
        if response.status_code() != 200 {
            return Err(format!(
                "GitHub answered {} (it limits requests it cannot tie to an account; try again later).",
                response.status_code()
            ));
        }
        response
            .text()
            .await
            .map_err(|_| "GitHub's answer could not be read.".to_owned())
    };
    let repository = get(String::new()).await?;
    let releases = get("/releases?per_page=15".into()).await?;
    let parsed = stats::github(&repository, &releases)?;
    let headers = Headers::new();
    let _ = headers.set("cache-control", "max-age=600");
    if let Ok(response) = Response::ok(format!("{repository}\u{1e}{releases}")) {
        let _ = cache.put(KEY, response.with_headers(headers)).await;
    }
    Ok(parsed)
}
