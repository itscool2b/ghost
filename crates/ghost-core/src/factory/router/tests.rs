use super::*;
use ghost_protocol::LimitKind;
use ghost_protocol::factory::FactoryRoute;

const NOW: Millis = 1_000_000;
const LATER: Millis = 2_000_000;

fn listed(value: &str, name: &str) -> ConfigChoice {
    ConfigChoice {
        value: value.into(),
        name: name.into(),
        description: None,
        group: None,
    }
}

fn levels_of(names: &[&str]) -> Vec<ConfigChoice> {
    names.iter().map(|name| listed(name, name)).collect()
}

fn agent(id: &str, name: &str, models: &[(&str, &str)]) -> Candidate {
    let models: Vec<ConfigChoice> = models
        .iter()
        .map(|(value, name)| listed(value, name))
        .collect();
    let efforts = models
        .iter()
        .map(|model| {
            (
                model.value.clone(),
                levels_of(&["low", "medium", "high", "xhigh", "max"]),
            )
        })
        .collect();
    Candidate {
        agent: id.into(),
        name: name.into(),
        tools: true,
        models,
        default_model: None,
        efforts,
        windows: Vec::new(),
    }
}

fn claude() -> Candidate {
    let mut claude = agent(
        "claude",
        "Claude Code",
        &[
            ("default", "Default (recommended)"),
            ("fable", "Fable 5.2"),
            ("opus", "Opus 5.5"),
            ("sonnet", "Sonnet 5"),
            ("haiku", "Haiku 5"),
        ],
    );
    // As Claude Code describes it: `default` stands for Opus.
    claude.models[0].description = Some("Opus 5.5 · Best for everyday, complex tasks".into());
    claude
}

fn codex() -> Candidate {
    agent(
        "codex",
        "Codex",
        &[
            ("gpt-6.3-astra", "GPT-6.3 Astra"),
            ("gpt-6.3-sol", "GPT-6.3 Sol"),
            ("gpt-6.3-terra", "GPT-6.3 Terra"),
            ("gpt-6.3-luna", "GPT-6.3 Luna"),
        ],
    )
}

fn ask<'a>(kind: FactoryKind, mode: FactoryMode, preferences: &'a FactoryPreferences) -> Ask<'a> {
    Ask {
        kind,
        mode,
        preferences,
        agent: None,
        model: None,
        effort: None,
        fallback: Some("claude"),
        now: NOW,
    }
}

fn window(kind: LimitKind, model: Option<&str>, used: f64) -> LimitWindow {
    LimitWindow {
        label: "window".into(),
        used_percent: used,
        resets_at: Some(LATER),
        kind,
        model: model.map(str::to_owned),
        active: false,
        severity: ghost_protocol::LimitSeverity::Normal,
    }
}

fn routed(ask: &Ask<'_>, candidates: &[Candidate]) -> (String, Option<String>, Option<String>) {
    let pick = route(ask, candidates).unwrap();
    (pick.agent, pick.model, pick.effort)
}

#[test]
fn each_mode_takes_its_band() {
    let preferences = FactoryPreferences::default();
    let both = [claude(), codex()];
    let implementation =
        |mode| routed(&ask(FactoryKind::Implementation, mode, &preferences), &both);
    // Best quality: the top rating, Fable.
    assert_eq!(
        implementation(FactoryMode::BestQuality),
        ("claude".into(), Some("fable".into()), Some("max".into()))
    );
    // Balanced: the cheapest within a point of Fable's 10 (Astra 9 at 5, Opus 9 at 4): Opus.
    assert_eq!(
        implementation(FactoryMode::Balanced),
        ("claude".into(), Some("opus".into()), Some("high".into()))
    );
    // Lowest cost: the cheapest within three points (7 and up): Terra.
    assert_eq!(
        implementation(FactoryMode::LowestCost),
        (
            "codex".into(),
            Some("gpt-6.3-terra".into()),
            Some("low".into())
        )
    );
    // Infrastructure is Astra's, and design Fable's.
    assert_eq!(
        routed(
            &ask(
                FactoryKind::Infrastructure,
                FactoryMode::Balanced,
                &preferences
            ),
            &both
        )
        .1,
        Some("gpt-6.3-astra".into())
    );
    assert_eq!(
        routed(
            &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
            &both
        )
        .1,
        Some("fable".into())
    );
    let pick = route(
        &ask(FactoryKind::Design, FactoryMode::Balanced, &preferences),
        &both,
    )
    .unwrap();
    assert_eq!(pick.source, RouteSource::Auto);
    assert!(pick.note.starts_with("Auto, balanced: "), "{}", pick.note);
    assert_eq!(pick.model_name.as_deref(), Some("Fable 5.2"));
    assert_eq!(pick.agent_name, "Claude Code");
}

