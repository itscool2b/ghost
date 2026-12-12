//! The Software Factory's router: which agent, model and thinking level a kind of work runs on.
//!
//! In order, the first that applies:
//! 1. The person's rule for the kind (Settings > Software Factory). A rule naming an agent that
//!    is not ready here falls through, and the route says so.
//! 2. What the coordinator named, which it does only when the person asked for it in its chat.
//! 3. Auto, by the mode: every model a ready agent reported is rated for the kind
//!    ([`ghost_agents::profiles`]), a point lower outside its own harness and a point lower when
//!    the account it would use is past 80% of its limit (skipped from 95% while the person asks to
//!    avoid limits). Best quality takes the top rating; Balanced the cheapest within a point of
//!    it; Lowest cost the cheapest within three.
//! 4. The coordinator's own agent, on its default model.
//!
//! Only agents Ghost's project tools reach are offered, and the Demo agent only when nothing else
//! is ready. The same inputs always give the same route.
use std::collections::BTreeMap;

use ghost_agents::profiles::{self, Profile};
use ghost_protocol::factory::{
    FactoryKind, FactoryMode, FactoryPreferences, RouteChoice, RouteSource,
};
use ghost_protocol::session::ConfigChoice;
use ghost_protocol::{LimitWindow, Millis};

/// Past this share of a limit, a model ranks a point lower.
const NEAR: f64 = 80.0;
/// From this share, an account is skipped while the person asks to avoid limits.
const FULL: f64 = 95.0;

/// The Demo agent's id. It runs no model, so it is offered only when nothing else is ready.
const DEMO: &str = "mock";

/// One ready agent the router may consider.
#[derive(Debug, Clone, Default)]
pub(crate) struct Candidate {
    /// The agent id (`claude`).
    pub agent: String,
    /// How people see it ("Claude Code").
    pub name: String,
    /// Ghost's project tools can reach a chat on it here.
    pub tools: bool,
    /// The models it reported the last time it ran, in its order; empty when not known.
    pub models: Vec<ConfigChoice>,
    /// The model it starts on when none is chosen, when known.
    pub default_model: Option<String>,
    /// The thinking levels each model offered, by model value.
    pub efforts: BTreeMap<String, Vec<ConfigChoice>>,
    /// The usage windows of the account a new chat on it starts on, when it reported any.
    pub windows: Vec<LimitWindow>,
}

/// What is being routed.
#[derive(Debug, Clone)]
pub(crate) struct Ask<'a> {
    pub kind: FactoryKind,
    pub mode: FactoryMode,
    pub preferences: &'a FactoryPreferences,
    /// What the coordinator named, by id or name.
    pub agent: Option<&'a str>,
    pub model: Option<&'a str>,
    pub effort: Option<&'a str>,
    /// The coordinator's own agent: the last resort.
    pub fallback: Option<&'a str>,
    pub now: Millis,
}

/// One model on one agent, rated.
#[derive(Debug, Clone)]
struct Rated<'a> {
    candidate: &'a Candidate,
    /// `None`: the agent's own default.
    model: Option<&'a ConfigChoice>,
    profile: Profile,
    score: i32,
    native: bool,
    order: usize,
}

/// Whether two agent ids name the same agent, a connection naming its agent.
pub(crate) fn same_agent(a: &str, b: &str) -> bool {
    ghost_agents::agent_of(a.trim()).eq_ignore_ascii_case(ghost_agents::agent_of(b.trim()))
}

/// The words a model is judged by and its limits matched against: its id, its name, and for a
/// `default` choice what it stands for.
fn model_text(choice: &ConfigChoice) -> String {
    let mut text = format!("{} {}", choice.value, choice.name);
    if choice.value == "default"
        && let Some(description) = &choice.description
    {
        text.push(' ');
        text.push_str(description);
    }
    text
}

/// The numbers in a model's id, to tell a newer version of a family from an older one. An alias
/// with none (`opus`) stands for the newest.
fn version(value: &str) -> Vec<u32> {
    value
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|part| part.parse().ok())
        .collect()
}

