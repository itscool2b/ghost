//! The Terms of Service and the Privacy Policy, which the owner edits on the site (owner,
//! 30 November 2026: "an admin panel ... should let me update the terms of service and privacy
//! policy directly on the website").
//!
//! Each document's text is the one the site was built with (`apps/web/app/legal/*.md`) until the
//! owner publishes an edit at `/admin`; from then on the newest edit is the text. An edit is kept
//! as a revision in the site's database, and the page is the prerendered one with the edit's text
//! put in its place, drawn by [`html`], which follows the site's own renderer
//! (`apps/web/app/legal/render.ts`) byte for byte, so a page reads the same whichever drew it.
//!
//! The documents share one version: their effective date, with `-2`, `-3` after it for a later
//! version effective the same day. An edit that is a material change takes a new version, which
//! every copy of Ghost reads from `/api/legal` and asks its person to accept (both documents
//! promise "an in-app notice" for material changes); an edit that is not (a typo, an address
//! filled in) keeps the version and the date.

use std::cmp::Ordering;
use std::fmt;

/// The documents as the site was built with them.
pub const TERMS: &str = include_str!("../../web/app/legal/terms.md");
pub const PRIVACY: &str = include_str!("../../web/app/legal/privacy.md");
/// Their version as built: `apps/web/app/legal/version.json`, which the pages read too.
const BUILT_VERSION: &str = include_str!("../../web/app/legal/version.json");

/// The longest text a document may have: several times either document's length today.
pub const MAX_BODY: usize = 200_000;

/// One of the two documents.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Doc {
    Terms,
    Privacy,
}

impl Doc {
    pub const ALL: [Doc; 2] = [Doc::Terms, Doc::Privacy];

    /// Its name in addresses, the database and the page's markers.
    pub fn name(self) -> &'static str {
        match self {
            Doc::Terms => "terms",
            Doc::Privacy => "privacy",
        }
    }

    pub fn parse(name: &str) -> Option<Doc> {
        Doc::ALL.into_iter().find(|doc| doc.name() == name)
    }

    /// The text the site was built with.
    pub fn built_in(self) -> &'static str {
        match self {
            Doc::Terms => TERMS,
            Doc::Privacy => PRIVACY,
        }
    }

    /// Its page's path, which serves the prerendered page at `/<name>`, `/<name>/` and
    /// `/<name>/index.html`.
    pub fn of_path(path: &str) -> Option<Doc> {
        let name = path.strip_prefix('/')?;
        let name = name
            .strip_suffix("/index.html")
            .or_else(|| name.strip_suffix('/'))
            .unwrap_or(name);
        Doc::parse(name)
    }
}

/// A calendar day.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Day {
    year: u16,
    month: u8,
    day: u8,
}

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

impl Day {
    /// `YYYY-MM-DD`, a day that exists.
    pub fn parse(text: &str) -> Option<Day> {
        let bytes = text.as_bytes();
        if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
            return None;
        }
        let number = |range: std::ops::Range<usize>| -> Option<u16> {
            let part = &text[range];
            part.bytes()
                .all(|b| b.is_ascii_digit())
                .then(|| part.parse().ok())
                .flatten()
        };
        let year = number(0..4)?;
        let month = u8::try_from(number(5..7)?).ok()?;
        let day = u8::try_from(number(8..10)?).ok()?;
        (year >= 2000 && (1..=12).contains(&month) && day >= 1 && day <= days_in(year, month))
            .then_some(Day { year, month, day })
    }

    /// The day in US Eastern time at `seconds` since 1970: the site's and the changelog's clock.
    pub fn eastern(seconds: i64) -> Day {
        let (day, _) = crate::count::eastern_day(seconds);
        Day::parse(&day).unwrap_or(Day {
            year: 2026,
            month: 1,
            day: 1,
        })
    }

    /// "November 29, 2026", as the documents and their pages write it.
    pub fn human(self) -> String {
        format!(
            "{} {}, {}",
            MONTHS[usize::from(self.month - 1)],
            self.day,
            self.year
        )
    }
}

