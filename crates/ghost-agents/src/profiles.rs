//! What the Software Factory's router knows of each model family: how well it does each kind of
//! work, 1 to 10, and what it costs, 1 (cheapest) to 5.
//!
//! These are Ghost's judgments, dated, not measurements. They follow the public leaderboards of
//! December 2026 (Design Arena and BenchLM writing led by Fable 5.2; Terminal-Bench 2.1 and EQ-Bench
//! creative writing led by GPT-6 Astra; OpenAI's tiers Astra, Sol, Terra and Luna in that order),
//! listed with their sources in `docs/software-factory.md`. A person who disagrees sets a rule for
//! the kind of work in Settings > Software Factory; the router never overrides a rule.
//!
//! A model is matched by the words of its id, name and description ("gpt-6.3-astra", "Fable 5.2",
//! Claude Code's `default` described as "Opus 5.5 · ..."). A model no family matches is judged by
//! its name: max, pro and ultra up; mini, flash, nano, lite and fast down.
use ghost_protocol::factory::FactoryKind;

/// When the table was last judged.
pub const AS_OF: &str = "December 2026";

/// One model family as the router sees it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Profile {
    /// The family's key (`fable`, `astra`); empty for a model no family matches.
    pub family: &'static str,
    /// The agent whose own harness the family is made for (`claude` for Claude models), where it
    /// has one. A model does its best work there.
    pub home: Option<&'static str>,
    /// 1 (cheapest) to 5.
    pub cost: u8,
    /// By kind of work, in [`FactoryKind::ALL`] order: coordinator, logic, implementation, design,
    /// infrastructure, writing, review, research.
    pub quality: [u8; 8],
}

impl Profile {
    pub fn quality(&self, kind: FactoryKind) -> u8 {
        self.quality[kind.index()]
    }

    /// Whether a family of the table matched, rather than the name's judgment.
    pub fn known(&self) -> bool {
        !self.family.is_empty()
    }
}

const fn family(
    family: &'static str,
    home: Option<&'static str>,
    cost: u8,
    quality: [u8; 8],
) -> Profile {
    Profile {
        family,
        home,
        cost,
        quality,
    }
}

/// The table. Order matters where one family's words hold another's: the fast and flash lines
/// come before their full models.
#[rustfmt::skip]
const TABLE: &[(&[&str], Profile)] = &[
    //                                          coord logic impl design infra write review research
    (&["fable"], family("fable", Some("claude"), 5, [10, 10, 10, 10, 9, 10, 10, 9])),
    (&["opus"], family("opus", Some("claude"), 4, [9, 9, 9, 8, 8, 9, 9, 9])),
    (&["sonnet"], family("sonnet", Some("claude"), 3, [7, 7, 8, 7, 7, 8, 7, 7])),
    (&["haiku"], family("haiku", Some("claude"), 1, [5, 5, 6, 5, 5, 6, 5, 5])),
    (&["astra"], family("astra", Some("codex"), 5, [10, 10, 9, 9, 10, 10, 9, 10])),
    (&["sol"], family("sol", Some("codex"), 3, [8, 8, 8, 7, 8, 7, 8, 8])),
    (&["terra"], family("terra", Some("codex"), 2, [6, 6, 7, 6, 7, 6, 6, 6])),
    (&["luna"], family("luna", Some("codex"), 1, [4, 4, 5, 4, 5, 4, 4, 4])),
    (&["grok", "fast"], family("grok-fast", Some("grok"), 1, [5, 6, 7, 5, 6, 6, 6, 6])),
    (&["grok", "mini"], family("grok-fast", Some("grok"), 1, [5, 6, 7, 5, 6, 6, 6, 6])),
    (&["grok"], family("grok", Some("grok"), 3, [8, 8, 8, 7, 8, 8, 7, 9])),
    (&["composer"], family("composer", Some("cursor"), 2, [6, 6, 8, 6, 7, 5, 6, 5])),
    (&["gemini", "flash"], family("gemini-flash", Some("antigravity"), 1, [5, 5, 6, 6, 5, 6, 5, 6])),
    (&["gemini", "lite"], family("gemini-flash", Some("antigravity"), 1, [5, 5, 6, 6, 5, 6, 5, 6])),
    (&["gemini"], family("gemini-pro", Some("antigravity"), 3, [8, 8, 8, 9, 7, 8, 8, 9])),
    (&["muse"], family("muse", None, 2, [6, 6, 6, 7, 5, 8, 6, 7])),
    (&["kimi"], family("kimi", None, 1, [6, 7, 7, 6, 6, 6, 6, 7])),
    (&["glm"], family("glm", None, 1, [6, 6, 7, 6, 6, 6, 6, 6])),
    (&["deepseek"], family("deepseek", None, 1, [6, 7, 7, 5, 6, 6, 6, 7])),
];