/// The models of `candidate` worth rating: per family the newest (an alias over a numbered
/// version, a named choice over `default`), and every model no family matches.
fn models(candidate: &Candidate) -> Vec<(&ConfigChoice, Profile)> {
    let mut best: Vec<(&ConfigChoice, Profile)> = Vec::new();
    for choice in &candidate.models {
        let profile = profiles::profile(&model_text(choice));
        if !profile.known() {
            best.push((choice, profile));
            continue;
        }
        match best
            .iter_mut()
            .find(|(_, kept)| kept.family == profile.family)
        {
            None => best.push((choice, profile)),
            Some(kept) => {
                let rank = |choice: &ConfigChoice| {
                    let numbers = version(&choice.value);
                    (
                        choice.value != "default",
                        numbers.is_empty() && choice.value != "default",
                        numbers,
                    )
                };
                if rank(choice) > rank(kept.0) {
                    *kept = (choice, profile);
                }
            }
        }
    }
    best
}

/// The share used of the limit that binds `text` on this account, ignoring windows already reset.
fn used(windows: &[LimitWindow], text: &str, now: Millis) -> Option<f64> {
    let live: Vec<LimitWindow> = windows
        .iter()
        .filter(|window| window.resets_at.is_none_or(|at| at > now))
        .cloned()
        .collect();
    ghost_protocol::binding_window(&live, Some(text)).map(|window| window.used_percent)
}

/// A thinking level's rung, from least to most.
const LADDER: [&str; 6] = ["minimal", "low", "medium", "high", "xhigh", "max"];

fn rung(choice: &ConfigChoice) -> Option<usize> {
    let squash = |text: &str| -> String {
        text.chars()
            .filter(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase()
    };
    [squash(&choice.value), squash(&choice.name)]
        .into_iter()
        .find_map(|word| {
            let word = match word.as_str() {
                "extrahigh" | "veryhigh" => "xhigh",
                "maximum" | "highest" => "max",
                "lowest" | "none" | "off" => "minimal",
                "med" => "medium",
                other => other,
            }
            .to_owned();
            LADDER.iter().position(|rung| *rung == word)
        })
}

/// The thinking level the mode wants for the kind, among the levels the model offers.
fn effort_for(
    levels: &[ConfigChoice],
    mode: FactoryMode,
    kind: FactoryKind,
) -> Option<&ConfigChoice> {
    let ranked: Vec<(usize, &ConfigChoice)> = levels
        .iter()
        .filter_map(|choice| rung(choice).map(|rung| (rung, choice)))
        .collect();
    let heavy = matches!(
        kind,
        FactoryKind::Coordinator
            | FactoryKind::Logic
            | FactoryKind::Implementation
            | FactoryKind::Review
    );
    let wanted = match mode {
        FactoryMode::BestQuality => {
            return ranked.iter().max_by_key(|(rung, _)| *rung).map(|(_, c)| *c);
        }
        FactoryMode::Balanced if heavy => 3,
        FactoryMode::Balanced => 2,
        FactoryMode::LowestCost
            if matches!(kind, FactoryKind::Coordinator | FactoryKind::Logic) =>
        {
            2
        }
        FactoryMode::LowestCost => 1,
    };
    // The nearest rung; between two as near, the lower.
    ranked
        .iter()
        .min_by_key(|(rung, _)| (rung.abs_diff(wanted), *rung))
        .map(|(_, choice)| *choice)
}

/// The levels `model` offers on `candidate` (`None`: its default model's).
fn levels<'a>(candidate: &'a Candidate, model: Option<&str>) -> &'a [ConfigChoice] {
    model
        .or(candidate.default_model.as_deref())
        .and_then(|model| candidate.efforts.get(model))
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

fn choice(
    kind: FactoryKind,
    candidate: &Candidate,
    model: Option<&str>,
    effort: Option<&str>,
    source: RouteSource,
    note: String,
) -> RouteChoice {
    let found = model.and_then(|model| {
        candidate.models.iter().find(|choice| {
            choice.value.eq_ignore_ascii_case(model) || choice.name.eq_ignore_ascii_case(model)
        })
    });
    let model_value = found
        .map(|choice| choice.value.clone())
        .or(model.map(str::to_owned));
    let model_name = found
        .map(|choice| choice.name.clone())
        .or(model.map(str::to_owned));
    let effort_found = effort.and_then(|effort| {
        levels(candidate, model_value.as_deref())
            .iter()
            .find(|choice| {
                choice.value.eq_ignore_ascii_case(effort)
                    || choice.name.eq_ignore_ascii_case(effort)
            })
    });
    RouteChoice {
        kind,
        agent: candidate.agent.clone(),
        agent_name: candidate.name.clone(),
        model: model_value,
        model_name,
        effort: effort_found
            .map(|choice| choice.value.clone())
            .or(effort.map(str::to_owned)),
        effort_name: effort_found
            .map(|choice| choice.name.clone())
            .or(effort.map(str::to_owned)),
        source,
        note,
    }
}

