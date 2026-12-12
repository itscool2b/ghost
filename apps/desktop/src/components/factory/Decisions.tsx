import { useEffect, useState } from "react";
import type { CoordinatorSnapshot } from "../../bindings";
import { type ProjectCoordination, sourceName } from "../../lib/coordinator";
import { bytesOf } from "../../lib/factory";
import { ago } from "../../lib/plugins/format";
import { Card, Empty, Section } from "../settings/SettingsRow";

/**
 * What has been settled. Every agent is shown this log before it works, the person's entries apart
 * from the coordinator's, and entries are only ever added, so a decision made once is not lost when
 * an agent rewrites its notes. Workers cannot write here.
 */
export function Decisions({
  snapshot,
  coordination,
  onDirty,
}: {
  readonly snapshot: CoordinatorSnapshot;
  readonly coordination: ProjectCoordination;
  readonly onDirty: (what: "decision", dirty: boolean) => void;
}) {
  const [text, setText] = useState("");
  const bytes = bytesOf(text);
  const typed = text.trim() !== "";
  useEffect(() => {
    onDirty("decision", typed);
    return () => onDirty("decision", false);
  }, [typed, onDirty]);
  return (
    <Section
      title="Decisions"
      note="What has been settled. Every agent reads this log, yours apart from the coordinator's, and nothing in it is ever rewritten."
    >
      <form
        className="factory-decision-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await coordination.apply({ type: "decision_add", text: text.trim() })) setText("");
        }}
      >
        <textarea
          className="g-textarea"
          aria-label="A decision"
          rows={2}
          value={text}
          placeholder="What was decided, why, and what was turned down. For example: TypeScript, not Python, since the rest of the code is."
          onChange={(event) => setText(event.currentTarget.value)}
        />
        <button
          type="submit"
          className="g-button g-button-outline g-button-28"
          data-testid="project-decision-add"
          disabled={coordination.busy || !typed || bytes > snapshot.limits.decision_bytes}
        >
          Record
        </button>
      </form>
      {snapshot.decisions.length === 0 ? (
        <Empty title="Nothing decided yet">
          The coordinator records what you approve; you can record a decision here too.
        </Empty>
      ) : (
        <Card testId="project-decisions">
          {snapshot.decisions.map((decision) => (
            <div
              key={decision.number}
              className="g-card-row settings-row factory-decision"
              data-testid="project-decision"
              data-retracted={decision.retracted ? "" : undefined}
            >
              <div className="g-card-text">
                <span className="factory-number">D-{decision.number}</span>
                <div>
                  <p className="factory-decision-text">{decision.text}</p>
                  <span className="g-card-line">
                    {sourceName(decision.source)} · {ago(decision.created_at)}
                    {decision.retracted ? " · taken back, agents are not shown it" : ""}
                  </span>
                </div>
              </div>
              {decision.retracted ? null : (
                <button
                  type="button"
                  className="g-button g-button-ghost g-button-28"
                  data-tip="Keep it in the log, struck out, and stop showing it to agents"
                  aria-label={`Take back D-${decision.number}`}
                  disabled={coordination.busy}
                  onClick={() =>
                    void coordination.apply({ type: "decision_retract", number: decision.number })
                  }
                >
                  Take back
                </button>
              )}
            </div>
          ))}
        </Card>
      )}
    </Section>
  );
}