impl fmt::Display for Day {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }
}

fn days_in(year: u16, month: u8) -> u8 {
    match month {
        4 | 6 | 9 | 11 => 30,
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => {
            29
        }
        2 => 28,
        _ => 31,
    }
}

/// The documents' version: the day they take effect, and which version of that day it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Version {
    pub day: Day,
    /// 1 for the first version effective that day; written `-2`, `-3` after the day for later ones.
    pub nth: u16,
}

impl Version {
    pub fn parse(text: &str) -> Option<Version> {
        let day = Day::parse(text.get(..10)?)?;
        let nth = match text.get(10..)? {
            "" => 1,
            rest => {
                let n = rest.strip_prefix('-')?;
                if n.is_empty() || n.starts_with('0') || !n.bytes().all(|b| b.is_ascii_digit()) {
                    return None;
                }
                n.parse().ok().filter(|n| *n >= 2)?
            }
        };
        Some(Version { day, nth })
    }

    /// The version the site was built with. A test holds `version.json` to one this reads, so the
    /// stand-in, the documents' version on the day the admin page came, is never what is served.
    pub fn built() -> Version {
        BUILT_VERSION
            .split('"')
            .find_map(Version::parse)
            .unwrap_or(Version {
                day: Day {
                    year: 2026,
                    month: 11,
                    day: 29,
                },
                nth: 1,
            })
    }

    /// The version a material change effective on `day` takes, after `current`: `day` itself, or
    /// the next of that day when `current` is already effective then. None when `day` is before
    /// `current`'s day: a version never goes back.
    pub fn next(current: Version, day: Day) -> Option<Version> {
        match day.cmp(&current.day) {
            Ordering::Less => None,
            Ordering::Equal => Some(Version {
                day,
                nth: current.nth.checked_add(1)?,
            }),
            Ordering::Greater => Some(Version { day, nth: 1 }),
        }
    }
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.day, self.nth).cmp(&(other.day, other.nth))
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.nth == 1 {
            write!(f, "{}", self.day)
        } else {
            write!(f, "{}-{}", self.day, self.nth)
        }
    }
}

// ----------------------------------------------------------------------------------- rendering

/// Escapes text for HTML as React does: `&`, `<`, `>`, `"` and `'`.
pub fn escape(text: &str, out: &mut String) {
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            c => out.push(c),
        }
    }
}

fn trim(text: &str) -> &str {
    text.trim_matches([' ', '\t', '\r', '\n'])
}

/// A document's text as HTML: `##` and `###` headings, paragraphs, `-` lists, `**bold**`,
/// `` `code` ``, `[text](address)` links and a line break where a line ends in two spaces. The
/// rules, and every byte of the output, are those of `apps/web/app/legal/render.ts`.
pub fn html(source: &str) -> String {
    let normal = source.replace("\r\n", "\n");
    let mut out = String::with_capacity(normal.len() + normal.len() / 4);
    let text = trim(&normal);
    // Blocks are split by two or more line ends in a row.
    let mut rest = text;
    loop {
        match rest.find("\n\n") {
            Some(at) => {
                block(&rest[..at], &mut out);
                rest = rest[at..].trim_start_matches('\n');
            }
            None => {
                block(rest, &mut out);
                break;
            }
        }
    }
    out
}