fn kind_words(kind: FactoryKind) -> String {
    kind.label().to_lowercase()
}

/// The route for `ask` among `candidates`, the ready agents in the order New chat lists them.
/// Fails only when the coordinator named an agent or model the factory may not use, or when no
/// agent is ready at all.
pub(crate) fn route(ask: &Ask<'_>, candidates: &[Candidate]) -> Result<RouteChoice, String> {
    let kind = ask.kind;
    let excluded = |candidate: &Candidate| {
        ask.preferences
            .excluded_agents
            .iter()
            .any(|agent| same_agent(agent, &candidate.agent))
    };
    // The Demo agent runs no model: it is offered only when nothing else is ready.
    let real: Vec<&Candidate> = candidates
        .iter()
        .filter(|candidate| candidate.agent != DEMO)
        .collect();
    let pool: Vec<&Candidate> = if real.is_empty() {
        candidates.iter().collect()
    } else {
        real
    };
    let mut before = String::new();

    // 1. The person's rule.
    if let Some(rule) = ask.preferences.rule(kind) {
        match candidates
            .iter()
            .find(|candidate| same_agent(&candidate.agent, &rule.agent))
        {
            Some(candidate) => {
                let mut note = format!("Your rule for {}.", kind_words(kind));
                if !candidate.tools {
                    note.push_str(&format!(
                        " Ghost's project tools do not reach {} here, so it works without them and its last message is its report.",
                        candidate.name
                    ));
                }
                return Ok(choice(
                    kind,
                    candidate,
                    rule.model.as_deref(),
                    rule.effort.as_deref(),
                    RouteSource::Rule,
                    note,
                ));
            }
            None => {
                before = format!(
                    "Your rule for {} names {}, which is not ready here. ",
                    kind_words(kind),
                    ghost_agents::get(ghost_agents::agent_of(&rule.agent))
                        .map_or(rule.agent.as_str(), |spec| spec.name)
                );
            }
        }
    }

    let allowed: Vec<&Candidate> = pool
        .iter()
        .copied()
        .filter(|candidate| !excluded(candidate))
        .collect();
    let allowed_names = || {
        allowed
            .iter()
            .map(|candidate| format!("{} ({})", candidate.name, candidate.agent))
            .collect::<Vec<_>>()
            .join(", ")
    };

    // 2. What the coordinator named.
    if ask.agent.is_some() || ask.model.is_some() {
        let candidate = match ask.agent {
            Some(asked) => allowed
                .iter()
                .copied()
                .find(|candidate| {
                    same_agent(&candidate.agent, asked)
                        || candidate.name.eq_ignore_ascii_case(asked.trim())
                })
                .ok_or_else(|| {
                    format!(
                        "No ready agent the factory may use is called {}. It may use: {}.",
                        asked.trim(),
                        allowed_names()
                    )
                })?,
            None => {
                let asked = ask.model.unwrap_or_default().trim();
                let reports = |candidate: &&Candidate| {
                    candidate.models.iter().any(|choice| {
                        choice.value.eq_ignore_ascii_case(asked)
                            || choice.name.eq_ignore_ascii_case(asked)
                    })
                };
                let home = profiles::profile(asked).home;
                allowed
                    .iter()
                    .copied()
                    .filter(reports)
                    .find(|candidate| home.is_some_and(|home| same_agent(&candidate.agent, home)))
                    .or_else(|| allowed.iter().copied().find(reports))
                    .ok_or_else(|| {
                        format!(
                            "No ready agent the factory may use reports a model called {asked}. Pass agent as well, or leave model out for Ghost's routing."
                        )
                    })?
            }
        };
        let model = ask.model.map(str::trim);
        let effort = ask.effort.map(str::trim).map(str::to_owned).or_else(|| {
            let found = model.and_then(|model| {
                candidate
                    .models
                    .iter()
                    .find(|c| {
                        c.value.eq_ignore_ascii_case(model) || c.name.eq_ignore_ascii_case(model)
                    })
                    .map(|c| c.value.as_str())
            });
            effort_for(levels(candidate, found.or(model)), ask.mode, kind)
                .map(|choice| choice.value.clone())
        });
        let mut note = format!(
            "The coordinator asked for {}{}.",
            candidate.name,
            model.map(|model| format!(", {model}")).unwrap_or_default()
        );
        if !candidate.tools {
            note.push_str(&format!(
                " Ghost's project tools do not reach {} here, so it works without them and its last message is its report.",
                candidate.name
            ));
        }
        return Ok(choice(
            kind,
            candidate,
            model,
            effort.as_deref(),
            RouteSource::Coordinator,
            format!("{before}{note}"),
        ));
    }

    // 3. Auto, by mode.
    let mut options: Vec<Rated<'_>> = Vec::new();
    let mut skipped: Option<String> = None;
    for (order, candidate) in allowed.iter().copied().enumerate() {
        if !candidate.tools {
            continue;
        }
        let rated: Vec<(Option<&ConfigChoice>, Profile, String)> = if candidate.models.is_empty() {
            let text = candidate.default_model.clone().unwrap_or_default();
            vec![(None, profiles::profile(&text), text)]
        } else {
            models(candidate)
                .into_iter()
                .map(|(choice, profile)| (Some(choice), profile, model_text(choice)))
                .collect()
        };
        for (model, profile, text) in rated {
            let native = profile
                .home
                .is_some_and(|home| same_agent(home, &candidate.agent));
            let mut score = i32::from(profile.quality(kind));
            if profile.home.is_some() && !native {
                score -= 1;
            }
            if let Some(share) = used(&candidate.windows, &text, ask.now) {
                if share >= FULL && ask.preferences.avoid_near_limit {
                    skipped.get_or_insert_with(|| {
                        format!(
                            " Skipped {}{}: its account has used {:.0}% of its limit.",
                            candidate.name,
                            model.map(|m| format!(", {}", m.name)).unwrap_or_default(),
                            share
                        )
                    });
                    continue;
                }
                if share >= NEAR {
                    score -= 1;
                }
            }
            options.push(Rated {
                candidate,
                model,
                profile,
                score,
                native,
                order,
            });
        }
    }
    let band = match ask.mode {
        FactoryMode::BestQuality => 0,
        FactoryMode::Balanced => 1,
        FactoryMode::LowestCost => 3,
    };
    // The top option is always in its own band, so a top score always has a pick.
    let top = options.iter().map(|option| option.score).max();
    let best = top.and_then(|top| {
        options
            .iter()
            .filter(|option| option.score >= top - band)
            .min_by_key(|option| {
                (
                    if ask.mode == FactoryMode::BestQuality {
                        0
                    } else {
                        option.profile.cost
                    },
                    -option.score,
                    if ask.mode == FactoryMode::BestQuality {
                        option.profile.cost
                    } else {
                        0
                    },
                    !option.native,
                    option.order,
                )
            })
            .map(|pick| (top, pick))
    });
    if let Some((top, pick)) = best {
        let model_value = pick.model.map(|choice| choice.value.as_str());
        let effort = effort_for(levels(pick.candidate, model_value), ask.mode, kind)
            .map(|choice| choice.value.clone());
        let model_name = pick
            .model
            .map(|choice| choice.name.clone())
            .unwrap_or_else(|| format!("{}'s default model", pick.candidate.name));
        let why = match ask.mode {
            FactoryMode::BestQuality => {
                format!("{model_name} rates highest for {}", kind_words(kind))
            }
            _ if pick.score == top => format!(
                "{model_name} rates highest for {} and costs least among those that do",
                kind_words(kind)
            ),
            FactoryMode::Balanced => format!(
                "{model_name} rates within a point of the best for {} and costs less",
                kind_words(kind)
            ),
            FactoryMode::LowestCost => format!(
                "{model_name} is the cheapest that rates within three points of the best for {}",
                kind_words(kind)
            ),
        };
        return Ok(choice(
            kind,
            pick.candidate,
            model_value,
            effort.as_deref(),
            RouteSource::Auto,
            format!(
                "{before}Auto, {}: {why}.{}",
                ask.mode.label(),
                skipped.unwrap_or_default()
            ),
        ));
    }

    // 4. The coordinator's own agent, else the first ready one.
    let last = ask
        .fallback
        .and_then(|fallback| {
            candidates
                .iter()
                .find(|candidate| same_agent(&candidate.agent, fallback))
        })
        .or_else(|| pool.first().copied())
        .ok_or_else(|| "No agent is ready on this computer.".to_owned())?;
    Ok(choice(
        kind,
        last,
        None,
        None,
        RouteSource::Fallback,
        format!(
            "{before}No agent the router may pick could take this, so it runs on {} with its own defaults.{}",
            last.name,
            skipped.unwrap_or_default()
        ),
    ))
}

