import { useState } from "react";
import { commands } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { settle } from "../../lib/ipc";
import { Modal } from "./Modal";
import "./chat-export.css";

const prepareBundle = (chatId: string) => settle(commands.chatDebugBundle(chatId));
const copyBundle = (text: string) => navigator.clipboard.writeText(text);

/**
 * Copy debug bundle (Main): what it holds and that nothing leaves the computer, then one filled
 * answer that first prepares the preview and then copies it. The preview is a quiet field in mono
 * at the terminal's size, editable before anything is copied.
 */
export function DebugBundleDialog({
  chatId,
  onClose,
  prepare = prepareBundle,
  copy = copyBundle,
}: {
  readonly chatId: string;
  readonly onClose: () => void;
  readonly prepare?: (chatId: string) => Promise<string>;
  readonly copy?: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (text === null) setText(await prepare(chatId));
      else {
        await copy(text);
        setCopied(true);
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Copy debug bundle" size="md" onClose={onClose}>
      <div className="chat-export-content">
        <p>
          This chat's newest protocol log and Ghost's version, for a bug report. Nothing is
          uploaded.
        </p>
        <p className="chat-export-note">
          Known tokens are taken out, but messages, code and file paths can remain: read the
          preview, and edit it, before you copy it.
        </p>
        {text !== null ? (
          <label className="ui-field">
            Preview
            <textarea
              className="g-textarea debug-bundle-text"
              value={text}
              spellCheck={false}
              onChange={(event) => {
                setText(event.target.value);
                setCopied(false);
              }}
              rows={14}
            />
          </label>
        ) : null}
        {copied ? (
          <p role="status" className="chat-export-note">
            Copied. Read it once more before you share it.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="ui-error chat-export-error">
            {error}
          </p>
        ) : null}
        <div className="g-dialog-actions">
          <button type="button" className="g-button" disabled={busy} onClick={onClose}>
            {copied ? "Done" : "Cancel"}
          </button>
          <button
            type="button"
            className="g-button g-button-primary"
            disabled={busy || text === ""}
            onClick={() => void run()}
          >
            {busy
              ? text === null
                ? "Preparing…"
                : "Copying…"
              : text === null
                ? "Prepare preview"
                : copied
                  ? "Copy again"
                  : "Copy bundle"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
