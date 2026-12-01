//! Ghost Plus on Stripe (owner, 1 December 2026: Stripe Billing and Invoicing): what is sent to
//! Stripe, and what is believed of what comes back.
//!
//! The shape follows Stripe's own plan for this business (its implementation planner, accepted
//! 1 December 2026) and its billing rules: a subscription is bought on Stripe's hosted Checkout
//! and managed in Stripe's Customer Portal, so no card ever touches this site; one Product with
//! a monthly and a yearly Price, found by lookup key so the sandbox and the live account need no
//! ids here; no `payment_method_types`, so Stripe offers what the Dashboard allows; and webhooks
//! are how the site learns anything, never the page a buyer returns to.
//!
//! Who may do what, and how it is checked:
//! - **Only Stripe may change an account's plan.** A webhook is believed only with a signature
//!   made with this endpoint's secret (`STRIPE_WEBHOOK_SECRET`), no older than five minutes.
//! - **An event is a nudge, not a fact.** Whatever it says, the site then reads the customer's
//!   subscriptions from Stripe itself and keeps that. Events arriving late, twice or out of
//!   order cannot leave a wrong plan behind, and a forged body could at most cause a read.
//! - **An account is found by its Stripe Customer id**, kept in the site's own table when the
//!   customer is made. Metadata is never trusted to say whose money it is.
//! - **A dispute, an early fraud warning or a full refund ends the plan at once**: the
//!   subscription is cancelled at Stripe, then read back like any other change.
//! - **Ids from Stripe go into addresses only after a check** that they are ids and nothing
//!   else, and a page address from Stripe is opened only if it is Stripe's.
//!
//! Everything here is plain logic; the Worker (`web_account.rs`) makes the requests.

use serde_json::Value;

use crate::account::{Billing, hmac};
use crate::admin::{hex, same};

/// The API version every request names, and the one the webhook endpoint is made with, so what
/// comes back has the shape this file reads.
pub const API_VERSION: &str = "2026-11-18.endive";
/// The label Stripe's Dashboard groups this checkout flow's sessions under.
pub const INTEGRATION: &str = "ghost_plus_desktop_qkzvhwtr";
/// How old a webhook's signature may be.
pub const SIGNATURE_SECONDS: i64 = 5 * 60;
/// The largest webhook body read: Stripe's events are a few kilobytes.
pub const MAX_EVENT: usize = 256 * 1024;

pub type Refusal = &'static str;

// --------------------------------------------------------------------------------- signatures

/// Checks a `Stripe-Signature` header (`t=<seconds>,v1=<hex>[,v1=<hex>]`) over the body exactly
/// as it arrived: HMAC-SHA256 of `<t>.<body>` with the endpoint's secret.
pub fn verify(secret: &str, header: Option<&str>, body: &[u8], now: i64) -> Result<(), Refusal> {
    const REFUSED: Refusal = "That did not come from Stripe.";
    if secret.is_empty() {
        return Err(REFUSED);
    }
    let header = header.ok_or(REFUSED)?;
    let mut time = None;
    let mut signatures = Vec::new();
    for part in header.split(',').take(16) {
        match part.trim().split_once('=') {
            Some(("t", value)) => time = value.parse::<i64>().ok(),
            Some(("v1", value)) => signatures.push(value),
            _ => {}
        }
    }
    let time = time.ok_or(REFUSED)?;
    if (now - time).abs() > SIGNATURE_SECONDS {
        return Err(REFUSED);
    }
    let mut signed = time.to_string().into_bytes();
    signed.push(b'.');
    signed.extend_from_slice(body);
    let expected = hex(&hmac(secret.as_bytes(), &signed));
    // Every candidate is compared, so the time taken does not say which one matched.
    if signatures.iter().fold(false, |found, one| {
        found | same(one.as_bytes(), expected.as_bytes())
    }) {
        Ok(())
    } else {
        Err(REFUSED)
    }
}

// ---------------------------------------------------------------------------------------- ids

/// A Stripe id of the kind `prefix` names (`cus_`, `sub_`, `ch_`, `evt_`, `price_`): the prefix,
/// then letters, digits and underscores. Anything else is not put into an address.
pub fn id<'a>(value: &'a str, prefix: &str) -> Option<&'a str> {
    let rest = value.strip_prefix(prefix)?;
    (!rest.is_empty()
        && value.len() <= 255
        && rest
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_'))
    .then_some(value)
}