fn block(text: &str, out: &mut String) {
    if let Some(rest) = text.strip_prefix("### ") {
        out.push_str("<h3>");
        inline(rest, out);
        out.push_str("</h3>");
        return;
    }
    if let Some(rest) = text.strip_prefix("## ") {
        out.push_str("<h2>");
        inline(rest, out);
        out.push_str("</h2>");
        return;
    }
    let lines: Vec<&str> = text.split('\n').collect();
    if lines.iter().all(|line| line.starts_with("- ")) {
        out.push_str("<ul>");
        for line in &lines {
            out.push_str("<li>");
            inline(&line[2..], out);
            out.push_str("</li>");
        }
        out.push_str("</ul>");
        return;
    }
    out.push_str("<p>");
    for (index, line) in lines.iter().enumerate() {
        let hard = line.ends_with("  ");
        inline(if hard { &line[..line.len() - 2] } else { line }, out);
        if index + 1 < lines.len() {
            out.push_str(if hard { "<br/>" } else { " " });
        }
    }
    out.push_str("</p>");
}

/// Bold, code and links inside one line, found left to right, a character at a time.
fn inline(text: &str, out: &mut String) {
    let mut plain = 0;
    let mut at = 0;
    while at < text.len() {
        match token(text, at, out, plain) {
            Some(end) => {
                at = end;
                plain = end;
            }
            None => at += text[at..].chars().next().map_or(1, char::len_utf8),
        }
    }
    escape(&text[plain..], out);
}

/// The line ends JavaScript's `.` does not match.
fn line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// JavaScript's `\s`.
fn js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

/// Where a link may lead: the web, mail, or a page or part of this site. Anything else
/// (`javascript:`, `data:`) stays plain text.
pub fn safe_href(href: &str) -> bool {
    href.starts_with("https://")
        || href.starts_with("http://")
        || href.starts_with("mailto:")
        || href.starts_with('#')
        || (href.starts_with('/') && !href.starts_with("//"))
}

/// The token starting at `at`, written to `out` after the plain text since `plain`; where it ends.
fn token(text: &str, at: usize, out: &mut String, plain: usize) -> Option<usize> {
    let rest = &text[at..];
    if let Some(after) = rest.strip_prefix("**") {
        // `**(.+?)**`: at least one character, none of them a line end, then the first `**`
        // after it. JavaScript counts that first character as one place, whatever its length.
        let first = after.chars().next().map_or(0, char::len_utf8);
        let from = at + 2 + first;
        if first > 0
            && let Some(close) = text[from..].find("**")
        {
            let close = from + close;
            let inner = &text[at + 2..close];
            if !inner.chars().any(line_end) {
                escape(&text[plain..at], out);
                out.push_str("<strong>");
                inline(inner, out);
                out.push_str("</strong>");
                return Some(close + 2);
            }
        }
    }
    // `` `([^`]+)` ``: at least one character up to the next backtick.
    if let Some(after) = rest.strip_prefix('`')
        && let Some(close) = after.find('`')
        && close > 0
    {
        escape(&text[plain..at], out);
        out.push_str("<code>");
        escape(&after[..close], out);
        out.push_str("</code>");
        return Some(at + close + 2);
    }
    if let Some(after) = rest.strip_prefix('[') {
        // `\[([^\]]+)\]\(([^)\s]+)\)`.
        let label_end = after.find(']')? + 1;
        if label_end == 1 || !rest[label_end + 1..].starts_with('(') {
            return None;
        }
        let href_start = label_end + 2;
        let mut href_end = None;
        for (offset, c) in rest[href_start..].char_indices() {
            if c == ')' {
                href_end = Some(href_start + offset);
                break;
            }
            if js_space(c) {
                break;
            }
        }
        let href_end = href_end.filter(|end| *end > href_start)?;
        let label = &rest[1..label_end];
        let href = &rest[href_start..href_end];
        escape(&text[plain..at], out);
        if safe_href(href) {
            let external = (href.starts_with("http:") || href.starts_with("https:"))
                && !href.starts_with("https://onghost.dev");
            out.push_str("<a href=\"");
            escape(href, out);
            out.push('"');
            if external {
                out.push_str(" rel=\"noreferrer\"");
            }
            out.push('>');
            escape(label, out);
            out.push_str("</a>");
        } else {
            escape(label, out);
        }
        return Some(at + href_end + 1);
    }
    None
}