/// The kind of work an assignment reads as, when the coordinator did not say: the kind whose
/// words it uses most, Implementation when it uses none.
pub(crate) fn classify(text: &str) -> FactoryKind {
    let lower = text.to_lowercase();
    let words = profiles::words(&lower);
    let table: [(FactoryKind, &[&str], &[&str]); 7] = [
        (
            FactoryKind::Infrastructure,
            &[
                "deploy",
                "deployment",
                "deploys",
                "ci",
                "pipeline",
                "pipelines",
                "docker",
                "dockerfile",
                "kubernetes",
                "k8s",
                "terraform",
                "infra",
                "infrastructure",
                "server",
                "servers",
                "devops",
                "nginx",
                "dns",
                "aws",
                "gcp",
                "azure",
                "cloudflare",
                "workflow",
                "workflows",
                "hosting",
                "release",
                "releases",
            ],
            &["github actions", "build system"],
        ),
        (
            FactoryKind::Review,
            &[
                "review",
                "reviews",
                "audit",
                "test",
                "tests",
                "testing",
                "qa",
                "verify",
                "verification",
                "lint",
                "linting",
                "coverage",
                "regression",
                "e2e",
            ],
            &["code review"],
        ),
        (
            FactoryKind::Research,
            &[
                "research",
                "investigate",
                "investigation",
                "compare",
                "comparison",
                "survey",
                "explore",
                "evaluate",
                "evaluation",
                "benchmark",
                "benchmarks",
                "alternatives",
                "study",
            ],
            &["find out", "look into"],
        ),
        (
            FactoryKind::Writing,
            &[
                "copy",
                "copywriting",
                "docs",
                "documentation",
                "readme",
                "blog",
                "marketing",
                "changelog",
                "article",
                "email",
                "emails",
                "announcement",
                "tweet",
                "tweets",
                "newsletter",
                "wording",
                "faq",
                "tagline",
                "headline",
            ],
            &["release notes"],
        ),
        (
            FactoryKind::Logic,
            &[
                "architecture",
                "architect",
                "algorithm",
                "algorithms",
                "schema",
                "protocol",
                "concurrency",
                "refactor",
                "refactoring",
                "plan",
                "planning",
                "api",
                "interface",
                "interfaces",
                "performance",
                "optimize",
                "optimise",
                "logic",
            ],
            &["data model", "state machine"],
        ),
        (
            FactoryKind::Design,
            &[
                "design",
                "ui",
                "ux",
                "layout",
                "css",
                "style",
                "styling",
                "styles",
                "visual",
                "visuals",
                "figma",
                "mockup",
                "mockups",
                "wireframe",
                "wireframes",
                "theme",
                "themes",
                "color",
                "colour",
                "colors",
                "colours",
                "typography",
                "font",
                "fonts",
                "animation",
                "animations",
                "icon",
                "icons",
                "responsive",
            ],
            &["landing page"],
        ),
        (
            FactoryKind::Implementation,
            &[
                "implement",
                "implementation",
                "build",
                "add",
                "fix",
                "feature",
                "code",
            ],
            &[],
        ),
    ];
    let mut best = (0usize, FactoryKind::Implementation);
    for (kind, single, phrases) in table {
        let hits = words
            .iter()
            .filter(|word| single.contains(&word.as_str()))
            .count()
            + phrases
                .iter()
                .filter(|phrase| lower.contains(*phrase))
                .count();
        if hits > best.0 {
            best = (hits, kind);
        }
    }
    best.1
}

#[cfg(test)]
mod tests;