#[test]
fn the_persons_rule_wins_and_a_missing_agent_falls_through_with_a_note() {
    let mut preferences = FactoryPreferences::default();
    preferences.routes.insert(
        "design".into(),
        FactoryRoute {
            agent: "codex".into(),
            model: Some("gpt-6.3-astra".into()),
            effort: Some("high".into()),
        },
    );
    let both = [claude(), codex()];
    let pick = route(
        &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
        &both,
    )
    .unwrap();
    assert_eq!(
        (
            pick.agent.as_str(),
            pick.model.as_deref(),
            pick.effort.as_deref()
        ),
        ("codex", Some("gpt-6.3-astra"), Some("high"))
    );
    assert_eq!(pick.source, RouteSource::Rule);
    assert_eq!(pick.note, "Your rule for design.");
    assert_eq!(pick.model_name.as_deref(), Some("GPT-6.3 Astra"));
    // Other kinds are routed by mode.
    assert_eq!(
        routed(
            &ask(
                FactoryKind::Implementation,
                FactoryMode::BestQuality,
                &preferences
            ),
            &both
        )
        .1,
        Some("fable".into())
    );
    // Codex is not ready: Auto chooses and says why.
    let pick = route(
        &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
        &[claude()],
    )
    .unwrap();
    assert_eq!(pick.source, RouteSource::Auto);
    assert!(
        pick.note.starts_with(
            "Your rule for design names Codex, which is not ready here. Auto, best quality:"
        ),
        "{}",
        pick.note
    );
}

#[test]
fn the_coordinators_choice_counts_only_when_there_is_no_rule() {
    let preferences = FactoryPreferences::default();
    let both = [claude(), codex()];
    let mut asked = ask(
        FactoryKind::Implementation,
        FactoryMode::Balanced,
        &preferences,
    );
    asked.agent = Some("Codex");
    asked.model = Some("GPT-6.3 Sol");
    let pick = route(&asked, &both).unwrap();
    assert_eq!(
        (
            pick.agent.as_str(),
            pick.model.as_deref(),
            pick.effort.as_deref()
        ),
        ("codex", Some("gpt-6.3-sol"), Some("high"))
    );
    assert_eq!(pick.source, RouteSource::Coordinator);
    // A model alone finds the agent that reports it.
    let mut by_model = ask(FactoryKind::Writing, FactoryMode::Balanced, &preferences);
    by_model.model = Some("gpt-6.3-astra");
    assert_eq!(route_agent(&by_model, &both), "codex");
    // An agent it may not use is refused, with the ones it may.
    let mut excluded = FactoryPreferences::default();
    excluded.excluded_agents.push("codex".into());
    let mut refused = ask(
        FactoryKind::Implementation,
        FactoryMode::Balanced,
        &excluded,
    );
    refused.agent = Some("codex");
    let error = route(&refused, &both).unwrap_err();
    assert!(error.contains("Claude Code (claude)"), "{error}");
    let mut unknown = ask(
        FactoryKind::Implementation,
        FactoryMode::Balanced,
        &preferences,
    );
    unknown.model = Some("no-such-model");
    assert!(route(&unknown, &both).is_err());
    // A rule outranks it.
    let mut ruled = FactoryPreferences::default();
    ruled.routes.insert(
        "implementation".into(),
        FactoryRoute {
            agent: "claude".into(),
            model: None,
            effort: None,
        },
    );
    let mut overruled = ask(FactoryKind::Implementation, FactoryMode::Balanced, &ruled);
    overruled.agent = Some("codex");
    assert_eq!(route_agent(&overruled, &both), "claude");
}