// ------------------------------------------------------------------------------------- the page

/// A document's prerendered page with `body` (its text as HTML) and `date` in place of what it
/// was built with. The page marks both (`apps/web/app/pages/terms.tsx`): the `div` that holds
/// the text carries `data-legal="<name>"` as its last attribute, and the text holds no `div` of
/// its own; the date under the title is `<span data-legal-date="<name>">`. None when a marker is
/// missing, so the built page serves.
pub fn page(built: &[u8], doc: Doc, body: &str, date: &str) -> Option<Vec<u8>> {
    let text = std::str::from_utf8(built).ok()?;
    let (text_start, text_end) =
        between(text, &format!(" data-legal=\"{}\">", doc.name()), "</div>")?;
    let (date_start, date_end) = between(
        text,
        &format!(" data-legal-date=\"{}\">", doc.name()),
        "</span>",
    )?;
    // The date sits under the title, before the text.
    if date_end > text_start {
        return None;
    }
    let mut out = String::with_capacity(text.len() + body.len());
    out.push_str(&text[..date_start]);
    escape(date, &mut out);
    out.push_str(&text[date_end..text_start]);
    out.push_str(body);
    out.push_str(&text[text_end..]);
    Some(out.into_bytes())
}

/// Where the content after the first `open` ends: at the first `close` after it.
fn between(text: &str, open: &str, close: &str) -> Option<(usize, usize)> {
    let start = text.find(open)? + open.len();
    let end = start + text[start..].find(close)?;
    // Only one of each marker on a page.
    text[start..].find(open).is_none().then_some((start, end))
}

// ---------------------------------------------------------------------------------- publishing

/// Why a text cannot be published, in words the admin page shows as they are.
pub type Refusal = &'static str;

/// A text as it will be kept: line ends as `\n`, the top heading the owner's files arrive with
/// (`# Terms of Service`) left out, since the page draws its own title, and trimmed.
pub fn prepare(body: &str) -> Result<String, Refusal> {
    let normal = body.replace("\r\n", "\n");
    let mut text = trim(&normal);
    if text.starts_with("# ") {
        text = trim(text.split_once('\n').map_or("", |(_, rest)| rest));
    }
    if text.is_empty() {
        return Err("The text is empty.");
    }
    if text.len() > MAX_BODY {
        return Err("The text is longer than 200,000 characters.");
    }
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return Err("The text has a control character in it. Paste it as plain text.");
    }
    for blank in [
        "[mailing address",
        "[phone number",
        "[effective date",
        "[DMCA agent",
    ] {
        if text.contains(blank) {
            return Err("The text still has a blank to fill in, such as [mailing address].");
        }
    }
    Ok(text.to_owned())
}