/// A field that is an id, or an expanded object holding one.
fn id_in<'a>(value: &'a Value, prefix: &str) -> Option<&'a str> {
    let text = value
        .as_str()
        .or_else(|| value.get("id").and_then(Value::as_str))?;
    id(text, prefix)
}

// ------------------------------------------------------------------------------------- events

/// The events the endpoint is subscribed to. The first group is the subscription's life; the
/// second is money leaving again.
pub const EVENTS: &[&str] = &[
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "customer.subscription.paused",
    "customer.subscription.resumed",
    "invoice.paid",
    "invoice.payment_failed",
    "charge.refunded",
    "charge.dispute.created",
    "radar.early_fraud_warning.created",
];

/// What the site takes from a webhook: which event, and whose it is. Nothing else in the body
/// is used; the subscription's state is read from Stripe afterwards.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Event {
    pub id: String,
    pub kind: String,
    /// The Stripe Customer, when the event's object names one.
    pub customer: Option<String>,
    /// The charge a dispute or fraud warning is about: its customer has to be looked up.
    pub charge: Option<String>,
    /// Whether this event ends the plan at once: a dispute, a fraud warning, a full refund.
    pub ends_plan: bool,
}

/// Reads an event, or `None` for a body that is not one this endpoint handles.
pub fn event(body: &Value) -> Option<Event> {
    let event_id = id(body.get("id")?.as_str()?, "evt_")?;
    let kind = body.get("type")?.as_str()?;
    if !EVENTS.contains(&kind) {
        return None;
    }
    let object = body.get("data")?.get("object")?;
    let customer = object
        .get("customer")
        .and_then(|value| id_in(value, "cus_"))
        .map(str::to_owned);
    let (charge, ends_plan) = match kind {
        "charge.dispute.created" | "radar.early_fraud_warning.created" => (
            object
                .get("charge")
                .and_then(|value| id_in(value, "ch_"))
                .map(str::to_owned),
            true,
        ),
        // A part refund (a goodwill credit) leaves the plan alone.
        "charge.refunded" => (
            None,
            object.get("refunded").and_then(Value::as_bool) == Some(true),
        ),
        _ => (None, false),
    };
    Some(Event {
        id: event_id.to_owned(),
        kind: kind.to_owned(),
        customer,
        charge,
        ends_plan,
    })
}

/// The customer a charge belongs to, from Stripe's answer to reading the charge.
pub fn charge_customer(charge: &Value) -> Option<String> {
    charge
        .get("customer")
        .and_then(|value| id_in(value, "cus_"))
        .map(str::to_owned)
}

// ------------------------------------------------------------------------------ subscriptions

/// A customer's subscription as Stripe lists it, cut down to what the site keeps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Subscription {
    /// Stripe's status, or `none` when the customer has no subscription at all.
    pub status: String,
    pub id: Option<String>,
    pub period_end: Option<i64>,
    pub cancel_at: Option<i64>,
    /// `month` or `year`.
    pub interval: Option<String>,
}

fn rank(status: &str) -> u8 {
    match status {
        "active" | "trialing" => 3,
        "past_due" => 2,
        _ => 1,
    }
}

/// The subscription that decides the plan, from Stripe's list of all of a customer's
/// subscriptions: a paid one before a failing one before an ended one, the newest among equals.
/// `None` when the answer is not a list, so a broken answer changes nothing.
pub fn subscription(list: &Value) -> Option<Subscription> {
    let all = list.get("data")?.as_array()?;
    let best = all
        .iter()
        .filter_map(|one| Some((one, one.get("status")?.as_str()?)))
        .max_by_key(|(one, status)| {
            (
                rank(status),
                one.get("created").and_then(Value::as_i64).unwrap_or(0),
            )
        });
    let Some((one, status)) = best else {
        return Some(Subscription {
            status: "none".into(),
            id: None,
            period_end: None,
            cancel_at: None,
            interval: None,
        });
    };
    let item = one
        .get("items")
        .and_then(|items| items.get("data"))
        .and_then(|data| data.get(0));
    // Since the 2025 API the period is on the item; before that it was on the subscription.
    let period_end = item
        .and_then(|item| item.get("current_period_end"))
        .or_else(|| one.get("current_period_end"))
        .and_then(Value::as_i64);
    let cancel_at = one.get("cancel_at").and_then(Value::as_i64).or_else(|| {
        (one.get("cancel_at_period_end").and_then(Value::as_bool) == Some(true))
            .then_some(period_end)
            .flatten()
    });
    let interval = item
        .and_then(|item| item.get("price"))
        .and_then(|price| price.get("recurring"))
        .and_then(|recurring| recurring.get("interval"))
        .and_then(Value::as_str)
        .filter(|interval| matches!(*interval, "month" | "year"))
        .map(str::to_owned);
    Some(Subscription {
        status: status.chars().take(32).collect(),
        id: one
            .get("id")
            .and_then(Value::as_str)
            .and_then(|value| id(value, "sub_"))
            .map(str::to_owned),
        period_end,
        cancel_at,
        interval,
    })
}

