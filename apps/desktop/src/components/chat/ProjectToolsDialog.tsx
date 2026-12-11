import { useEffect, useRef, useState } from "react";
import type { ProjectEditor, ProjectShellChoice, ProjectToolsReview } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { editorName, type ProjectToolsApi, projectToolsApi } from "../../lib/projectTools";
import type { TerminalTransport } from "../../lib/terminal";
import { TerminalSheet } from "../TerminalSheet";
import { Modal } from "./Modal";
import "./project-tools.css";

export function ProjectToolsDialog({
  chatId,
  onClose,
  api = projectToolsApi,
}: {
  readonly chatId: string;
  readonly onClose: () => void;
  readonly api?: ProjectToolsApi;
}) {
  const [review, setReview] = useState<ProjectToolsReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [terminal, setTerminal] = useState<{
    shell: ProjectShellChoice;
    folder: string;
    transport: TerminalTransport;
  } | null>(null);
  const alive = useRef(false);
  const acting = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    void revision;
    let current = true;
    setReview(null);
    setBusy(true);
    void api
      .review(chatId)
      .then(
        (value) => {
          if (current) setReview(value);
        },
        (failure) => {
          if (current) setError(errorMessage(failure));
        },
      )
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [chatId, api, revision]);

  const openEditor = async (editor: ProjectEditor) => {
    if (!review || acting.current) return;
    acting.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    const token = review.token;
    setReview(null);
    try {
      await api.openEditor(chatId, token, editor);
      if (alive.current) {
        setNotice(`Opened the folder in ${editorName[editor]}.`);
        setRevision((value) => value + 1);
      }
    } catch (failure) {
      if (alive.current) setError(errorMessage(failure));
    } finally {
      acting.current = false;
      if (alive.current) setBusy(false);
    }
  };
  if (terminal)
    return (
      <TerminalSheet
        agentId="project"
        agentName={terminal.shell.label}
        purpose="project"
        transport={terminal.transport}
        onClose={onClose}
        review={
          <div className="project-terminal-review">
            <p>{terminal.folder}</p>
            <code>
              {terminal.shell.program} {terminal.shell.args.join(" ")}
            </code>
            <p>
              Agents can keep working here. Worktree changes wait until this terminal closes and its
              processes finish.
            </p>
          </div>
        }
      />
    );
  return (
    <Modal
      title="Project tools"
      size="md"
      onClose={onClose}
      className="project-tools-dialog"
      closeDisabled={busy && acting.current}
    >
      <div className="project-tools-body">
        {error ? (
          <p role="alert" className="ui-error">
            {error}
          </p>
        ) : null}
        {notice ? <p role="status">{notice}</p> : null}
        {busy && !review ? <p role="status">Looking at the folder…</p> : null}
        {review ? (
          <>
            <p className="project-tools-path">{review.folder}</p>
            <section aria-labelledby="project-tools-terminal">
              <h3 id="project-tools-terminal">Terminal</h3>
              {review.shells.length ? (
                <div className="project-tools-card">
                  {review.shells.map((shell) => (
                    <div className="project-tools-row" key={shell.id}>
                      <span>
                        <strong>{shell.label}</strong>
                        <span>In this folder. Agents keep working.</span>
                      </span>
                      <button
                        type="button"
                        className="g-button g-button-outline g-button-28"
                        aria-label={`Open a ${shell.label} terminal`}
                        disabled={busy}
                        onClick={() => {
                          setError(null);
                          setNotice(null);
                          setTerminal({
                            shell,
                            folder: review.folder,
                            transport: api.terminal(chatId, shell.id),
                          });
                          setReview(null);
                        }}
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="g-empty project-tools-empty">No supported native shell was found.</p>
              )}
            </section>
            <section aria-labelledby="project-tools-editors">
              <h3 id="project-tools-editors">Open in</h3>
              {review.editors.length ? (
                <div className="project-tools-card">
                  {review.editors.map((editor) => (
                    <div className="project-tools-row" key={editor}>
                      <span>
                        <strong>{editorName[editor]}</strong>
                      </span>
                      <button
                        type="button"
                        className="g-button g-button-ghost g-button-28"
                        aria-label={`Open in ${editorName[editor]}`}
                        disabled={busy}
                        onClick={() => {
                          void openEditor(editor);
                        }}
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="g-empty project-tools-empty">
                  No editor was found where editors are usually installed. Open the folder from
                  yours.
                </p>
              )}
            </section>
          </>
        ) : null}
        {!busy && !review ? (
          <button
            type="button"
            className="g-button"
            onClick={() => {
              setError(null);
              setNotice(null);
              setRevision((value) => value + 1);
            }}
          >
            Look again
          </button>
        ) : null}
      </div>
    </Modal>
  );
}