fn route_agent(ask: &Ask<'_>, candidates: &[Candidate]) -> String {
    route(ask, candidates).unwrap().agent
}

#[test]
fn a_model_does_best_in_its_own_harness() {
    let preferences = FactoryPreferences::default();
    let cursor = agent(
        "cursor",
        "Cursor",
        &[("claude-fable", "Fable 5.2"), ("composer-2", "Composer 2")],
    );
    // Fable on Cursor rates a point lower than on Claude Code.
    let order = [cursor.clone(), claude()];
    assert_eq!(
        route_agent(
            &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
            &order
        ),
        "claude"
    );
    // Alone, Cursor still runs it.
    assert_eq!(
        routed(
            &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
            &[cursor]
        )
        .1,
        Some("claude-fable".into())
    );
}

#[test]
fn an_account_near_its_limit_is_skipped_or_ranked_lower() {
    let mut preferences = FactoryPreferences::default();
    let mut full = claude();
    full.windows = vec![window(LimitKind::Week, None, 97.0)];
    let both = [full.clone(), codex()];
    let pick = route(
        &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
        &both,
    )
    .unwrap();
    assert_eq!(pick.agent, "codex");
    assert!(pick.note.contains("Skipped Claude Code"), "{}", pick.note);
    assert!(pick.note.contains("97%"), "{}", pick.note);
    // Avoiding limits off: not skipped, a point lower (Fable 9 against Astra 9, Astra cheaper
    // or native first, Fable keeps its harness).
    preferences.avoid_near_limit = false;
    assert_eq!(
        routed(
            &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
            &both
        )
        .0,
        "claude"
    );
    // A model's own week limits only that model: Fable is skipped, Opus is not.
    preferences.avoid_near_limit = true;
    let mut fable_week = claude();
    fable_week.windows = vec![
        window(LimitKind::Session, None, 10.0),
        window(LimitKind::Model, Some("Fable"), 100.0),
    ];
    assert_eq!(
        routed(
            &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
            &[fable_week.clone()]
        )
        .1,
        Some("opus".into())
    );
    // A window whose reset has passed is not counted.
    let mut reset = claude();
    let mut old = window(LimitKind::Week, None, 100.0);
    old.resets_at = Some(NOW - 1);
    reset.windows = vec![old];
    assert_eq!(
        routed(
            &ask(FactoryKind::Design, FactoryMode::BestQuality, &preferences),
            &[reset]
        )
        .1,
        Some("fable".into())
    );
}

#[test]
fn the_demo_agent_tool_less_and_excluded_agents_are_left_out() {
    let preferences = FactoryPreferences::default();
    let demo = agent("mock", "Demo agent", &[]);
    assert_eq!(
        route_agent(
            &ask(
                FactoryKind::Implementation,
                FactoryMode::Balanced,
                &preferences
            ),
            &[demo.clone(), claude()]
        ),
        "claude"
    );
    // Only the Demo agent: it runs.
    assert_eq!(
        route_agent(
            &ask(
                FactoryKind::Implementation,
                FactoryMode::Balanced,
                &preferences
            ),
            &[demo]
        ),
        "mock"
    );
    // A connection the tools cannot reach is not picked by Auto.
    let mut text_only = codex();
    text_only.tools = false;
    assert_eq!(
        route_agent(
            &ask(
                FactoryKind::Infrastructure,
                FactoryMode::BestQuality,
                &preferences
            ),
            &[text_only, claude()]
        ),
        "claude"
    );
    // Every agent excluded: the coordinator's own agent, saying so.
    let excluded = FactoryPreferences {
        excluded_agents: vec!["claude".into(), "codex".into()],
        ..FactoryPreferences::default()
    };
    let pick = route(
        &ask(FactoryKind::Design, FactoryMode::Balanced, &excluded),
        &[claude(), codex()],
    )
    .unwrap();
    assert_eq!(
        (pick.agent.as_str(), pick.source),
        ("claude", RouteSource::Fallback)
    );
    assert_eq!(pick.model, None);
    assert!(
        route(
            &ask(FactoryKind::Design, FactoryMode::Balanced, &excluded),
            &[]
        )
        .is_err()
    );
}