/// What is kept after reading a subscription. A failing payment remembers when it first failed,
/// so its week of grace does not start again with every retry.
pub fn kept(previous: &Billing, read: &Subscription, now: i64) -> Billing {
    Billing {
        status: read.status.clone(),
        period_end: read.period_end,
        cancel_at: read.cancel_at,
        past_due_since: (read.status == "past_due").then(|| previous.past_due_since.unwrap_or(now)),
    }
}

// ----------------------------------------------------------------------------------- requests

/// `application/x-www-form-urlencoded`, as Stripe's API takes its parameters.
pub fn form(pairs: &[(&str, &str)]) -> String {
    let encode = |text: &str| {
        let mut out = String::with_capacity(text.len());
        for byte in text.bytes() {
            if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
                out.push(char::from(byte));
            } else {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
        out
    };
    pairs
        .iter()
        .map(|(key, value)| format!("{}={}", encode(key), encode(value)))
        .collect::<Vec<_>>()
        .join("&")
}

/// The Price's lookup key for a billing interval the app may ask for.
pub fn lookup_key(interval: &str) -> Option<&'static str> {
    match interval {
        "month" => Some("ghost_plus_monthly"),
        "year" => Some("ghost_plus_yearly"),
        _ => None,
    }
}

/// The pages a buyer comes back to, on the site the request came to.
pub struct Pages {
    pub done: String,
    pub back: String,
}

pub fn pages(site: &str) -> Pages {
    Pages {
        done: format!("https://{site}/plus/done"),
        back: format!("https://{site}/plus"),
    }
}

/// A new Customer for an account.
pub fn customer_form(email: &str, account: &str) -> String {
    form(&[("email", email), ("metadata[ghost_account]", account)])
}

/// A Checkout Session that starts the subscription. No `payment_method_types`: Stripe offers
/// what the Dashboard allows. Whether Stripe is the merchant of record (Managed Payments) is the
/// Stripe account's own setting and is not said here.
pub fn checkout_form(customer: &str, price: &str, account: &str, pages: &Pages) -> String {
    form(&[
        ("mode", "subscription"),
        ("customer", customer),
        ("client_reference_id", account),
        ("line_items[0][price]", price),
        ("line_items[0][quantity]", "1"),
        ("success_url", &pages.done),
        ("cancel_url", &pages.back),
        ("subscription_data[metadata][ghost_account]", account),
        ("integration_identifier", INTEGRATION),
    ])
}

/// A Customer Portal session, where a subscription is managed, cancelled and its invoices read.
pub fn portal_form(customer: &str, pages: &Pages) -> String {
    form(&[("customer", customer), ("return_url", &pages.back)])
}

/// The query that finds a Price by its lookup key.
pub fn price_query(lookup: &str) -> String {
    form(&[
        ("lookup_keys[]", lookup),
        ("active", "true"),
        ("limit", "1"),
    ])
}

/// The query that lists every subscription a customer has or had.
pub fn subscriptions_query(customer: &str) -> String {
    form(&[("customer", customer), ("status", "all"), ("limit", "20")])
}

// ------------------------------------------------------------------------------------ answers

/// The id of the object Stripe answered with.
pub fn answered_id(answer: &Value, prefix: &str) -> Option<String> {
    id(answer.get("id")?.as_str()?, prefix).map(str::to_owned)
}

/// The first Price of a list.
pub fn first_price(list: &Value) -> Option<String> {
    answered_id(list.get("data")?.get(0)?, "price_")
}