/// The lower-case words of `text`: runs of ASCII letters and digits.
pub fn words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_ascii_lowercase)
        .collect()
}

/// The family `text` names, if the table has it.
pub fn known(text: &str) -> Option<Profile> {
    let words = words(text);
    TABLE
        .iter()
        .find(|(wanted, _)| wanted.iter().all(|word| words.iter().any(|w| w == word)))
        .map(|(_, profile)| *profile)
}

/// How the router judges the model `text` describes: its family's profile, else a judgment from
/// its name.
pub fn profile(text: &str) -> Profile {
    if let Some(profile) = known(text) {
        return profile;
    }
    let words = words(text);
    let has = |list: &[&str]| words.iter().any(|word| list.contains(&word.as_str()));
    let mut quality: i8 = 6;
    let mut cost: i8 = 3;
    if has(&["max", "pro", "ultra", "large", "plus"]) {
        quality += 1;
        cost += 1;
    }
    if has(&[
        "mini", "flash", "nano", "lite", "fast", "small", "tiny", "air",
    ]) {
        quality -= 1;
        cost -= 2;
    }
    let quality = quality.clamp(1, 10) as u8;
    Profile {
        family: "",
        home: None,
        cost: cost.clamp(1, 5) as u8,
        quality: [quality; 8],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn models_are_matched_by_the_words_of_their_id_name_or_description() {
        for (text, family) in [
            ("fable Fable 5.2", "fable"),
            ("claude-opus-5-5", "opus"),
            (
                "default Default (recommended) Opus 5.5 · Best for everyday, complex tasks",
                "opus",
            ),
            ("sonnet[1m]", "sonnet"),
            ("gpt-6.3-astra GPT-6.3 Astra", "astra"),
            ("gpt-6.3-sol", "sol"),
            ("gpt-6.3-luna", "luna"),
            ("grok-4.7", "grok"),
            ("grok-4.7-build-fast", "grok-fast"),
            ("gemini-3-flash", "gemini-flash"),
            ("gemini-3-pro", "gemini-pro"),
            ("composer-2", "composer"),
        ] {
            assert_eq!(
                known(text).map(|profile| profile.family),
                Some(family),
                "{text}"
            );
        }
        // Words, not letters: a console is not Sol, and Opus Plan is a model of its own.
        assert_eq!(known("console-model"), None);
        assert_eq!(known("opusplan"), None);
    }

    #[test]
    fn the_leaderboards_set_who_leads_each_kind() {
        let fable = known("fable").unwrap();
        let astra = known("gpt-6.3-astra").unwrap();
        assert!(fable.quality(FactoryKind::Design) > astra.quality(FactoryKind::Design));
        assert!(
            astra.quality(FactoryKind::Infrastructure) > fable.quality(FactoryKind::Infrastructure)
        );
        // OpenAI's tiers keep their order in every kind, and so do Anthropic's.
        for kind in FactoryKind::ALL {
            let rank = |text: &str| known(text).unwrap().quality(*kind);
            assert!(rank("astra") >= rank("sol") && rank("sol") >= rank("terra"));
            assert!(rank("terra") >= rank("luna"));
            assert!(rank("fable") >= rank("opus") && rank("opus") >= rank("sonnet"));
            assert!(rank("sonnet") >= rank("haiku"));
        }
        assert!(known("haiku").unwrap().cost < known("fable").unwrap().cost);
    }

    #[test]
    fn an_unknown_model_is_judged_by_its_name() {
        let plain = profile("acme-coder-2");
        assert!(!plain.known());
        assert_eq!((plain.quality(FactoryKind::Design), plain.cost), (6, 3));
        let big = profile("acme-coder-2-max");
        assert_eq!((big.quality(FactoryKind::Design), big.cost), (7, 4));
        let small = profile("acme-coder-2-mini");
        assert_eq!((small.quality(FactoryKind::Design), small.cost), (5, 1));
    }
}
