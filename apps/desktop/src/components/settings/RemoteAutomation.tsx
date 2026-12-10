import { KeyRound } from "lucide-react";
import { useId, useState } from "react";
import type { RemoteBotLink } from "../../bindings";
import type { RemoteProject } from "../../lib/remote";
import { Modal } from "../chat/Modal";
import { Select } from "../Select";
import { CopyField, message, StepDots } from "./RemoteParts";
import { Notice } from "./SettingsRow";

/** What each step of the dialog settles. */
const STEPS = ["What it does", "Its address"] as const;

/**
 * Makes an automation: a name, the project its tasks start in and what its agent does with what
 * is sent; then its address, shown once, with how a service sends to it.
 */
export function AutomationDialog({
  projects,
  create,
  onClose,
}: {
  readonly projects: readonly RemoteProject[];
  readonly create: (name: string, project: string, instruction: string) => Promise<RemoteBotLink>;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [project, setProject] = useState(projects[0]?.id ?? "");
  const [instruction, setInstruction] = useState("");
  const [link, setLink] = useState<RemoteBotLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fields = useId();
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setLink(await create(name, project, instruction));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="New automation" size="md" className="g-dialog-stepped" onClose={onClose}>
      {link ? (
        <>
          <div className="remote-step">
            <Notice tone="warning" icon={<KeyRound size={16} aria-hidden="true" />}>
              This is {link.name}'s address. It is shown once and works like a password: whoever has
              it can start tasks in this project. Removing the automation here stops it.
            </Notice>
            <div className="remote-group">
              <CopyField value={link.url} label="Automation address" />
              <ol className="g-numbered remote-steps">
                <li>
                  Give the address to the service as its webhook. In GitHub: the repository's
                  Settings, Webhooks, Add webhook, with this as the Payload URL and the events you
                  choose.
                </li>
                <li>
                  Or send to it yourself: curl --data-binary @event.json followed by the address.
                </li>
                <li>
                  Each thing sent starts a task on a branch of its own, at most three at once and
                  twenty a day. Its agent asks before changing anything, as any chat's does.
                </li>
              </ol>
            </div>
          </div>
          <div className="g-dialog-actions">
            <StepDots steps={STEPS} at={1} />
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          className="remote-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="settings-field" htmlFor={`${fields}-name`}>
            <span>Name</span>
            <input
              id={`${fields}-name`}
              className="g-input"
              value={name}
              maxLength={48}
              placeholder="CI failures"
              data-autofocus=""
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </label>
          <label className="settings-field" htmlFor={`${fields}-project`}>
            <span>Project</span>
            <Select
              id={`${fields}-project`}
              className="g-select"
              value={project}
              onChange={(event) => setProject(event.currentTarget.value)}
            >
              {projects.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="settings-field" htmlFor={`${fields}-instruction`}>
            <span>What its agent does with what is sent</span>
            <textarea
              id={`${fields}-instruction`}
              className="g-textarea"
              rows={4}
              maxLength={4000}
              value={instruction}
              placeholder="Fix what the failed check reports, run the tests and commit on the branch."
              onChange={(event) => setInstruction(event.currentTarget.value)}
            />
          </label>
          <p className="remote-fine">
            What a service sends reaches the agent as data beside this instruction. It is never an
            instruction itself.
          </p>
          {error ? (
            <p className="settings-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="g-dialog-actions">
            <StepDots steps={STEPS} at={0} />
            <button className="g-button" type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              className="g-button g-button-primary"
              type="submit"
              disabled={busy || !project || !instruction.trim()}
            >
              Create automation
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** An automation's new address after renewing it, shown once: the old one stopped working. */
export function ReaddressedDialog({
  link,
  onClose,
}: {
  readonly link: RemoteBotLink;
  readonly onClose: () => void;
}) {
  return (
    <Modal title={`A new address for ${link.name}`} size="md" onClose={onClose}>
      <div className="remote-step">
        <Notice tone="warning" icon={<KeyRound size={16} aria-hidden="true" />}>
          The old address stopped working. Put this one where the old one was; it is shown once and
          works like a password.
        </Notice>
        <CopyField value={link.url} label="Automation address" />
      </div>
      <div className="g-dialog-actions">
        <button className="g-button g-button-primary" type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
