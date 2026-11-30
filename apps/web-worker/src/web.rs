//! The Worker's dynamic answers, around the static pages: the Terms of Service and the Privacy
//! Policy as last published (`legal.rs`), their version for installed copies (`/api/legal`), and
//! the admin page's API (`/api/admin/*`: `admin.rs` for who may do what, `stats.rs` for the
//! numbers). Each keeps its records in the site's database, `SITE` (`site.sql`); the counts are
//! the `COUNTS` database's (`count.rs`).

use serde::Deserialize;
use serde_json::{Value, json};
use worker::js_sys::{self, Array, Function, Object, Reflect, Uint8Array};
use worker::wasm_bindgen::{JsCast, JsValue};
use worker::wasm_bindgen_futures::JsFuture;
use worker::*;

use crate::admin::{self, Ceremony, Refusal};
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

fn random() -> Result<[u8; 32]> {
    let crypto = Reflect::get(&js_sys::global(), &text("crypto"))?;
    let fill: Function = Reflect::get(&crypto, &text("getRandomValues"))?.dyn_into()?;
    let array = Uint8Array::new_with_length(32);
    fill.call1(&crypto, &array)?;
    let mut out = [0u8; 32];
    array.copy_to(&mut out);
    Ok(out)
}

fn subtle() -> Result<JsValue> {
    let crypto = Reflect::get(&js_sys::global(), &text("crypto"))?;
    Ok(Reflect::get(&crypto, &text("subtle"))?)
}

/// Imports a P-256 public key (SubjectPublicKeyInfo DER) for verifying; an error when it is not a
/// point on the curve.
async fn import_key(spki: &[u8]) -> Result<JsValue> {
    let subtle = subtle()?;
    let import: Function = Reflect::get(&subtle, &text("importKey"))?.dyn_into()?;
    let algorithm = Object::new();
    Reflect::set(&algorithm, &text("name"), &text("ECDSA"))?;
    Reflect::set(&algorithm, &text("namedCurve"), &text("P-256"))?;
    let usages = Array::of1(&text("verify"));
    let args = Array::of5(
        &text("spki"),
        &Uint8Array::from(spki),
        &algorithm,
        &JsValue::FALSE,
        &usages,
    );
    let promise = import.apply(&subtle, &args)?;
    Ok(JsFuture::from(js_sys::Promise::from(promise)).await?)
}

/// Whether `signature` (r then s) is the key's ES256 signature of `data`.
async fn verify(spki: &[u8], signature: &[u8; 64], data: &[u8]) -> Result<bool> {
    let key = import_key(spki).await?;
    let subtle = subtle()?;
    let verify: Function = Reflect::get(&subtle, &text("verify"))?.dyn_into()?;
    let params = Object::new();
    Reflect::set(&params, &text("name"), &text("ECDSA"))?;
    Reflect::set(&params, &text("hash"), &text("SHA-256"))?;
    let args = Array::of4(
        &params,
        &key,
        &Uint8Array::from(&signature[..]),
        &Uint8Array::from(data),
    );
    let promise = verify.apply(&subtle, &args)?;
    let answer = JsFuture::from(js_sys::Promise::from(promise)).await?;
    Ok(answer.as_bool() == Some(true))
}

// ------------------------------------------------------------------------------- the admin API

struct Admin<'a> {
    db: D1Database,
    counts: Option<D1Database>,
    env: &'a Env,
    rp: &'static str,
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
    let Some(rp) = admin::relying_party(host) else {
        return refusal(404, "Not found", common);
    };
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
        rp,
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
    if !admin::same_origin(origin.as_deref(), rp) || !content_type.starts_with("application/json") {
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
        "/api/admin/setup" => admin.setup(&body).await,
        "/api/admin/challenge" => admin.challenge().await,
        "/api/admin/sign-in" => admin.sign_in(&body).await,
        "/api/admin/register" => admin.register(&body, session.as_deref()).await,
        "/api/admin/sign-out" => admin.sign_out(session.as_deref()).await,
        "/api/admin/passkey" | "/api/admin/legal" | "/api/admin/cloudflare"
            if session.is_none() =>
        {
            refusal(401, "Sign in first.", common)
        }
        "/api/admin/passkey" => admin.add_passkey().await,
        "/api/admin/legal" => admin.publish(&body).await,
        "/api/admin/cloudflare" => admin.cloudflare(&body).await,
        _ => refusal(404, "Not found", common),
    }
}

