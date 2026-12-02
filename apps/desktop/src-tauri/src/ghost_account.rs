//! The Ghost account: the one thing remote access through the relay needs once the site has
//! accounts (`docs/accounts.md`). Ghost itself needs none.
//!
//! Who may do what, and how it is checked:
//!
//! - **The site decides everything.** This file asks it and shows what it said. The plan, the
//!   limit and the entitlement the relay checks are all the site's; nothing here can raise one.
//! - **The session is a secret**, kept only in the system's secure storage, under an entry bound
//!   to the site and to this computer's relay id, sent only to that site over HTTPS, and never
//!   logged. Signing out removes it here and ends it there.
//! - **The entitlement is not a secret but is this computer's**: the site signs it for this
//!   computer's tag, and a relay takes it only from the computer holding that id's key. The
//!   last one is kept beside the session so remote access survives the site being away.
//! - **A page the site hands back is opened only if it is Stripe's** (`https://` and a host
//!   under `stripe.com`), since it goes to the browser.
//! - **Nothing is asked of the site until someone opens Settings > Remote access** or is signed
//!   in: a copy nobody signed in to makes no account request on its own.

use std::{
    sync::{Mutex, PoisonError},
    time::{Duration, Instant},
};

use ghost_remote::Service;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;
use tauri::{Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::{
    agent_tokens::{NativeTokens, TokenEntry},
    error::{AppError, AppErrorCode},
};

/// The event Settings listens to; its payload is an [`AccountStatus`].
pub const ACCOUNT_CHANGED: &str = "ghost-account-changed";
/// The most the site may answer with.
const MAX_ANSWER: usize = 64 * 1024;
const TIMEOUT: Duration = Duration::from_secs(15);
/// An entitlement is good for an hour. A new one is asked for at half that.
const REFRESH: Duration = Duration::from_secs(30 * 60);
/// How long "this site has no accounts" is believed before it is asked again. Settings asks
/// whenever its page comes to the front; a site without accounts hears of that a few times a day.
const NONE_FOR: Duration = Duration::from_secs(6 * 60 * 60);
/// A session token is 43 base64url characters; an entitlement a few hundred.
const MAX_KEPT: usize = 1500;

/// What Settings shows of the account.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
pub struct AccountStatus {
    /// The site has accounts. False where it has none (it answers 404), and before it was
    /// asked: Settings shows nothing about accounts then.
    pub available: bool,
    pub signed_in: bool,
    pub email: String,
    /// `free` or `plus`.
    pub plan: String,
    /// How many connections the account may hold at once.
    pub limit: u32,
    pub free_limit: u32,
    /// When a free account's limit drops to `free_limit`, in seconds; none until the owner gives
    /// the date. Before it a free account holds as many as Ghost Plus.
    pub paywall_from: Option<i64>,
    pub plus_limit: u32,
    pub billing: AccountBilling,
    pub computers: Vec<AccountComputer>,
    pub max_computers: u32,
    /// Why this computer has no entitlement though someone is signed in, in the site's words:
    /// the account already has its five computers, for one.
    pub problem: Option<String>,
}

/// The subscription, as the site keeps it. Times are seconds since 1970.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
pub struct AccountBilling {
    /// Stripe's word for the subscription, or `none`.
    pub status: String,
    /// `month` or `year`.
    pub interval: Option<String>,
    pub period_end: Option<i64>,
    /// When the plan ends because it was cancelled.
    pub cancel_at: Option<i64>,
    /// A payment failed: when the limit drops if none goes through.
    pub grace_ends: Option<i64>,
    /// There is something for Stripe's portal to show.
    pub can_manage: bool,
    /// Payments are set up on the site. Without them there is nothing to buy or manage.
    pub available: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
pub struct AccountComputer {
    /// The tag the site knows it by; what `account_forget` takes.
    pub id: String,
    pub name: String,
    /// Seconds since 1970.
    pub last_seen: i64,
    /// It is this computer.
    pub this: bool,
}

/// The account as last heard, and what the entitlement in force says.
#[derive(Default)]
pub struct Account(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    status: AccountStatus,
    /// The plan and limit of the entitlement in force, and when it was signed.
    entitled: Option<(String, u32, Instant)>,
    /// The loop that renews the entitlement is running.
    renewing: bool,
    /// When the site last said it has no accounts.
    none_at: Option<Instant>,
}

fn lock(account: &Account) -> std::sync::MutexGuard<'_, Inner> {
    account.0.lock().unwrap_or_else(PoisonError::into_inner)
}

fn failed(message: impl Into<String>) -> AppError {
    AppError::new(AppErrorCode::StorageUnavailable, message)
}

/// The site's summary of an account (`me`, `verify`), read for Settings. Anything missing reads
/// as nothing; a plan this build does not know reads as free, which is the least.
fn summary(said: &Value, this: &str) -> AccountStatus {
    let number = |value: &Value| {
        value
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(0)
    };
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    let billing = &said["billing"];
    AccountStatus {
        available: true,
        signed_in: true,
        email: text(&said["account"]["email"]),
        plan: match said["plan"].as_str() {
            Some("plus") => "plus".into(),
            _ => "free".into(),
        },
        limit: number(&said["limit"]),
        free_limit: number(&said["freeLimit"]),
        paywall_from: said["paywallFrom"].as_i64(),
        plus_limit: number(&said["plusLimit"]),
        billing: AccountBilling {
            status: text(&billing["status"]),
            interval: billing["interval"]
                .as_str()
                .filter(|interval| matches!(*interval, "month" | "year"))
                .map(str::to_owned),
            period_end: billing["periodEnd"].as_i64(),
            cancel_at: billing["cancelAt"].as_i64(),
            grace_ends: billing["graceEnds"].as_i64(),
            can_manage: billing["canManage"] == json!(true),
            available: billing["available"] == json!(true),
        },
        computers: said["computers"]
            .as_array()
            .map(|computers| {
                computers
                    .iter()
                    .take(16)
                    .map(|computer| AccountComputer {
                        id: text(&computer["rid"]),
                        name: text(&computer["name"]),
                        last_seen: computer["last_seen"].as_i64().unwrap_or(0),
                        this: computer["rid"].as_str() == Some(this),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        max_computers: number(&said["maxComputers"]),
        problem: None,
    }
}

/// Whether `url` is a page of Stripe's: the only kind this file sends the browser to.
fn stripe_page(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !host.contains(['@', ':', '\\'])
        && host
            .strip_suffix("stripe.com")
            .is_some_and(|before| before.is_empty() || before.ends_with('.'))
        && url.len() <= 2048
        && !url.chars().any(|c| c.is_control() || c.is_whitespace())
}

/// An email address worth sending: the site decides whether it is one.
fn email_typed(email: &str) -> Result<String, AppError> {
    let email = email.trim();
    if email.len() < 3 || email.len() > 254 || !email.contains('@') {
        return Err(AppError::invalid_argument("Type your email address."));
    }
    Ok(email.to_owned())
}

/// The six digits of a code, however they were typed or pasted.
fn code_typed(code: &str) -> Result<String, AppError> {
    let digits: String = code.chars().filter(char::is_ascii_digit).collect();
    if digits.len() != 6 {
        return Err(AppError::invalid_argument("The code is six digits."));
    }
    Ok(digits)
}

/// What the site said went wrong, as it said it, or a plain sentence when it said nothing
/// readable. The site's sentences are written for a person.
fn refusal(status: u16, body: &Value) -> AppError {
    let said = body["error"].as_str().filter(|said| {
        !said.is_empty() && said.len() <= 300 && !said.chars().any(char::is_control)
    });
    match said {
        Some(said) => failed(said),
        None => failed(format!("The site answered {status}. Try again.")),
    }
}

/// Where the account is asked for: the site this copy's relay belongs to, and this computer.
struct Site {
    origin: String,
    /// This computer, as the site and the relay know it.
    tag: String,
    service: Service,
}

impl Site {
    fn of(app: &tauri::AppHandle) -> Result<Self, AppError> {
        let service = crate::remote::service(app)?;
        Ok(Self {
            origin: crate::remote::origins().1,
            tag: service.room_tag(),
            service,
        })
    }

    /// One call. The status and the JSON it came with; a failure to reach the site at all is
    /// the only error.
    async fn call(
        &self,
        method: reqwest::Method,
        route: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> Result<(u16, Value), AppError> {
        // A site on this machine, in a development build only, may be plain HTTP.
        let local = cfg!(debug_assertions)
            && (self.origin.starts_with("http://127.0.0.1:")
                || self.origin.starts_with("http://localhost:"));
        let client = reqwest::Client::builder()
            .https_only(!local)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(TIMEOUT)
            .user_agent(concat!("ghost/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|_| failed("The request could not be made."))?;
        let mut request = client.request(method, format!("{}/api/account/v1/{route}", self.origin));
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        if let Some(body) = body {
            request = request
                .header("content-type", "application/json")
                .body(body.to_string());
        }
        let unreachable = || failed("Ghost's site could not be reached. Check the connection.");
        let response = request.send().await.map_err(|_| unreachable())?;
        let status = response.status().as_u16();
        if response
            .content_length()
            .is_some_and(|length| length > MAX_ANSWER as u64)
        {
            return Err(failed("The site's answer was too large."));
        }
        let bytes = response.bytes().await.map_err(|_| unreachable())?;
        if bytes.len() > MAX_ANSWER {
            return Err(failed("The site's answer was too large."));
        }
        Ok((
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        ))
    }

    fn entry(&self, what: &str) -> Option<TokenEntry> {
        TokenEntry::new(&format!(
            "ghost-account:{what}:{}:{}",
            self.origin, self.tag
        ))
        .ok()
    }

    /// What is kept under `what` (`session` or `entitlement`), off the async threads.
    async fn kept(&self, what: &'static str) -> Option<String> {
        let entry = self.entry(what)?;
        tokio::task::spawn_blocking(move || {
            let bytes = NativeTokens::new().ok()?.load(&entry).ok()??;
            let text = std::str::from_utf8(&bytes).ok()?.to_owned();
            (!text.is_empty() && text.len() <= MAX_KEPT).then_some(text)
        })
        .await
        .ok()
        .flatten()
    }

    /// Keeps `value` under `what`, or forgets it. Whether it was kept.
    async fn keep(&self, what: &'static str, value: Option<String>) -> bool {
        let Some(entry) = self.entry(what) else {
            return false;
        };
        tokio::task::spawn_blocking(move || {
            let Ok(tokens) = NativeTokens::new() else {
                return false;
            };
            match value {
                Some(value) if value.len() <= MAX_KEPT => {
                    tokens.save(&entry, value.as_bytes()).is_ok()
                }
                Some(_) => false,
                None => tokens.remove(&entry).is_ok(),
            }
        })
        .await
        .unwrap_or(false)
    }
}

/// Keeps what was heard and tells Settings when it differs from what it showed.
fn settle(app: &tauri::AppHandle, status: AccountStatus) -> AccountStatus {
    if let Some(account) = app.try_state::<Account>() {
        let changed = {
            let mut inner = lock(&account);
            let changed = inner.status != status;
            inner.status = status.clone();
            changed
        };
        if changed {
            let _ = app.emit(ACCOUNT_CHANGED, &status);
        }
    }
    status
}

/// Nobody is signed in here any more: the session and the entitlement are forgotten, and the
/// relay is shown none from now on.
async fn forget(app: &tauri::AppHandle, site: &Site) {
    site.keep("session", None).await;
    site.keep("entitlement", None).await;
    site.service.set_entitlement(None);
    if let Some(account) = app.try_state::<Account>() {
        lock(&account).entitled = None;
    }
}

/// Asks the site for this computer's entitlement and shows it to the relay. `Err` is the site's
/// own sentence for why there is none: Settings shows it.
async fn entitle(app: &tauri::AppHandle, site: &Site, token: &str) -> Result<(), String> {
    let name = site.service.status().host_name;
    let (status, body) = site
        .call(
            reqwest::Method::POST,
            "entitlement",
            Some(token),
            Some(json!({ "computer": site.tag, "name": name })),
        )
        .await
        .map_err(|error| error.message)?;
    let entitlement = body["entitlement"].as_str().filter(|entitlement| {
        status == 200
            && entitlement.len() <= MAX_KEPT
            && entitlement.bytes().all(|b| b.is_ascii_graphic())
    });
    let Some(entitlement) = entitlement else {
        return Err(refusal(status, &body).message);
    };
    site.keep("entitlement", Some(entitlement.to_owned())).await;
    site.service.set_entitlement(Some(entitlement.to_owned()));
    if let Some(account) = app.try_state::<Account>() {
        lock(&account).entitled = Some((
            body["plan"].as_str().unwrap_or_default().to_owned(),
            body["limit"]
                .as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .unwrap_or(0),
            Instant::now(),
        ));
    }
    Ok(())
}

/// Whether the entitlement in force still says what the account now says, and is fresh.
fn entitled(app: &tauri::AppHandle, status: &AccountStatus) -> bool {
    app.try_state::<Account>().is_some_and(|account| {
        lock(&account)
            .entitled
            .as_ref()
            .is_some_and(|(plan, limit, at)| {
                *plan == status.plan && *limit == status.limit && at.elapsed() < REFRESH
            })
    })
}

/// Asks the site how the account stands, and renews this computer's entitlement when it is
/// due or the plan changed. What could not be learned leaves what was known.
async fn refresh(app: &tauri::AppHandle) -> Result<AccountStatus, AppError> {
    let site = Site::of(app)?;
    let token = site.kept("session").await;
    let account = app.try_state::<Account>();
    // A site that just said it has no accounts is not asked again for a while.
    if token.is_none()
        && account.as_ref().is_some_and(|account| {
            lock(account)
                .none_at
                .is_some_and(|at| at.elapsed() < NONE_FOR)
        })
    {
        return Ok(settle(app, AccountStatus::default()));
    }
    let (status, body) = site
        .call(reqwest::Method::GET, "me", token.as_deref(), None)
        .await?;
    if let Some(account) = &account {
        lock(account).none_at = (status == 404).then(Instant::now);
    }
    let status = match (status, token) {
        // The site has no accounts: nothing is shown, and what is kept waits.
        (404, _) => AccountStatus::default(),
        (200, Some(token)) => {
            let mut heard = summary(&body, &site.tag);
            if !entitled(app, &heard)
                && let Err(why) = entitle(app, &site, &token).await
            {
                heard.problem = Some(why);
            }
            start_renewing(app);
            heard
        }
        // The session ended there (signed out elsewhere, the account deleted, ninety days).
        (401, Some(_)) => {
            forget(app, &site).await;
            AccountStatus {
                available: true,
                ..AccountStatus::default()
            }
        }
        (401, None) => AccountStatus {
            available: true,
            ..AccountStatus::default()
        },
        (other, _) => return Err(refusal(other, &body)),
    };
    Ok(settle(app, status))
}

/// Renews the entitlement for as long as someone is signed in. One loop an app.
fn start_renewing(app: &tauri::AppHandle) {
    let Some(account) = app.try_state::<Account>() else {
        return;
    };
    if std::mem::replace(&mut lock(&account).renewing, true) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(REFRESH).await;
            let signed_in = match refresh(&app).await {
                Ok(status) => status.signed_in,
                // The site was away: the entitlement kept counts for days. Try again later.
                Err(_) => true,
            };
            if !signed_in {
                if let Some(account) = app.try_state::<Account>() {
                    lock(&account).renewing = false;
                }
                return;
            }
        }
    });
}

/// At launch: when someone is signed in on this computer, the relay is shown the entitlement
/// kept from last time at once, and the site is asked for a newer one. A copy nobody signed
/// in to asks nothing.
pub(crate) fn setup(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let Ok(site) = Site::of(&app) else {
            return;
        };
        if site.kept("session").await.is_none() {
            return;
        }
        if let Some(entitlement) = site.kept("entitlement").await {
            site.service.set_entitlement(Some(entitlement));
        }
        let _ = refresh(&app).await;
    });
}

/// How the account stands, asked of the site now. Settings > Remote access asks when it opens
/// and when the window comes back to the front.
#[tauri::command]
#[specta::specta]
pub async fn account_status(app: tauri::AppHandle) -> Result<AccountStatus, AppError> {
    match refresh(&app).await {
        Ok(status) => Ok(status),
        // Unreachable: what was last known stands, so a signed-in account does not flicker out.
        Err(error) => match app
            .try_state::<Account>()
            .map(|account| lock(&account).status.clone())
        {
            Some(known) if known.available => Ok(known),
            _ => Err(error),
        },
    }
}

/// Mails a sign-in code to `email`. Signing up and signing in are the same step.
#[tauri::command]
#[specta::specta]
pub async fn account_start(app: tauri::AppHandle, email: String) -> Result<(), AppError> {
    let site = Site::of(&app)?;
    let email = email_typed(&email)?;
    let (status, body) = site
        .call(
            reqwest::Method::POST,
            "start",
            None,
            Some(json!({ "email": email })),
        )
        .await?;
    if status == 200 {
        Ok(())
    } else {
        Err(refusal(status, &body))
    }
}

/// Signs in with the code that was mailed. The session goes to the system's secure storage and
/// nowhere else.
#[tauri::command]
#[specta::specta]
pub async fn account_verify(
    app: tauri::AppHandle,
    email: String,
    code: String,
) -> Result<AccountStatus, AppError> {
    let site = Site::of(&app)?;
    let (email, code) = (email_typed(&email)?, code_typed(&code)?);
    let (status, body) = site
        .call(
            reqwest::Method::POST,
            "verify",
            None,
            Some(json!({ "email": email, "code": code })),
        )
        .await?;
    let token = body["token"].as_str().filter(|token| {
        status == 200 && token.len() <= 128 && token.bytes().all(|b| b.is_ascii_graphic())
    });
    let Some(token) = token else {
        return Err(refusal(status, &body));
    };
    if !site.keep("session", Some(token.to_owned())).await {
        // Without a place to keep it there is no staying signed in: end the session again.
        let _ = site
            .call(
                reqwest::Method::POST,
                "signout",
                Some(token),
                Some(json!({})),
            )
            .await;
        return Err(failed(
            "This computer's secure storage could not keep the sign-in. Nothing was saved.",
        ));
    }
    let mut heard = summary(&body, &site.tag);
    if let Err(why) = entitle(&app, &site, token).await {
        heard.problem = Some(why);
    }
    start_renewing(&app);
    Ok(settle(&app, heard))
}

/// Signs out: the session ends at the site and is forgotten here.
#[tauri::command]
#[specta::specta]
pub async fn account_sign_out(app: tauri::AppHandle) -> Result<AccountStatus, AppError> {
    let site = Site::of(&app)?;
    if let Some(token) = site.kept("session").await {
        // Best effort: forgotten here whether or not the site heard.
        let _ = site
            .call(
                reqwest::Method::POST,
                "signout",
                Some(&token),
                Some(json!({})),
            )
            .await;
    }
    forget(&app, &site).await;
    Ok(settle(
        &app,
        AccountStatus {
            available: true,
            ..AccountStatus::default()
        },
    ))
}

/// Opens one of Stripe's pages for the signed-in account in the browser: Checkout for
/// `interval` (`month` or `year`), or the portal when `interval` is none.
async fn stripe(app: &tauri::AppHandle, interval: Option<&str>) -> Result<(), AppError> {
    let site = Site::of(app)?;
    let token = site
        .kept("session")
        .await
        .ok_or_else(|| failed("Sign in first."))?;
    let (route, body) = match interval {
        Some(interval @ ("month" | "year")) => ("checkout", json!({ "interval": interval })),
        Some(_) => return Err(AppError::invalid_argument("Choose monthly or yearly.")),
        None => ("portal", json!({})),
    };
    let (status, body) = site
        .call(reqwest::Method::POST, route, Some(&token), Some(body))
        .await?;
    let url = body["url"].as_str().filter(|_| status == 200);
    let Some(url) = url else {
        return Err(refusal(status, &body));
    };
    if !stripe_page(url) {
        return Err(failed(
            "The site answered with a page that is not Stripe's. Nothing was opened.",
        ));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| failed("The browser could not be opened."))
}

/// Opens Stripe's Checkout for Ghost Plus in the browser.
#[tauri::command]
#[specta::specta]
pub async fn account_checkout(app: tauri::AppHandle, interval: String) -> Result<(), AppError> {
    stripe(&app, Some(&interval)).await
}

/// Opens Stripe's portal in the browser: invoices, the card, cancelling.
#[tauri::command]
#[specta::specta]
pub async fn account_portal(app: tauri::AppHandle) -> Result<(), AppError> {
    stripe(&app, None).await
}

/// Takes a computer off the account, freeing its place among the account's five.
#[tauri::command]
#[specta::specta]
pub async fn account_forget(
    app: tauri::AppHandle,
    computer: String,
) -> Result<AccountStatus, AppError> {
    let site = Site::of(&app)?;
    let token = site
        .kept("session")
        .await
        .ok_or_else(|| failed("Sign in first."))?;
    if computer.len() != 22
        || !computer
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::invalid_argument(
            "That is not a computer of this account.",
        ));
    }
    let (status, body) = site
        .call(
            reqwest::Method::POST,
            "forget",
            Some(&token),
            Some(json!({ "computer": computer })),
        )
        .await?;
    if status != 200 {
        return Err(refusal(status, &body));
    }
    refresh(&app).await
}

/// Deletes the account, which takes a fresh code mailed with `account_start`. The site ends
/// any subscription first; here the session is forgotten.
#[tauri::command]
#[specta::specta]
pub async fn account_delete(
    app: tauri::AppHandle,
    code: String,
) -> Result<AccountStatus, AppError> {
    let site = Site::of(&app)?;
    let token = site
        .kept("session")
        .await
        .ok_or_else(|| failed("Sign in first."))?;
    let code = code_typed(&code)?;
    let (status, body) = site
        .call(
            reqwest::Method::POST,
            "delete",
            Some(&token),
            Some(json!({ "code": code })),
        )
        .await?;
    if status != 200 {
        return Err(refusal(status, &body));
    }
    forget(&app, &site).await;
    Ok(settle(
        &app,
        AccountStatus {
            available: true,
            ..AccountStatus::default()
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sites_summary_is_read_and_a_strange_one_gives_no_more() {
        let said = json!({
            "account": { "id": "a1", "email": "person@example.com" },
            "plan": "plus", "limit": 25, "freeLimit": 3, "plusLimit": 25,
            "billing": {
                "status": "active", "interval": "month", "periodEnd": 1_798_842_324,
                "cancelAt": null, "graceEnds": null, "canManage": true
            },
            "computers": [
                { "rid": "aaaaaaaaaaaaaaaaaaaaaa", "name": "Studio", "last_seen": 5 },
                { "rid": "bbbbbbbbbbbbbbbbbbbbbb", "name": "Laptop", "last_seen": 3 }
            ],
            "maxComputers": 5
        });
        let read = summary(&said, "bbbbbbbbbbbbbbbbbbbbbb");
        assert!(read.available && read.signed_in);
        assert_eq!(
            (read.email.as_str(), read.plan.as_str(), read.limit),
            ("person@example.com", "plus", 25)
        );
        assert_eq!(
            (read.free_limit, read.plus_limit, read.max_computers),
            (3, 25, 5)
        );
        assert_eq!(read.billing.interval.as_deref(), Some("month"));
        assert_eq!(read.billing.period_end, Some(1_798_842_324));
        assert!(read.billing.can_manage && read.billing.cancel_at.is_none());
        // Nothing said about payments or a paywall is: no payments, no date.
        assert!(!read.billing.available);
        assert_eq!(read.paywall_from, None);
        let dated = summary(
            &json!({ "paywallFrom": 1_801_000_000, "billing": { "available": true } }),
            "x",
        );
        assert_eq!(dated.paywall_from, Some(1_801_000_000));
        assert!(dated.billing.available);
        assert_eq!(read.computers.len(), 2);
        assert!(!read.computers[0].this && read.computers[1].this);

        // A plan this build does not know is the free one, never more; a limit is the site's
        // number or nothing.
        let odd = summary(
            &json!({ "plan": "gold", "limit": "many", "billing": { "interval": "decade" } }),
            "x",
        );
        assert_eq!((odd.plan.as_str(), odd.limit), ("free", 0));
        assert_eq!(odd.billing.interval, None);
        assert!(odd.computers.is_empty());
    }

    #[test]
    fn only_stripes_own_pages_are_opened() {
        for url in [
            "https://checkout.stripe.com/c/pay/cs_test_a1#fid",
            "https://billing.stripe.com/p/session/test_1",
            "https://stripe.com/",
        ] {
            assert!(stripe_page(url), "{url}");
        }
        for url in [
            "http://checkout.stripe.com/c/pay",
            "https://checkout.stripe.com.example.com/c/pay",
            "https://examplestripe.com/pay",
            "https://stripe.com@example.com/pay",
            "https://example.com/?next=https://checkout.stripe.com",
            "https://checkout.stripe.com:8443/pay",
            "https://checkout.stripe.com/pay me",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "",
        ] {
            assert!(!stripe_page(url), "{url}");
        }
    }

    #[test]
    fn what_is_typed_is_checked_before_it_is_sent() {
        assert_eq!(
            email_typed("  person@example.com ").expect("email"),
            "person@example.com"
        );
        assert!(email_typed("person").is_err());
        assert!(email_typed(&format!("{}@example.com", "a".repeat(260))).is_err());
        assert_eq!(code_typed("123 456").expect("code"), "123456");
        assert_eq!(code_typed("123-456\n").expect("code"), "123456");
        assert!(code_typed("12345").is_err());
        assert!(code_typed("1234567").is_err());
    }

    #[test]
    fn a_refusal_is_the_sites_sentence_or_a_plain_one() {
        let said = refusal(
            429,
            &json!({ "error": "That address was sent three codes this hour." }),
        );
        assert_eq!(said.message, "That address was sent three codes this hour.");
        assert_eq!(
            refusal(502, &Value::Null).message,
            "The site answered 502. Try again."
        );
        // Nothing with control characters, and nothing long, is shown as the site's word.
        assert_eq!(
            refusal(400, &json!({ "error": "bad\u{1b}[31m" })).message,
            "The site answered 400. Try again."
        );
        assert_eq!(
            refusal(400, &json!({ "error": "x".repeat(400) })).message,
            "The site answered 400. Try again."
        );
    }
}
