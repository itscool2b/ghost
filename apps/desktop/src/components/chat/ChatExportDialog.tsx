import { useEffect, useRef, useState } from "react";
import { commands } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { settle } from "../../lib/ipc";
import { Modal } from "./Modal";
import "./chat-export.css";

const exportSavedChat = (chatId: string) => settle(commands.chatExportMarkdown(chatId));

/** The file's own name, for the row that says where it went; the whole path sits under it. */
function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * Export this chat (Main): what the file holds in one sentence, what it does not and that it is
 * not encrypted in grey, then one filled answer. Once saved, the file is a card of one row (its
 * name, where it is under it) and Done is the answer.
 */
export function ChatExportDialog({
  chatId,
  onClose,
  save = exportSavedChat,
}: {
  readonly chatId: string;
  readonly onClose: () => void;
  readonly save?: (chatId: string) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [canceled, setCanceled] = useState(false);
  const done = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone once the file is saved: Done takes the focus.
  useEffect(() => {
    if (path) done.current?.focus();
  }, [path]);
  const exportChat = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setCanceled(false);
    try {
      const result = await save(chatId);
      setPath(result);
      setCanceled(result === null);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Export this chat" onClose={onClose} closeDisabled={busy}>
      <div className="chat-export-content">
        {path ? (
          <div className="ui-rows-group" role="status">
            <p className="ui-rows-label">Saved as Markdown</p>
            <div className="ui-rows">
              <div>
                <span className="ui-rows-name">{fileName(path)}</span>
                <span className="ui-rows-detail ui-mono">{path}</span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <p>Saves this chat's messages and tool activity as a Markdown file.</p>
            <p className="chat-export-note">
              A response still running may be cut short; queued drafts and attached files are left
              out. The file is not encrypted, so anyone who can open it can read the chat. An
              existing file is never replaced.
            </p>
          </>
        )}
        {canceled ? (
          <p role="status" className="chat-export-note">
            Nothing was saved.
          </p>
        ) : null}
        {error ? (
          <p className="ui-error chat-export-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="g-dialog-actions">
          {path ? (
            <button
              type="button"
              className="g-button g-button-primary"
              ref={done}
              onClick={onClose}
            >
              Done
            </button>
          ) : (
            <>
              <button type="button" className="g-button" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="g-button g-button-primary"
                disabled={busy}
                onClick={() => void exportChat()}
              >
                {busy ? "Saving…" : error ? "Try again" : "Choose where to save"}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
