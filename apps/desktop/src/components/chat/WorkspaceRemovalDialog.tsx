import "./workspace-removal.css";
import { useEffect, useRef, useState } from "react";
import type {
  FolderBlockers,
  RemovedWorkspace,
  WorkspaceRemovalPreview,
  WorkspaceRemovalTarget,
} from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { busyFolder, type FolderBusyApi } from "../../lib/folderBusy";
import { type WorkspaceRemovalApi, workspaceRemovalApi } from "../../lib/workspaceRemoval";
import { FolderDrawing } from "../art/Drawings";
import { FolderBusy } from "./FolderBusy";
import { Modal } from "./Modal";

/** "2 saved chats", "1 saved chat", "no saved chats". */
export function savedChats(count: number): string {
  if (count === 0) return "no saved chats";
  return `${count} saved ${count === 1 ? "chat" : "chats"}`;
}

/** The dialog's title: the question being asked, or what the list is. */
export function removalTitle(
  target: WorkspaceRemovalTarget | null,
  review: Pick<WorkspaceRemovalPreview, "action" | "name"> | null,
): string {
  if (review) return `${review.action === "remove" ? "Remove" : "Restore"} ${review.name}?`;
  if (!target) return "Removed projects and folders";
  return target.kind === "folder" ? "Remove folder" : "Remove project";
}

export function WorkspaceRemovalDialog({
  target,
  onClose,
  onChanged,
  api = workspaceRemovalApi,
  folderBusy,
}: {
  readonly target: WorkspaceRemovalTarget | null;
  readonly onClose: () => void;
  readonly onChanged: () => Promise<void>;
  readonly api?: WorkspaceRemovalApi;
  readonly folderBusy?: Pick<FolderBusyApi, "stop">;
}) {
  const [items, setItems] = useState<RemovedWorkspace[]>([]);
  const [review, setReview] = useState<WorkspaceRemovalPreview | null>(null);
  const [busy, setBusy] = useState(false);
  // What is being done while busy, for the one line that says so.
  const [doing, setDoing] = useState<"read" | "remove" | "restore">("read");
  const [error, setError] = useState<string | null>(null);
  // Chats still working in the folders: the review stays, and stopping them applies it again.
  const [blocked, setBlocked] = useState<FolderBlockers | null>(null);
  const [loaded, setLoaded] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    setBusy(true);
    setDoing("read");
    const work = target
      ? api.review(target, "remove").then((value) => {
          if (generation.current === current) setReview(value);
        })
      : api.list().then((value) => {
          if (generation.current === current) setItems(value);
        });
    void work
      .catch((reason) => {
        if (generation.current === current) setError(errorMessage(reason));
      })
      .finally(() => {
        if (generation.current === current) {
          setBusy(false);
          setLoaded(true);
        }
      });
    return () => {
      generation.current++;
    };
  }, [api, target]);
  const restore = async (item: RemovedWorkspace) => {
    setBusy(true);
    setDoing("read");
    setError(null);
    try {
      setReview(await api.review(item.target, "restore"));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!review || busy) return;
    const chosen = review;
    setReview(null);
    setBusy(true);
    setDoing(chosen.action === "remove" ? "remove" : "restore");
    setError(null);
    setBlocked(null);
    try {
      await api.apply(chosen.token);
      await onChanged();
      onClose();
    } catch (reason) {
      const blockers = busyFolder(reason);
      if (blockers) {
        setReview(chosen);
        setBlocked(blockers);
      } else setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  const removing = review?.action === "remove";
  return (
    <Modal title={removalTitle(target, review)} size="md" onClose={onClose}>
      <div className="workspace-removal-content">
        {review ? (
          <>
            {/* What happens, in the backend's own words, with how many chats it touches first. */}
            <ul className="workspace-removal-facts">
              <li>
                {review.name} has {savedChats(review.chat_count)}.
              </li>
              {review.notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
            {review.folders.length > 0 ? (
              <details className="workspace-removal-folders">
                <summary>
                  {review.folders.length === 1
                    ? "Its folder on this device"
                    : `Its ${review.folders.length} folders on this device`}
                </summary>
                <ul>
                  {review.folders.map((folder) => (
                    <li key={folder} className="ui-mono">
                      {folder}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {blocked ? (
              <FolderBusy
                blockers={blocked}
                api={folderBusy}
                onStopped={() => {
                  setBlocked(null);
                  void apply();
                }}
              />
            ) : null}
          </>
        ) : !target && loaded && !error ? (
          items.length === 0 ? (
            <div className="g-empty" data-testid="removed-empty" data-boil-host="">
              <FolderDrawing />
              <strong className="g-empty-title">Nothing has been removed</strong>
              <p>
                A project or folder you remove from Ghost is kept here with its chats, until you
                restore it. Its files stay on your disk either way.
              </p>
            </div>
          ) : (
            <>
              <p>
                Removing a project or folder hides its chats. Its files were not deleted. Restore
                one to see its chats again.
              </p>
              <ul className="workspace-removal-list">
                {items.map((item) => (
                  <li key={`${item.target.kind}:${item.target.id}`}>
                    <strong>{item.name}</strong>
                    <button
                      className="g-button g-button-ghost g-button-24"
                      type="button"
                      aria-label={`Restore ${item.name}`}
                      disabled={busy || item.restore_unavailable !== null}
                      onClick={() => void restore(item)}
                    >
                      Restore…
                    </button>
                    <small>
                      {item.target.kind === "folder" ? `Folder in ${item.project_name}` : "Project"}
                      {" · "}
                      {savedChats(item.chat_count)}
                    </small>
                    {item.restore_unavailable ? (
                      <small className="workspace-removal-why">{item.restore_unavailable}</small>
                    ) : null}
                  </li>
                ))}
              </ul>
              {items.length >= 1000 ? (
                <p>
                  These are the 1,000 most recent projects and folders. Restoring some shows older
                  ones.
                </p>
              ) : null}
            </>
          )
        ) : null}
        {busy ? (
          <p role="status" className="workspace-removal-status">
            {doing === "remove" ? "Removing…" : doing === "restore" ? "Restoring…" : "Loading…"}
          </p>
        ) : null}
        {error ? (
          <div className="workspace-removal-error">
            <p role="alert" className="ui-error">
              {error}
            </p>
            <p>Nothing was changed. Close this and try again.</p>
          </div>
        ) : null}
        <footer>
          {review ? (
            <>
              <button className="g-button g-button-ghost" type="button" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                // Filled, not red: nothing is deleted, and it can be undone from the list.
                className="g-button g-button-primary"
                disabled={busy}
                onClick={() => void apply()}
              >
                {removing
                  ? review.target.kind === "folder"
                    ? "Remove folder"
                    : "Remove project"
                  : "Restore"}
              </button>
            </>
          ) : (
            <button className="g-button" type="button" onClick={onClose}>
              Close
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