#[test]
fn unknown_models_and_unreported_ones_still_route() {
    let preferences = FactoryPreferences::default();
    let hermes = agent(
        "hermes",
        "Hermes",
        &[
            ("acme-coder-2-max", "Acme Coder 2 Max"),
            ("acme-coder-2-mini", "Acme Coder 2 Mini"),
        ],
    );
    assert_eq!(
        routed(
            &ask(
                FactoryKind::Implementation,
                FactoryMode::BestQuality,
                &preferences
            ),
            std::slice::from_ref(&hermes)
        )
        .1,
        Some("acme-coder-2-max".into())
    );
    assert_eq!(
        routed(
            &ask(
                FactoryKind::Implementation,
                FactoryMode::LowestCost,
                &preferences
            ),
            &[hermes]
        )
        .1,
        Some("acme-coder-2-mini".into())
    );
    // An agent that never reported its models runs on its default.
    let quiet = agent("pi", "Pi", &[]);
    let pick = route(
        &ask(FactoryKind::Writing, FactoryMode::Balanced, &preferences),
        &[quiet],
    )
    .unwrap();
    assert_eq!((pick.agent.as_str(), pick.model.as_deref()), ("pi", None));
    assert!(pick.note.contains("Pi's default model"), "{}", pick.note);
}

#[test]
fn the_same_inputs_give_the_same_route() {
    let preferences = FactoryPreferences::default();
    let both = [claude(), codex()];
    for kind in FactoryKind::ALL {
        for mode in FactoryMode::ALL {
            let first = route(&ask(*kind, *mode, &preferences), &both).unwrap();
            let again = route(&ask(*kind, *mode, &preferences), &both).unwrap();
            assert_eq!(first, again);
        }
    }
}

#[test]
fn thinking_levels_follow_the_mode_and_the_kind() {
    let offered = levels_of(&["minimal", "low", "medium", "high", "xhigh"]);
    let level = |mode, kind| effort_for(&offered, mode, kind).map(|choice| choice.value.clone());
    assert_eq!(
        level(FactoryMode::BestQuality, FactoryKind::Writing).as_deref(),
        Some("xhigh")
    );
    assert_eq!(
        level(FactoryMode::Balanced, FactoryKind::Review).as_deref(),
        Some("high")
    );
    assert_eq!(
        level(FactoryMode::Balanced, FactoryKind::Writing).as_deref(),
        Some("medium")
    );
    assert_eq!(
        level(FactoryMode::LowestCost, FactoryKind::Logic).as_deref(),
        Some("medium")
    );
    assert_eq!(
        level(FactoryMode::LowestCost, FactoryKind::Design).as_deref(),
        Some("low")
    );
    // Names it does not know leave the model's own default.
    assert_eq!(
        effort_for(
            &levels_of(&["auto"]),
            FactoryMode::Balanced,
            FactoryKind::Design
        ),
        None
    );
    // The nearest rung when the wanted one is missing; between two as near, the lower.
    let two = levels_of(&["low", "max"]);
    assert_eq!(
        effort_for(&two, FactoryMode::Balanced, FactoryKind::Implementation)
            .map(|c| c.value.as_str()),
        Some("low")
    );
    let near = levels_of(&["medium", "max"]);
    assert_eq!(
        effort_for(&near, FactoryMode::Balanced, FactoryKind::Implementation)
            .map(|c| c.value.as_str()),
        Some("medium")
    );
}

#[test]
fn an_assignment_reads_as_its_kind_of_work() {
    for (text, kind) in [
        (
            "Redesign the settings page layout and its colors",
            FactoryKind::Design,
        ),
        (
            "Set up the GitHub Actions pipeline and deploy to Cloudflare",
            FactoryKind::Infrastructure,
        ),
        (
            "Write the landing page copy and the README",
            FactoryKind::Writing,
        ),
        (
            "Add tests for the parser and review the coverage",
            FactoryKind::Review,
        ),
        (
            "Investigate and compare three queue libraries",
            FactoryKind::Research,
        ),
        ("Plan the data model and the API schema", FactoryKind::Logic),
        ("Make the export button work", FactoryKind::Implementation),
    ] {
        assert_eq!(classify(text), kind, "{text}");
    }
}
