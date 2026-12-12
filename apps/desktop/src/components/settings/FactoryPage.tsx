import { AgentMark } from "@ghost/ui/graphite";
import { useEffect, useState } from "react";
import type { AgentEntry, FactoryKind, FactoryRoute, RouteChoice } from "../../bindings";
import { type CoordinatorApi, coordinatorApi } from "../../lib/coordinator";
import { errorMessage } from "../../lib/errors";
import {
  FACTORY_KINDS,
  FACTORY_MODES,
  KIND_DETAILS,
  KIND_LABELS,
  MODE_DETAILS,
  MODE_LABELS,
  routableAgents,
  routeWords,
  ruleWords,
} from "../../lib/factory";
import { DEFAULT_GENERAL, type GeneralApi } from "../../lib/setup";
import { PreferencesError } from "./GeneralPanel";
import type { Preferences } from "./preferences";
import { RouteDialog } from "./RouteDialog";
import { Card, Empty, Fold, Notice, Row, Section, Switch } from "./SettingsRow";

/**
 * What a kind's row says under its name: what the kind covers, and what runs it now when that is
 * not simply the rule (Auto, or a rule whose agent is not ready here).
 */
function kindDetail(
  kind: FactoryKind,
  rule: FactoryRoute | null,
  now: RouteChoice | null,
  agents: readonly AgentEntry[] | null,
): string {
  if (!now || now.source === "rule") return KIND_DETAILS[kind];
  if (rule) {
    const name = agents?.find((agent) => agent.id === rule.agent)?.name ?? rule.agent;
    return `${name} is not ready here, so the router picks ${routeWords(now)} for now.`;
  }
  return `${KIND_DETAILS[kind]} The router picks ${routeWords(now)} now.`;
}

/**
 * Settings > Software Factory (an experiment; owner, 11 December 2026: "per kind of work...
 * which harness, which model, which thinking level", and an auto router "cost efficiency,
 * balanced, absolute best quality"). Who does each kind of work, the router's mode, and the agents
 * it may pick. Shown while the experiment is on; Rust decides (ghost-core/src/factory/router.rs).
 */
