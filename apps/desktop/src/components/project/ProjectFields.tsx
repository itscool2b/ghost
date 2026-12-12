import { type ReactNode, useEffect, useState } from "react";
import type { AgentEntry, ConfigChoice } from "../../bindings";
import { PROJECT_COLORS } from "../../lib/projectColors";
import { Select } from "../Select";
import { defaultModelChoices } from "../settings/GeneralPanel";
import { Card, Row } from "../settings/SettingsRow";
import "./project-fields.css";

/**
 * What a project's form keeps: its name, its colour and what its new chats start with. The New
 * project dialog and the project page's Settings tab ask the same fields, from these cards.
 */
export interface ProjectDraft {
  readonly name: string;
  readonly color: string | null;
  readonly agent: string;
  readonly model: string;
}

/** The model as it is saved: none without an agent, and no stray spaces. */
export const savedModel = (draft: ProjectDraft): string => (draft.agent ? draft.model.trim() : "");

/** The line under a project's default agent and model. */
export function defaultsNote(agentName: string, listed: boolean): string {
  if (!agentName) return "New chats in this project ask which agent to use.";
  return listed
    ? `New chats in this project start with ${agentName} on this model.`
    : `${agentName} lists its models once one of its chats has run. Until then, type a model's ID here, or leave it empty for ${agentName}'s default.`;
}

/**
 * What `agent` has listed of its models, for a project's default model. An agent lists its models
 * once one of its chats has run, so an empty list is ordinary: the model is then typed, as it
 * always could be.
 */
export function useListedModels(
  models: (agentId: string) => Promise<ConfigChoice[]>,
  agent: string,
): readonly ConfigChoice[] {
  const [listed, setListed] = useState<readonly ConfigChoice[]>([]);
  useEffect(() => {
    let live = true;
    setListed([]);
    if (agent)
      models(agent).then(
        (value) => {
          if (live) setListed(value);
        },
        () => {
          // Not listed yet.
        },
      );
    return () => {
      live = false;
    };
  }, [models, agent]);
  return listed;
}

/**
 * A project's default model: chosen from what its agent listed (`choices`, with a saved model the
 * agent no longer lists kept in), or typed while the agent has listed none.
 */
export function DefaultModelControl({
  choices,
  value,
  onChange,
  label,
  describedBy,
  className,
}: {
  readonly choices: readonly { readonly value: string; readonly name: string }[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Its name, where no label around it gives one. */
  readonly label?: string;
  readonly describedBy?: string;
  readonly className?: string;
}) {
  return choices.length > 0 ? (
    <Select
      className={className ? `g-select ${className}` : "g-select"}
      data-testid="project-default-model"
      value={value}
      aria-label={label}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">The agent's default</option>
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.name}
        </option>
      ))}
    </Select>
  ) : (
    <input
      className={className ? `g-input ${className}` : "g-input"}
      data-testid="project-default-model"
      value={value}
      maxLength={256}
      spellCheck={false}
      placeholder="The agent's default"
      aria-label={label}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}

/**
 * A project's name and colour, one card of rows. `children` are more rows in the same card (the
 * New project dialog's folder). A missing name is said once the name was touched, so a new
 * project's dialog does not open on a warning.
 */
export function ProjectIdentityCard({
  draft,
  onChange,
  group,
  autoFocus = false,
  children,
}: {
  readonly draft: ProjectDraft;
  readonly onChange: (change: Partial<ProjectDraft>) => void;
  /** The colour radios' group name, unique on the page. */
  readonly group: string;
  /** The dialog opens on the name. */
  readonly autoFocus?: boolean;
  readonly children?: ReactNode;
}) {
  const [touched, setTouched] = useState(false);
  const missing = draft.name.trim() === "";
  return (
    <Card testId="project-settings-identity">
      <Row
        title="Name"
        detail={
          touched && missing ? (
            <span className="project-fields-problem">A project needs a name.</span>
          ) : undefined
        }
      >
        <input
          className="g-input project-fields-name"
          aria-label="Project name"
          data-testid="project-settings-name"
          data-autofocus={autoFocus || undefined}
          value={draft.name}
          maxLength={128}
          required
          aria-invalid={touched && missing}
          onChange={(event) => {
            setTouched(true);
            onChange({ name: event.currentTarget.value });
          }}
        />
      </Row>
      <Row title="Color" detail="A small spot beside its name on its page.">
        <fieldset className="g-segmented project-fields-colors" data-testid="project-color">
          <legend className="sr-only">Project color</legend>
          {PROJECT_COLORS.map(({ value, tone, name }) => (
            <label key={value} className="g-segment">
              <input
                type="radio"
                name={group}
                value={value}
                checked={draft.color === value}
                onChange={() => onChange({ color: value })}
              />
              <span className="overlay-spot" data-tone={tone} aria-hidden="true" />
              {name}
            </label>
          ))}
        </fieldset>
      </Row>
      {children}
    </Card>
  );
}

/**
 * What a project's new chats start with, one card of rows: the agent, and once there is one, its
 * model, from its list when it has listed its models and typed when it has not. Changing the
 * agent forgets the other agent's model.
 */
export function ProjectDefaultsCard({
  draft,
  onChange,
  agents,
  models,
}: {
  readonly draft: ProjectDraft;
  readonly onChange: (change: Partial<ProjectDraft>) => void;
  readonly agents: readonly AgentEntry[] | null;
  /** The models an agent has listed. Rejects when it has listed none. */
  readonly models: (agentId: string) => Promise<ConfigChoice[]>;
}) {
  const listed = useListedModels(models, draft.agent);
  const choices = listed.length > 0 ? defaultModelChoices(listed, draft.model || null) : [];
  const agentName = (agents ?? []).find((item) => item.id === draft.agent)?.name ?? "";
  return (
    <Card testId="project-settings-defaults">
      <Row
        title="Agent"
        setting="Default agent"
        detail={draft.agent ? undefined : defaultsNote("", false)}
      >
        <Select
          className="g-select project-fields-agent"
          aria-label="Default agent"
          data-testid="project-default-agent"
          value={draft.agent}
          onChange={(event) => onChange({ agent: event.currentTarget.value, model: "" })}
        >
          <option value="">Choose when starting a chat</option>
          {(agents ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </Row>
      {draft.agent ? (
        <Row
          title="Model"
          setting="Default model"
          detail={defaultsNote(agentName || draft.agent, choices.length > 0)}
        >
          <DefaultModelControl
            className="project-fields-model"
            choices={choices}
            value={draft.model}
            label="Default model"
            onChange={(model) => onChange({ model })}
          />
        </Row>
      ) : null}
    </Card>
  );
}