/// The effective date a text gives itself, on its `**Effective date:**` line.
pub fn stated_date(body: &str) -> Option<&str> {
    let after = body.split("**Effective date:**").nth(1)?;
    Some(after.split('\n').next()?.trim())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_follow_the_sites_renderer() {
        assert_eq!(html("## A heading"), "<h2>A heading</h2>");
        assert_eq!(html("### A smaller one"), "<h3>A smaller one</h3>");
        assert_eq!(
            html("- one\n- two **bold**"),
            "<ul><li>one</li><li>two <strong>bold</strong></li></ul>"
        );
        // Lines of a paragraph run on with a space; two spaces at a line's end break it.
        assert_eq!(
            html("first\nsecond  \nthird"),
            "<p>first second<br/>third</p>"
        );
        // Blocks split at two or more line ends; Windows line ends read as one.
        assert_eq!(
            html("\r\n\r\n## Title\r\n\r\n\r\nText.\r\n"),
            "<h2>Title</h2><p>Text.</p>"
        );
        // A list with one line that is not an item is a paragraph.
        assert_eq!(html("- one\ntwo"), "<p>- one two</p>");
    }

    #[test]
    fn inline_marks_and_their_edges() {
        assert_eq!(
            html("Use `ghost --help` and **read [the terms](https://onghost.dev/terms)**."),
            "<p>Use <code>ghost --help</code> and <strong>read <a href=\"https://onghost.dev/terms\">the terms</a></strong>.</p>"
        );
        assert_eq!(
            html("[GitHub](https://github.com/itscool2b/ghostADE) and [mail](mailto:a@b.c)"),
            "<p><a href=\"https://github.com/itscool2b/ghostADE\" rel=\"noreferrer\">GitHub</a> and <a href=\"mailto:a@b.c\">mail</a></p>"
        );
        // Unfinished marks stay as they were typed.
        assert_eq!(html("**open"), "<p>**open</p>");
        assert_eq!(html("a ** b"), "<p>a ** b</p>");
        assert_eq!(html("``"), "<p>``</p>");
        assert_eq!(html("[label](has space)"), "<p>[label](has space)</p>");
        assert_eq!(html("[](x)"), "<p>[](x)</p>");
        assert_eq!(html("[x]()"), "<p>[x]()</p>");
        // Lazy bold: the first closing pair ends it, and a bold may start with an asterisk.
        assert_eq!(html("**a***"), "<p><strong>a</strong>*</p>");
        assert_eq!(html("***a**"), "<p><strong>*a</strong></p>");
        // Curly quotes and other characters of more than one byte, inside and around marks.
        assert_eq!(
            html("“We” **é** and **“quoted”** [“x”](https://a.b) `ü`"),
            "<p>“We” <strong>é</strong> and <strong>“quoted”</strong> <a href=\"https://a.b\" rel=\"noreferrer\">“x”</a> <code>ü</code></p>"
        );
    }

    #[test]
    fn everything_is_escaped_and_only_safe_links_link() {
        assert_eq!(
            html("<script>alert(\"x\")</script> & 'quotes'"),
            "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#x27;quotes&#x27;</p>"
        );
        assert_eq!(
            html("[click](javascript:alert(1))"),
            "<p>click)</p>",
            "the address ends at the first closing bracket, as the site's renderer reads it"
        );
        assert_eq!(html("[click](javascript:void)"), "<p>click</p>");
        assert_eq!(html("[x](data:text/html,hi)"), "<p>x</p>");
        assert_eq!(html("[x](//evil.example)"), "<p>x</p>");
        assert_eq!(
            html("[a \"b\"](https://x.y/?a=1&b=\"2\")"),
            "<p><a href=\"https://x.y/?a=1&amp;b=&quot;2&quot;\" rel=\"noreferrer\">a &quot;b&quot;</a></p>"
        );
        assert_eq!(html("[x](/privacy)"), "<p><a href=\"/privacy\">x</a></p>");
    }

    #[test]
    fn the_built_documents_render_and_keep_their_dates() {
        for doc in Doc::ALL {
            let out = html(doc.built_in());
            assert!(
                out.starts_with("<p><strong>Operator:</strong>"),
                "{}",
                doc.name()
            );
            assert!(!out.contains("<script"));
            assert_eq!(
                stated_date(doc.built_in()),
                Some(Version::built().day.human().as_str()),
                "{} states the built version's date",
                doc.name()
            );
        }
    }

    #[test]
    fn days_and_versions() {
        assert_eq!(
            Day::parse("2026-11-29").unwrap().human(),
            "November 29, 2026"
        );
        assert_eq!(Day::parse("2028-02-29").unwrap().to_string(), "2028-02-29");
        for bad in [
            "2026-02-29",
            "2026-13-01",
            "2026-00-10",
            "26-11-29",
            "2026-11-3",
            "2026-11-31",
            "２０２６-11-29",
        ] {
            assert_eq!(Day::parse(bad), None, "{bad}");
        }
        let base = Version::parse("2026-11-29").unwrap();
        assert_eq!(base.nth, 1);
        assert_eq!(
            Version::parse("2026-11-29-2").unwrap().to_string(),
            "2026-11-29-2"
        );
        for bad in [
            "2026-11-29-1",
            "2026-11-29-02",
            "2026-11-29-",
            "2026-11-29x",
            "2026-11-29-2-3",
        ] {
            assert_eq!(Version::parse(bad), None, "{bad}");
        }
        assert!(Version::parse("2026-11-29-2").unwrap() > base);
        assert!(Version::parse("2026-11-30").unwrap() > Version::parse("2026-11-29-9").unwrap());
        // A later day starts its own count; the same day counts on; an earlier day is refused.
        let later = Day::parse("2026-12-05").unwrap();
        assert_eq!(
            Version::next(base, later).unwrap().to_string(),
            "2026-12-05"
        );
        assert_eq!(
            Version::next(base, base.day).unwrap().to_string(),
            "2026-11-29-2"
        );
        assert_eq!(Version::next(base, Day::parse("2026-11-28").unwrap()), None);
        assert_eq!(Version::built().to_string(), "2026-11-29");
    }

    #[test]
    fn texts_are_prepared_or_refused_with_a_reason() {
        assert_eq!(
            prepare("# Terms of Service\r\n\r\n**Operator:** X\r\n").unwrap(),
            "**Operator:** X"
        );
        assert_eq!(prepare("  \n\n  ").unwrap_err(), "The text is empty.");
        assert_eq!(prepare("# Only a title").unwrap_err(), "The text is empty.");
        assert!(prepare(&"a".repeat(MAX_BODY + 1)).is_err());
        assert!(prepare("a\u{0}b").is_err());
        assert!(prepare("Write to [mailing address].").is_err());
        assert_eq!(prepare("tabs\tstay").unwrap(), "tabs\tstay");
        assert_eq!(
            stated_date("**Effective date:** December 5, 2026\nmore"),
            Some("December 5, 2026")
        );
        assert_eq!(stated_date("no date"), None);
    }

    #[test]
    fn a_page_takes_the_new_text_and_date_or_stays_as_built() {
        let built = "<html><p class=\"page-lead\">Effective <span data-legal-date=\"terms\">November 29, 2026</span>.</p><article class=\"prose\"><div class=\"legal-body\" data-legal=\"terms\"><p>old</p></div><a href=\"/privacy\">x</a></article></html>";
        let out = page(
            built.as_bytes(),
            Doc::Terms,
            "<p>new</p>",
            "December 5, 2026",
        )
        .unwrap();
        assert_eq!(
            String::from_utf8(out).unwrap(),
            "<html><p class=\"page-lead\">Effective <span data-legal-date=\"terms\">December 5, 2026</span>.</p><article class=\"prose\"><div class=\"legal-body\" data-legal=\"terms\"><p>new</p></div><a href=\"/privacy\">x</a></article></html>"
        );
        // The other document's markers, or none at all: the built page serves.
        assert_eq!(
            page(built.as_bytes(), Doc::Privacy, "<p>new</p>", "x"),
            None
        );
        assert_eq!(page(b"<html></html>", Doc::Terms, "<p>new</p>", "x"), None);
        // A marker twice is not a page this knows.
        let twice = format!("{built}{built}");
        assert_eq!(page(twice.as_bytes(), Doc::Terms, "<p>new</p>", "x"), None);
    }

    #[test]
    fn pages_are_found_by_their_paths() {
        for path in ["/terms", "/terms/", "/terms/index.html"] {
            assert_eq!(Doc::of_path(path), Some(Doc::Terms), "{path}");
        }
        assert_eq!(Doc::of_path("/privacy/"), Some(Doc::Privacy));
        for path in ["/", "/termsx", "/terms/x", "/download", "terms"] {
            assert_eq!(Doc::of_path(path), None, "{path}");
        }
    }
}