export function FactoryPage({
  prefs,
  lists,
  routes = coordinatorApi.routes,
  onAgents,
}: {
  readonly prefs: Preferences;
  /** The agents here, and the models and levels each has listed. */
  readonly lists: GeneralApi;
  /** What each kind resolves to now (`factory_routes`); previews pass a fixture. */
  readonly routes?: CoordinatorApi["routes"];
  /** Opens Settings > Agents, for a computer with no agent ready. */
  readonly onAgents?: () => void;
}) {
  const general = prefs.shown?.general ?? DEFAULT_GENERAL;
  const factory = general.factory;
  const [agents, setAgents] = useState<readonly AgentEntry[] | null>(null);
  const [resolved, setResolved] = useState<readonly RouteChoice[] | null>(null);
  const [unresolved, setUnresolved] = useState<string | null>(null);
  const [editing, setEditing] = useState<FactoryKind | null>(null);
  const revision = prefs.saved?.preferences.revision ?? null;
  useEffect(() => {
    let live = true;
    lists.agents().then(
      (value) => {
        if (live) setAgents(value);
      },
      () => {
        if (live) setAgents([]);
      },
    );
    return () => {
      live = false;
    };
  }, [lists]);
  // What each kind runs on now, read again after every saved change.
  useEffect(() => {
    if (revision === null) return;
    let live = true;
    routes(null).then(
      (value) => {
        if (!live) return;
        setResolved(value);
        setUnresolved(null);
      },
      (failure) => {
        if (live) setUnresolved(errorMessage(failure));
      },
    );
    return () => {
      live = false;
    };
  }, [routes, revision]);
  const disabled = !prefs.saved;
  const ready = routableAgents(agents);
  const editingRule = editing ? (factory.routes[editing] ?? null) : null;
  return (
    <>
      <Section
        title="Who does what"
        note="Each kind of work runs on your rule for it, or on the router's pick when it has none."
      >
        <Card testId="settings-factory-routes">
          {FACTORY_KINDS.map((kind) => {
            const rule = factory.routes[kind] ?? null;
            const now = resolved?.find((entry) => entry.kind === kind) ?? null;
            // A rule in effect reads as Rust names it ("GPT-6.3 Astra"); a saved one as it is kept.
            const words =
              rule && now?.source === "rule" ? routeWords(now) : ruleWords(rule, agents);
            return (
              <Row
                key={kind}
                title={KIND_LABELS[kind]}
                detail={kindDetail(kind, rule, now, agents)}
              >
                <button
                  type="button"
                  className="g-button g-button-outline g-button-28 settings-factory-rule"
                  data-testid="settings-factory-rule"
                  data-kind={kind}
                  aria-label={`${KIND_LABELS[kind]}: ${words}. Change`}
                  disabled={disabled}
                  onClick={() => setEditing(kind)}
                >
                  <span className="settings-factory-rule-words">{words}</span>
                </button>
              </Row>
            );
          })}
        </Card>
        {unresolved ? (
          <Notice tone="warning" role="status" className="settings-factory-unresolved">
            <p>What the router picks now could not be read: {unresolved}</p>
          </Notice>
        ) : null}
      </Section>
      <Section title="Auto router">
        <Card testId="settings-factory-router">
          <Row title="Mode" setting="Router mode" detail={MODE_DETAILS[factory.mode]}>
            <fieldset
              className="g-segmented settings-control"
              disabled={disabled}
              data-testid="settings-factory-mode"
            >
              <legend className="sr-only">Router mode</legend>
              {FACTORY_MODES.map((mode) => (
                <label key={mode} className="g-segment">
                  <input
                    type="radio"
                    name="settings-factory-mode"
                    value={mode}
                    checked={factory.mode === mode}
                    onChange={() => prefs.change({ type: "factory_mode", mode })}
                  />
                  {MODE_LABELS[mode]}
                </label>
              ))}
            </fieldset>
          </Row>
          <Row
            title="Avoid accounts near their limit"
            detail="Skips an account that has used 95% of its limit for the model, and ranks one past 80% lower."
          >
            <Switch
              label="Avoid accounts near their limit"
              testId="settings-factory-avoid"
              checked={factory.avoid_near_limit}
              disabled={disabled}
              onChange={(enabled) => prefs.change({ type: "factory_avoid_near_limit", enabled })}
            />
          </Row>
        </Card>
      </Section>
      <Section
        title="Agents it may pick"
        setting="Agents it may pick"
        note="The router and the coordinator choose from these. Your rules can still name any agent."
      >
        {agents === null ? (
          <p className="settings-factory-loading" role="status">
            Reading the agents on this computer…
          </p>
        ) : ready.length === 0 ? (
          <Empty
            title="No agent is ready"
            testId="settings-factory-no-agents"
            action={
              onAgents ? (
                <button type="button" className="g-button g-button-outline" onClick={onAgents}>
                  Open Agents
                </button>
              ) : undefined
            }
          >
            Install an agent and sign in to it, and the router can pick it.
          </Empty>
        ) : (
          <Card testId="settings-factory-agents">
            {ready.map((agent) => {
              const allowed = !factory.excluded_agents.includes(agent.id);
              return (
                <Row
                  key={agent.id}
                  title={agent.name}
                  setting={`agent:${agent.id}`}
                  mark={<AgentMark agent={agent.id} size={16} />}
                  detail={allowed ? undefined : "Left out: only a rule of yours puts work on it."}
                >
                  <Switch
                    label={`Let the router pick ${agent.name}`}
                    testId="settings-factory-agent"
                    checked={allowed}
                    disabled={disabled}
                    onChange={(value) =>
                      prefs.change({ type: "factory_agent", agent_id: agent.id, allowed: value })
                    }
                  />
                </Row>
              );
            })}
          </Card>
        )}
      </Section>
      <Fold summary="How the router decides">
        <p>
          Each model has a score from 1 to 10 for each kind of work and a cost tier, set from public
          leaderboards in December 2026 (Design Arena, Terminal-Bench 2.1, BenchLM and EQ-Bench).
          Best quality takes the top score. Balanced takes the cheapest model within a point of it,
          and Lowest cost the cheapest within three. A model scores a point lower outside its own
          agent (Claude models in Claude Code, GPT models in Codex, Grok in Grok Build), and so does
          an account past 80% of its limit. The thinking level follows the mode and the kind. Only
          agents that can use Ghost's project tools are picked, and the Demo agent never. Every
          worker in the Software Factory says what it runs on and why.
        </p>
      </Fold>
      <PreferencesError prefs={prefs} />
      {editing ? (
        <RouteDialog
          kind={editing}
          rule={editingRule}
          agents={agents}
          lists={lists}
          onSave={(route) => prefs.change({ type: "factory_route", kind: editing, route })}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
