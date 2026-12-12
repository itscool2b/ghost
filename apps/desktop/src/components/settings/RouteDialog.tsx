import { AgentMark } from "@ghost/ui/graphite";
import { useState } from "react";
import type { AgentEntry, FactoryKind, FactoryRoute } from "../../bindings";
import { KIND_DETAILS, KIND_LABELS, routableAgents } from "../../lib/factory";
import type { GeneralApi } from "../../lib/setup";
import { Modal } from "../chat/Modal";
import { useModelChoices } from "../chat/RolePicker";
import { Select } from "../Select";
import { defaultLevelChoices, defaultModelChoices } from "./GeneralPanel";

/**
 * Settings > Software Factory: the rule for one kind of work. Auto gives the kind to the router;
 * a rule names the agent, and optionally its model and thinking level, every chat of the kind
 * starts on. The agents offered are those ready here (the Demo agent never), and the saved one
 * even when it is not, so a rule never silently changes.
 */
export function RouteDialog({
  kind,
  rule,
  agents,
  lists,
  onSave,
  onClose,
}: {
  readonly kind: FactoryKind;
  readonly rule: FactoryRoute | null;
  readonly agents: readonly AgentEntry[] | null;
  readonly lists: Pick<GeneralApi, "models" | "thinking">;
  /** Saves the rule (`null`: Auto). The window shows it at once and saves it in turn. */
  readonly onSave: (rule: FactoryRoute | null) => void;
  readonly onClose: () => void;
}) {
  const ready = routableAgents(agents);
  const [auto, setAuto] = useState(rule === null);
  // The dialog opens on the choice it was opened with.
  const [opened] = useState(rule === null ? "auto" : "rule");
  const [agent, setAgent] = useState<string | null>(rule?.agent ?? ready[0]?.id ?? null);
  const [model, setModel] = useState<string | null>(rule?.model ?? null);
  const [effort, setEffort] = useState<string | null>(rule?.effort ?? null);
  const { models, levels } = useModelChoices(lists, auto ? null : agent, model);
  const offered = ready.map((entry) => ({ id: entry.id, name: entry.name }));
  if (agent && !offered.some((entry) => entry.id === agent))
    offered.push({
      id: agent,
      name: `${agents?.find((entry) => entry.id === agent)?.name ?? agent} (not ready here)`,
    });
  const modelChoices = defaultModelChoices(models, model);
  const levelChoices = defaultLevelChoices(levels, effort);
  const agentName = offered.find((entry) => entry.id === agent)?.name ?? agent ?? "";
  const label = KIND_LABELS[kind];
  return (
    <Modal title={label} size="md" onClose={onClose}>
      <form
        className="settings-route"
        data-testid="settings-route-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(auto || !agent ? null : { agent, model, effort });
          onClose();
        }}
      >
        <p className="settings-route-lead">{KIND_DETAILS[kind]}</p>
        <fieldset className="g-segmented settings-route-choice">
          <legend className="sr-only">Who does {label.toLowerCase()}</legend>
          <label className="g-segment">
            <input
              type="radio"
              name="settings-route-choice"
              data-testid="settings-route-auto"
              data-autofocus={opened === "auto" ? "" : undefined}
              checked={auto}
              onChange={() => setAuto(true)}
            />
            Auto
          </label>
          <label className="g-segment">
            <input
              type="radio"
              name="settings-route-choice"
              data-testid="settings-route-rule"
              data-autofocus={opened === "rule" ? "" : undefined}
              checked={!auto}
              disabled={offered.length === 0}
              onChange={() => setAuto(false)}
            />
            Always this agent
          </label>
        </fieldset>
        {auto ? (
          <p className="settings-route-note" data-testid="settings-route-auto-note">
            The router picks the agent, model and thinking level by the mode you chose, from the
            agents it may pick.
          </p>
        ) : (
          <div className="settings-route-fields">
            <label className="ui-field">
              <span>Agent</span>
              <span className="settings-route-agent">
                {agent ? (
                  <span className="settings-agent-mark" aria-hidden="true">
                    <AgentMark agent={agent} size={16} />
                  </span>
                ) : null}
                <Select
                  className="g-select"
                  aria-label="Agent"
                  data-testid="settings-route-agent"
                  value={agent ?? ""}
                  onChange={(event) => {
                    setAgent(event.currentTarget.value || null);
                    setModel(null);
                    setEffort(null);
                  }}
                >
                  {offered.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </Select>
              </span>
            </label>
            <label className="ui-field">
              <span>Model</span>
              <Select
                className="g-select"
                aria-label="Model"
                data-testid="settings-route-model"
                value={model ?? ""}
                disabled={modelChoices.length === 0}
                onChange={(event) => {
                  const next = event.currentTarget.value || null;
                  if (next !== model) setEffort(null);
                  setModel(next);
                }}
              >
                <option value="">The agent's default</option>
                {modelChoices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.name}
                  </option>
                ))}
              </Select>
              {modelChoices.length === 0 ? (
                <small className="settings-route-hint">
                  {agentName} lists its models once one of its chats starts.
                </small>
              ) : null}
            </label>
            <label className="ui-field">
              <span>Thinking</span>
              <Select
                className="g-select"
                aria-label="Thinking"
                data-testid="settings-route-thinking"
                value={effort ?? ""}
                disabled={levelChoices.length === 0}
                onChange={(event) => setEffort(event.currentTarget.value || null)}
              >
                <option value="">The model's default</option>
                {levelChoices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.name}
                  </option>
                ))}
              </Select>
              {levelChoices.length === 0 && modelChoices.length > 0 ? (
                <small className="settings-route-hint">
                  {agentName} lists this model's thinking levels once it has run it.
                </small>
              ) : null}
            </label>
          </div>
        )}
        <div className="g-dialog-actions">
          <button type="button" className="g-button g-button-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="g-button g-button-primary"
            data-testid="settings-route-save"
            disabled={!auto && !agent}
          >
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