/// The page Stripe answered with, if it is Stripe's: `https://<name>.stripe.com/...`. The app
/// opens this in the person's browser, so nothing else is passed on.
pub fn page(answer: &Value) -> Option<String> {
    let url = answer.get("url")?.as_str()?;
    let rest = url.strip_prefix("https://")?;
    let host = rest.split(['/', '?', '#']).next()?;
    (url.len() <= 2048
        && host.ends_with(".stripe.com")
        && host
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.'))
        && !url
            .bytes()
            .any(|byte| byte.is_ascii_control() || byte == b' '))
    .then(|| url.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Made here, never a real secret: the shape of Stripe's (`whsec_` and letters) is not needed.
    fn secret() -> String {
        ["endpoint", "secret", "for", "tests"].join("-")
    }

    fn signed(secret: &str, time: i64, body: &[u8]) -> String {
        let mut input = time.to_string().into_bytes();
        input.push(b'.');
        input.extend_from_slice(body);
        hex(&hmac(secret.as_bytes(), &input))
    }

    #[test]
    fn a_webhook_is_believed_only_with_this_endpoints_fresh_signature() {
        let body = br#"{"id":"evt_1","type":"invoice.paid"}"#;
        let now = 1_800_000_000;
        let good = signed(&secret(), now, body);
        let header = format!("t={now},v1={good}");
        assert_eq!(verify(&secret(), Some(&header), body, now), Ok(()));
        // While a secret is being rolled Stripe sends two; either is enough, in any order.
        let two = format!("t={now},v1={},v1={good},v0=old", "0".repeat(64));
        assert_eq!(verify(&secret(), Some(&two), body, now), Ok(()));
        assert_eq!(verify(&secret(), Some(&header), body, now + 299), Ok(()));

        let refused: [(&str, Option<String>, &[u8], i64); 9] = [
            ("no header", None, body, now),
            ("empty header", Some(String::new()), body, now),
            ("no time", Some(format!("v1={good}")), body, now),
            ("no signature", Some(format!("t={now}")), body, now),
            ("another body", Some(header.clone()), b"{}", now),
            ("too old", Some(header.clone()), body, now + 301),
            ("from the future", Some(header.clone()), body, now - 301),
            (
                "another time than was signed",
                Some(format!("t={},v1={good}", now + 1)),
                body,
                now,
            ),
            (
                "another endpoint's secret",
                Some(format!("t={now},v1={}", signed("someone else", now, body))),
                body,
                now,
            ),
        ];
        for (why, header, body, at) in refused {
            assert!(
                verify(&secret(), header.as_deref(), body, at).is_err(),
                "{why}"
            );
        }
        // No secret set: nothing is believed, a signature made with an empty one included.
        let empty = format!("t={now},v1={}", signed("", now, body));
        assert!(verify("", Some(&empty), body, now).is_err());
    }

    #[test]
    fn only_an_id_is_an_id() {
        assert_eq!(id("cus_VjQM0cqYRZg1TI", "cus_"), Some("cus_VjQM0cqYRZg1TI"));
        assert_eq!(id("sub_1Uhx_test", "sub_"), Some("sub_1Uhx_test"));
        for refused in [
            "",
            "cus_",
            "sub_1Uhx",
            "cus_../subscriptions",
            "cus_a/b",
            "cus_a?expand[]=x",
            "cus_a b",
            "cus_é",
        ] {
            assert_eq!(id(refused, "cus_"), None, "{refused:?}");
        }
        assert_eq!(id(&format!("cus_{}", "a".repeat(300)), "cus_"), None);
    }

    #[test]
    fn an_event_gives_its_kind_and_whose_it_is() {
        // The shape Stripe sent for a paid invoice on 1 December 2026 (2026-11-18.endive), cut.
        let paid = json!({
            "id": "evt_1UhxVhI8dRVOGk5DFLQiEZfV", "object": "event",
            "api_version": "2026-11-18.endive", "type": "invoice.paid",
            "data": {"object": {"id": "in_1", "object": "invoice", "customer": "cus_VjQM0cqYRZg1TI",
                "parent": {"subscription_details": {"subscription": "sub_1"}}, "status": "paid"}}
        });
        assert_eq!(
            event(&paid),
            Some(Event {
                id: "evt_1UhxVhI8dRVOGk5DFLQiEZfV".into(),
                kind: "invoice.paid".into(),
                customer: Some("cus_VjQM0cqYRZg1TI".into()),
                charge: None,
                ends_plan: false,
            })
        );
        // An expanded customer is read as its id.
        let expanded = json!({"id": "evt_2", "type": "customer.subscription.updated",
            "data": {"object": {"customer": {"id": "cus_9", "email": "kept nowhere"}}}});
        assert_eq!(event(&expanded).unwrap().customer.as_deref(), Some("cus_9"));
        // A dispute names a charge, not a customer, and ends the plan.
        let dispute = json!({"id": "evt_3", "type": "charge.dispute.created",
            "data": {"object": {"id": "du_1", "charge": "ch_3Abc", "reason": "fraudulent"}}});
        let read = event(&dispute).unwrap();
        assert_eq!(
            (read.customer, read.charge.as_deref(), read.ends_plan),
            (None, Some("ch_3Abc"), true)
        );
        let warning = json!({"id": "evt_4", "type": "radar.early_fraud_warning.created",
            "data": {"object": {"charge": {"id": "ch_3Abc"}}}});
        assert!(event(&warning).unwrap().ends_plan);
        // A full refund ends the plan; a part refund does not.
        let refund = |whole: bool| {
            json!({"id": "evt_5", "type": "charge.refunded",
            "data": {"object": {"id": "ch_1", "customer": "cus_9", "refunded": whole}}})
        };
        assert!(event(&refund(true)).unwrap().ends_plan);
        assert!(!event(&refund(false)).unwrap().ends_plan);

        for refused in [
            json!({}),
            json!({"id": "evt_1", "type": "invoice.paid"}),
            json!({"id": "evt_1", "type": "customer.created", "data": {"object": {}}}),
            json!({"id": "not an event id", "type": "invoice.paid", "data": {"object": {}}}),
            json!({"id": 7, "type": "invoice.paid", "data": {"object": {}}}),
        ] {
            assert_eq!(event(&refused), None, "{refused}");
        }
        // An id that is not one is dropped, not passed on.
        let odd = json!({"id": "evt_6", "type": "invoice.paid",
            "data": {"object": {"customer": "cus_x/../y"}}});
        assert_eq!(event(&odd).unwrap().customer, None);
        assert_eq!(
            charge_customer(&json!({"customer": "cus_9"})).as_deref(),
            Some("cus_9")
        );
        assert_eq!(charge_customer(&json!({"customer": null})), None);
    }

    /// A subscription as Stripe returned one on 1 December 2026, cut to what is read.
    fn listed(status: &str, created: i64, extra: Value) -> Value {
        let mut one = json!({
            "id": format!("sub_{created}"), "object": "subscription", "status": status,
            "created": created, "cancel_at": null, "cancel_at_period_end": false,
            "customer": "cus_VjQM0cqYRZg1TI",
            "items": {"object": "list", "data": [{
                "id": "si_1", "current_period_end": 1_798_834_722i64,
                "current_period_start": 1_796_156_322i64,
                "price": {"id": "price_1", "lookup_key": "ghost_plus_monthly",
                    "recurring": {"interval": "month", "interval_count": 1}}
            }]}
        });
        for (key, value) in extra.as_object().cloned().unwrap_or_default() {
            one[key] = value;
        }
        one
    }

    #[test]
    fn the_subscription_that_decides_is_read_from_the_whole_list() {
        let read =
            subscription(&json!({"object": "list", "data": [listed("active", 10, json!({}))]}))
                .unwrap();
        assert_eq!(
            read,
            Subscription {
                status: "active".into(),
                id: Some("sub_10".into()),
                period_end: Some(1_798_834_722),
                cancel_at: None,
                interval: Some("month".into()),
            }
        );
        // No subscription at all is an answer; something that is not a list is not.
        assert_eq!(
            subscription(&json!({"object": "list", "data": []}))
                .unwrap()
                .status,
            "none"
        );
        assert_eq!(subscription(&json!({"error": {"message": "no"}})), None);
        assert_eq!(subscription(&json!({"data": "nope"})), None);
        // An old cancelled one beside a new paid one: the paid one decides, wherever it sits.
        let both = json!({"data": [
            listed("active", 20, json!({})), listed("canceled", 30, json!({})),
        ]});
        assert_eq!(subscription(&both).unwrap().id.as_deref(), Some("sub_20"));
        // A failing one beats an ended one, and the newest of two alike wins.
        let failing = json!({"data": [
            listed("canceled", 50, json!({})), listed("past_due", 40, json!({})),
        ]});
        assert_eq!(subscription(&failing).unwrap().status, "past_due");
        let two =
            json!({"data": [listed("canceled", 1, json!({})), listed("canceled", 2, json!({}))]});
        assert_eq!(subscription(&two).unwrap().id.as_deref(), Some("sub_2"));
        // Cancelled in the portal: it runs to the period's end, which is when it is set to end.
        let ending = json!({"data": [listed("active", 5, json!({"cancel_at_period_end": true}))]});
        assert_eq!(
            subscription(&ending).unwrap().cancel_at,
            Some(1_798_834_722)
        );
        let dated = json!({"data": [listed("active", 5, json!({"cancel_at": 1_797_000_000i64}))]});
        assert_eq!(subscription(&dated).unwrap().cancel_at, Some(1_797_000_000));
        // The period on the subscription itself, as older API versions had it.
        let older = json!({"data": [{"id": "sub_7", "status": "active", "created": 1,
            "current_period_end": 99, "items": {"data": []}}]});
        assert_eq!(subscription(&older).unwrap().period_end, Some(99));
    }

    #[test]
    fn a_failing_payment_keeps_the_day_it_first_failed() {
        let read = |status: &str| Subscription {
            status: status.into(),
            id: None,
            period_end: Some(5),
            cancel_at: None,
            interval: None,
        };
        let first = kept(&Billing::default(), &read("past_due"), 1_000);
        assert_eq!(first.past_due_since, Some(1_000));
        // A retry a day later does not start the week again.
        let again = kept(&first, &read("past_due"), 90_000);
        assert_eq!(again.past_due_since, Some(1_000));
        // Paid again: forgotten, so a later failure starts a new week.
        let paid = kept(&again, &read("active"), 100_000);
        assert_eq!(
            (paid.status.as_str(), paid.past_due_since),
            ("active", None)
        );
        assert_eq!(paid.period_end, Some(5));
    }

    #[test]
    fn requests_are_spelled_as_stripe_takes_them() {
        assert_eq!(
            form(&[("line_items[0][price]", "price_1"), ("a b", "c&d=e/é")]),
            "line_items%5B0%5D%5Bprice%5D=price_1&a%20b=c%26d%3De%2F%C3%A9"
        );
        let pages = pages("preview.onghost.dev");
        let checkout = checkout_form("cus_1", "price_1", "account-1", &pages);
        for part in [
            "mode=subscription",
            "customer=cus_1",
            "client_reference_id=account-1",
            "line_items%5B0%5D%5Bprice%5D=price_1",
            "line_items%5B0%5D%5Bquantity%5D=1",
            "success_url=https%3A%2F%2Fpreview.onghost.dev%2Fplus%2Fdone",
            "cancel_url=https%3A%2F%2Fpreview.onghost.dev%2Fplus",
            "subscription_data%5Bmetadata%5D%5Bghost_account%5D=account-1",
            "integration_identifier=ghost_plus_desktop_qkzvhwtr",
        ] {
            assert!(checkout.contains(part), "{part} in {checkout}");
        }
        // Stripe chooses the payment methods; naming them here would lock others out.
        assert!(!checkout.contains("payment_method_types"));
        assert_eq!(
            portal_form("cus_1", &pages),
            "customer=cus_1&return_url=https%3A%2F%2Fpreview.onghost.dev%2Fplus"
        );
        assert_eq!(
            customer_form("a+b@example.com", "account-1"),
            "email=a%2Bb%40example.com&metadata%5Bghost_account%5D=account-1"
        );
        assert_eq!(
            price_query("ghost_plus_yearly"),
            "lookup_keys%5B%5D=ghost_plus_yearly&active=true&limit=1"
        );
        assert_eq!(lookup_key("month"), Some("ghost_plus_monthly"));
        assert_eq!(lookup_key("year"), Some("ghost_plus_yearly"));
        assert_eq!(lookup_key("week"), None);
    }

    #[test]
    fn only_stripes_own_page_is_passed_on() {
        let at = |url: &str| page(&json!({ "url": url }));
        assert!(at("https://checkout.stripe.com/c/pay/cs_test_a0#fid").is_some());
        assert!(at("https://billing.stripe.com/p/session/test_1").is_some());
        for refused in [
            "http://checkout.stripe.com/c/pay/x",
            "https://stripe.com.evil.example/c/pay/x",
            "https://evil.example/?https://checkout.stripe.com/",
            "https://checkout.stripe.com@evil.example/",
            "https://checkout.stripe.com.evil.example/",
            "https://checkout.stripe.com/a b",
            "javascript:alert(1)",
            "",
        ] {
            assert_eq!(at(refused), None, "{refused:?}");
        }
        assert_eq!(page(&json!({"url": 5})), None);
        assert_eq!(
            first_price(&json!({"data": [{"id": "price_1UhxUo"}]})).as_deref(),
            Some("price_1UhxUo")
        );
        assert_eq!(first_price(&json!({"data": []})), None);
        assert_eq!(
            answered_id(&json!({"id": "cus_1"}), "cus_").as_deref(),
            Some("cus_1")
        );
        assert_eq!(answered_id(&json!({"id": "sub_1"}), "cus_"), None);
    }
}