fn field<'a>(body: &'a Value, key: &str) -> Option<&'a str> {
    body.get(key).and_then(Value::as_str)
}

fn decoded(body: &Value, key: &str) -> Option<Vec<u8>> {
    field(body, key).and_then(admin::decode)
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

    async fn passkey_count(&self) -> Result<i64> {
        let row = self
            .db
            .prepare("SELECT COUNT(*) AS n FROM passkeys")
            .first::<Value>(None)
            .await?;
        Ok(row
            .and_then(|row| row.get("n").and_then(Value::as_f64))
            .unwrap_or(0.0) as i64)
    }

    /// Failures or requests of a kind this hour.
    async fn attempts(&self, kind: &str) -> Result<i64> {
        let row = self
            .db
            .prepare("SELECT n FROM attempts WHERE hour = ?1 AND kind = ?2")
            .bind(&[int(admin::hour(self.now)), text(kind)])?
            .first::<Value>(None)
            .await?;
        Ok(row
            .and_then(|row| row.get("n").and_then(Value::as_f64))
            .unwrap_or(0.0) as i64)
    }

    async fn attempt(&self, kind: &str) -> Result<()> {
        let hour = admin::hour(self.now);
        let add = self
            .db
            .prepare(
                "INSERT INTO attempts (hour, kind, n) VALUES (?1, ?2, 1) \
                 ON CONFLICT (hour, kind) DO UPDATE SET n = n + 1",
            )
            .bind(&[int(hour), text(kind)])?;
        let forget = self
            .db
            .prepare("DELETE FROM attempts WHERE hour < ?1")
            .bind(&[int(hour - 24)])?;
        self.db.batch(vec![add, forget]).await?;
        Ok(())
    }

    /// A new challenge for `purpose`, kept as its hash, good for five minutes.
    async fn new_challenge(&self, purpose: &str) -> Result<String> {
        let challenge = admin::encode(&random()?);
        let keep = self
            .db
            .prepare("INSERT INTO challenges (id, purpose, expires_at) VALUES (?1, ?2, ?3)")
            .bind(&[
                text(&admin::kept(&challenge)),
                text(purpose),
                int(self.now + admin::CHALLENGE_SECONDS),
            ])?;
        let forget = self
            .db
            .prepare("DELETE FROM challenges WHERE expires_at <= ?1")
            .bind(&[int(self.now)])?;
        self.db.batch(vec![forget, keep]).await?;
        Ok(challenge)
    }

    /// Uses up the challenge the browser answered, if it was made for one of `purposes` and is
    /// still good; which purpose it was.
    async fn use_challenge(
        &self,
        client_data: &[u8],
        purposes: &[&str],
    ) -> Result<Option<(String, String)>> {
        let Some(challenge) = serde_json::from_slice::<Value>(client_data)
            .ok()
            .and_then(|data| {
                data.get("challenge")
                    .and_then(Value::as_str)
                    .map(str::to_owned)
            })
        else {
            return Ok(None);
        };
        let row = self
            .db
            .prepare("DELETE FROM challenges WHERE id = ?1 AND expires_at > ?2 RETURNING purpose")
            .bind(&[text(&admin::kept(&challenge)), int(self.now)])?
            .first::<Value>(None)
            .await?;
        let purpose = row.and_then(|row| {
            row.get("purpose")
                .and_then(Value::as_str)
                .map(str::to_owned)
        });
        Ok(purpose
            .filter(|purpose| purposes.contains(&purpose.as_str()))
            .map(|purpose| (challenge, purpose)))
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

    /// Whether the visitor is signed in, and whether a passkey can still be set up with the code.
    async fn state(&self, signed_in: bool) -> Result<Response> {
        let passkeys = self.passkey_count().await?;
        let mut value = json!({ "signedIn": signed_in, "canSetUp": passkeys == 0 });
        if signed_in {
            value["passkeys"] = json!(passkeys);
        }
        self.ok(&value)
    }

    fn creation_options(&self, challenge: &str, exclude: Vec<String>) -> Value {
        json!({
            "challenge": challenge,
            "rp": { "id": self.rp, "name": "Ghost admin" },
            "user": { "id": admin::encode(admin::USER_ID), "name": "owner", "displayName": "Ghost owner" },
            "exclude": exclude,
        })
    }

    async fn passkey_ids(&self) -> Result<Vec<String>> {
        #[derive(Deserialize)]
        struct Row {
            id: String,
        }
        let rows = self
            .db
            .prepare("SELECT id FROM passkeys ORDER BY created_at")
            .all()
            .await?
            .results::<Row>()?;
        Ok(rows.into_iter().map(|row| row.id).collect())
    }

    /// The first passkey: the setup code opens it, while no passkey exists.
    async fn setup(&self, body: &Value) -> Result<Response> {
        if self.attempts("setup").await? >= admin::SETUP_FAILURES {
            return self.refuse(
                429,
                "Too many wrong setup codes this hour. Try again later.",
            );
        }
        if self.passkey_count().await? > 0 {
            return self.refuse(409, "A passkey is set up already. Sign in with it.");
        }
        let secret = self
            .env
            .secret("ADMIN_SETUP")
            .ok()
            .map(|secret| secret.to_string());
        if let Err(why) = admin::setup_allows(
            secret.as_deref(),
            field(body, "code").unwrap_or_default(),
            self.now,
        ) {
            self.attempt("setup").await?;
            return self.refuse(403, why);
        }
        let challenge = self.new_challenge("register-setup").await?;
        self.ok(&self.creation_options(&challenge, Vec::new()))
    }

    /// Another passkey, from a signed-in session.
    async fn add_passkey(&self) -> Result<Response> {
        let challenge = self.new_challenge("register-session").await?;
        let exclude = self.passkey_ids().await?;
        self.ok(&self.creation_options(&challenge, exclude))
    }

    /// Keeps a passkey the browser just made, and signs in.
    async fn register(&self, body: &Value, session: Option<&str>) -> Result<Response> {
        let fail = |why: Refusal| self.refuse(400, why);
        let (Some(id), Some(client_data), Some(authenticator_data), Some(public_key)) = (
            decoded(body, "id"),
            decoded(body, "clientData"),
            decoded(body, "authenticatorData"),
            decoded(body, "publicKey"),
        ) else {
            return fail("The browser's answer is missing a part.");
        };
        let Some((challenge, purpose)) = self
            .use_challenge(&client_data, &["register-setup", "register-session"])
            .await?
        else {
            return fail("That took too long, or it was already used. Start again.");
        };
        // What opened the ceremony must still hold: no passkey yet, or a session.
        match purpose.as_str() {
            "register-setup" if self.passkey_count().await? > 0 => {
                return self.refuse(409, "A passkey is set up already. Sign in with it.");
            }
            "register-session" if session.is_none() => return self.refuse(401, "Sign in first."),
            _ => {}
        }
        if let Err(why) =
            admin::check_client_data(&client_data, Ceremony::Create, &challenge, self.rp)
        {
            return fail(why);
        }
        let made =
            match admin::check_authenticator_data(&authenticator_data, self.rp, Ceremony::Create) {
                Ok(made) => made,
                Err(why) => return fail(why),
            };
        if made.credential.as_deref() != Some(id.as_slice()) {
            return fail("The passkey's answer is not for this site.");
        }
        let algorithm = body.get("algorithm").and_then(Value::as_i64).unwrap_or(0);
        if let Err(why) = admin::check_public_key(&public_key, algorithm) {
            return fail(why);
        }
        if import_key(&public_key).await.is_err() {
            return fail("That passkey's key is not one the site can check.");
        }
        let label = field(body, "label")
            .map(|label| {
                label
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(60)
                    .collect::<String>()
            })
            .filter(|label| !label.trim().is_empty())
            .unwrap_or_else(|| format!("Added {}", Day::eastern(self.now).human()));
        self.db
            .prepare(
                "INSERT INTO passkeys (id, public_key, sign_count, label, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            )
            .bind(&[
                text(&admin::encode(&id)),
                text(&admin::encode(&public_key)),
                int(i64::from(made.sign_count)),
                text(&label),
                int(self.now),
            ])?
            .run()
            .await?;
        self.open_session(&json!({ "signedIn": true })).await
    }

    /// A challenge to sign in with.
    async fn challenge(&self) -> Result<Response> {
        if self.attempts("challenge").await? >= admin::CHALLENGES {
            return self.refuse(429, "Too many sign-ins started this hour. Try again later.");
        }
        self.attempt("challenge").await?;
        let allow = self.passkey_ids().await?;
        if allow.is_empty() {
            return self.refuse(
                409,
                "No passkey is set up yet. Set one up with the setup code.",
            );
        }
        let challenge = self.new_challenge("sign-in").await?;
        self.ok(&json!({ "challenge": challenge, "rpId": self.rp, "allow": allow }))
    }

    async fn sign_in(&self, body: &Value) -> Result<Response> {
        if self.attempts("sign-in").await? >= admin::SIGN_IN_FAILURES {
            return self.refuse(429, "Too many failed sign-ins this hour. Try again later.");
        }
        let result = self.check_sign_in(body).await?;
        match result {
            Ok(()) => self.open_session(&json!({ "signedIn": true })).await,
            Err(why) => {
                self.attempt("sign-in").await?;
                self.refuse(403, why)
            }
        }
    }

    async fn check_sign_in(&self, body: &Value) -> Result<std::result::Result<(), Refusal>> {
        let (Some(id), Some(client_data), Some(authenticator_data), Some(signature)) = (
            field(body, "id"),
            decoded(body, "clientData"),
            decoded(body, "authenticatorData"),
            decoded(body, "signature"),
        ) else {
            return Ok(Err("The browser's answer is missing a part."));
        };
        let Some((challenge, _)) = self.use_challenge(&client_data, &["sign-in"]).await? else {
            return Ok(Err(
                "That took too long, or it was already used. Start again.",
            ));
        };
        if let Err(why) = admin::check_client_data(&client_data, Ceremony::Get, &challenge, self.rp)
        {
            return Ok(Err(why));
        }
        let given =
            match admin::check_authenticator_data(&authenticator_data, self.rp, Ceremony::Get) {
                Ok(given) => given,
                Err(why) => return Ok(Err(why)),
            };
        #[derive(Deserialize)]
        struct Row {
            public_key: String,
            sign_count: f64,
        }
        let Some(key) = self
            .db
            .prepare("SELECT public_key, sign_count FROM passkeys WHERE id = ?1")
            .bind(&[text(id)])?
            .first::<Row>(None)
            .await?
        else {
            return Ok(Err("That passkey is not one this site knows."));
        };
        let (Some(public_key), Some(raw)) = (
            admin::decode(&key.public_key),
            admin::signature_raw(&signature),
        ) else {
            return Ok(Err("The passkey's answer could not be checked."));
        };
        if !verify(
            &public_key,
            &raw,
            &admin::signed(&authenticator_data, &client_data),
        )
        .await?
        {
            return Ok(Err("The passkey's signature does not match."));
        }
        let stored = key.sign_count as u32;
        if admin::count_goes_back(stored, given.sign_count) {
            return Ok(Err(
                "That passkey looks copied: its count went back. Use another, or remove it and set it up again.",
            ));
        }
        self.db
            .prepare("UPDATE passkeys SET sign_count = ?1, used_at = ?2 WHERE id = ?3")
            .bind(&[int(i64::from(given.sign_count)), int(self.now), text(id)])?
            .run()
            .await?;
        Ok(Ok(()))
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
