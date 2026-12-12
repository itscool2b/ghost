import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CoordinatorRoutine, CoordinatorSnapshot } from "../../bindings";
import { everyWords, type ProjectCoordination, ROUTINE_PRESETS } from "../../lib/coordinator";
import { ago } from "../../lib/plugins/format";
import { Modal } from "../chat/Modal";
import { Select } from "../Select";
import { Card, Empty, Section, Switch } from "../settings/SettingsRow";

/**
 * A prompt the coordinator is sent again and again, for work that never ends: watching pull
 * requests, a daily tidy-up. Routines run only while Ghost is open, and wait while the project is
 * paused.
 */
export function Routines({
  snapshot,
  coordination,
}: {
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
}) {
  const [editing, setEditing] = useState<CoordinatorRoutine | "new" | null>(null);
  return (
    <Section
      title="Routines"
      note="A prompt the coordinator is sent again and again: watching pull requests, a daily tidy-up. Routines run only while Ghost is open."
      action={
        <button
          type="button"
          className="g-button g-button-outline g-button-28"
          data-testid="project-routine-add"
          onClick={() => setEditing("new")}
        >
          <Plus size={14} aria-hidden="true" /> Add routine
        </button>
      }
    >
      {snapshot.routines.length === 0 ? (
        <Empty title="No routines">
          Ask the coordinator to keep watching something, or add one here.
        </Empty>
      ) : (
        <Card testId="project-routines">
          {snapshot.routines.map((routine) => (
            <div key={routine.id} className="g-card-row settings-row" data-testid="project-routine">
              <div className="g-card-text">
                <div>
                  <strong className="g-card-name">{routine.title}</strong>
                  <span className="g-card-line">
                    {everyWords(routine.every_minutes)}
                    {routine.enabled
                      ? snapshot.paused
                        ? " · waits while the project is paused"
                        : ` · next ${ago(routine.next_at)}`
                      : " · off"}
                    {routine.last_at ? ` · last ran ${ago(routine.last_at)}` : ""}
                  </span>
                  <span className="g-card-line factory-report">{routine.prompt}</span>
                </div>
              </div>
              <span className="g-card-aside">
                <button
                  type="button"
                  className="g-button g-button-ghost g-button-28"
                  onClick={() => setEditing(routine)}
                >
                  Edit
                </button>
                <Switch
                  label={`Run ${routine.title}`}
                  checked={routine.enabled}
                  disabled={coordination.busy}
                  onChange={(enabled) =>
                    void coordination.apply({
                      type: "routine_save",
                      id: routine.id,
                      title: routine.title,
                      prompt: routine.prompt,
                      every_minutes: routine.every_minutes,
                      enabled,
                    })
                  }
                />
              </span>
            </div>
          ))}
        </Card>
      )}
      {editing ? (
        <RoutineDialog
          routine={editing === "new" ? null : editing}
          coordination={coordination}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Section>
  );
}

function RoutineDialog({
  routine,
  coordination,
  onClose,
}: {
  readonly routine: CoordinatorRoutine | null;
  readonly coordination: ProjectCoordination;
  readonly onClose: () => void;
}) {
  const [title, setTitle] = useState(routine?.title ?? "");
  const [prompt, setPrompt] = useState(routine?.prompt ?? "");
  const [minutes, setMinutes] = useState(routine?.every_minutes ?? 60);
  const [failed, setFailed] = useState(false);
  const presets = ROUTINE_PRESETS.some((preset) => preset.minutes === minutes)
    ? ROUTINE_PRESETS
    : [...ROUTINE_PRESETS, { minutes, name: `Every ${minutes} minutes` }];
  return (
    <Modal title={routine ? "Routine" : "New routine"} size="md" onClose={onClose}>
      <form
        className="factory-form"
        data-testid="project-routine-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setFailed(false);
          const done = await coordination.apply({
            type: "routine_save",
            id: routine?.id ?? null,
            title: title.trim(),
            prompt: prompt.trim(),
            every_minutes: minutes,
            enabled: routine?.enabled ?? true,
          });
          if (done) onClose();
          else setFailed(true);
        }}
      >
        <label className="ui-field">
          <span>Name</span>
          <input
            className="g-input"
            aria-label="Name"
            value={title}
            maxLength={120}
            placeholder="Watch pull requests"
            // biome-ignore lint/a11y/noAutofocus: a dialog opened to name a routine starts in its name.
            autoFocus={!routine}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
        </label>
        <label className="ui-field">
          <span>What the coordinator is asked each time</span>
          <textarea
            className="g-textarea"
            aria-label="Prompt"
            rows={5}
            value={prompt}
            placeholder="Check the open pull requests of this repository. Fix failing checks, answer review comments, and tell me only what needs me."
            onChange={(event) => setPrompt(event.currentTarget.value)}
          />
        </label>
        <label className="ui-field">
          <span>How often</span>
          <Select
            className="g-select"
            aria-label="How often"
            value={String(minutes)}
            onChange={(event) => setMinutes(Number(event.currentTarget.value))}
          >
            {presets.map((preset) => (
              <option key={preset.minutes} value={String(preset.minutes)}>
                {preset.name}
              </option>
            ))}
          </Select>
        </label>
        {failed ? (
          <p role="alert" className="ui-error">
            {coordination.error ?? "The routine was not saved."}
          </p>
        ) : null}
        <div className="g-dialog-actions factory-form-actions">
          {routine ? (
            <button
              type="button"
              className="g-button g-button-ghost factory-danger"
              disabled={coordination.busy}
              onClick={async () => {
                if (await coordination.apply({ type: "routine_delete", id: routine.id })) onClose();
              }}
            >
              <Trash2 size={14} aria-hidden="true" /> Remove
            </button>
          ) : null}
          <span className="factory-space" />
          <button type="button" className="g-button g-button-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="g-button g-button-primary"
            data-testid="project-routine-save"
            disabled={coordination.busy || !title.trim() || !prompt.trim()}
          >
            {routine ? "Save" : "Add routine"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
