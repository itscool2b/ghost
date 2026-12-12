import { Factory } from "lucide-react";
import { DEFAULT_GENERAL } from "../../lib/setup";
import type { Preferences } from "./preferences";
import { Card, Fold, Row, Switch } from "./SettingsRow";

/**
 * Settings > Experiments (owner, 19 November 2026: "add it as an experimental feature so in
 * settings u can see experiment features if u enable the whole UI and functionality should
 * work"). Each experiment is one switch that applies at once: on, its whole interface and
 * behaviour are there; off, they are gone and what was made with it is kept. Software Factory was
 * "Coordinated projects" until 11 December 2026; the switch it saves keeps that name.
 */
export function ExperimentsPage({
  prefs,
  onFactory,
}: {
  readonly prefs: Preferences;
  /** Opens Settings > Software Factory, where its rules are. */
  readonly onFactory?: () => void;
}) {
  const general = prefs.shown?.general ?? DEFAULT_GENERAL;
  const on = general.coordinated_projects;
  return (
    <>
      <Card>
        <Row
          title="Software Factory"
          mark={<Factory size={16} />}
          detail="Give a project a task: a coordinator plans it and hands each part to a worker on the agent, model and thinking level you chose for that kind of work. Open it from the sidebar."
        >
          <Switch
            label="Software Factory"
            testId="settings-coordinated-projects"
            checked={on}
            disabled={!prefs.saved}
            onChange={(enabled) => prefs.change({ type: "coordinated_projects", enabled })}
          />
        </Row>
        {on && onFactory ? (
          <Row
            title="Who does what"
            setting="Software Factory rules"
            detail="Which agent, model and thinking level each kind of work runs on."
          >
            <button
              type="button"
              className="g-button g-button-outline g-button-28"
              data-testid="settings-factory-open"
              onClick={onFactory}
            >
              Open
            </button>
          </Row>
        ) : null}
      </Card>
      <Fold summary="What the Software Factory can and cannot do">
        <p>
          The coordinator and its workers are ordinary chats on this computer, run by the agents you
          already use, so their turns are billed as any chat's. A worker starts in one of the
          project's own folders, in its own Git worktree where the folder is a repository, with the
          access level your new chats get; the coordinator cannot raise it, and a worker cannot
          start workers. Only you pause, resume or change the brief, and only you and the
          coordinator record decisions. At most 4 workers work at once, and Ghost pauses a project
          whose coordinator was sent 60 reports and routines in an hour. Routines run only while
          Ghost is open. Devices and bots you paired see these chats as the chats they are, and get
          no project tools.
        </p>
      </Fold>
    </>
  );
}
