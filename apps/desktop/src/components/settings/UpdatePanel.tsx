import { useEffect, useRef, useState } from "react";
import type { UpdateStatus } from "../../bindings";
import { errorMessage } from "../../lib/errors";
import { UPDATE_LABEL, type UpdatesApi, updateBusy } from "../../lib/updates";
import { Notice } from "./SettingsRow";

/**
 * The Updates row of About: the phase as its label, the version under it, and the one next step
 * at right. Progress, release notes, the install question and errors open under the row. Download
 * and Install each read the release feed again first (src-tauri/src/updater.rs), so they always
 * get the newest version, even one released since the check that found an update.
 */
export function UpdatePanel({ api }: { readonly api: UpdatesApi }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const alive = useRef(false);
  const operation = useRef(false);
  const epoch = useRef(0);

  useEffect(() => {
    alive.current = true;
    const request = ++epoch.current;
    api.status().then(
      (next) => {
        if (alive.current && epoch.current === request) setStatus(next);
      },
      (failure) => {
        if (alive.current && epoch.current === request) setError(errorMessage(failure));
      },
    );
    return () => {
      alive.current = false;
      epoch.current++;
    };
  }, [api]);

  const phase = status?.phase;
  useEffect(() => {
    if (!busy && (!phase || !updateBusy(phase))) return;
    let canceled = false;
    let reading = false;
    const timer = setInterval(() => {
      if (reading) return;
      reading = true;
      const request = epoch.current;
      api
        .status()
        .then(
          (next) => {
            if (!canceled && epoch.current === request) setStatus(next);
          },
          () => undefined,
        )
        .finally(() => {
          reading = false;
        });
    }, 500);
    return () => {
      canceled = true;
      clearInterval(timer);
    };
  }, [api, busy, phase]);

  const run = async (action: "status" | "check" | "download" | "install") => {
    if (operation.current) return;
    operation.current = true;
    epoch.current++;
    setBusy(true);
    setError(null);
    setConfirm(false);
    try {
      const next = await api[action]();
      if (alive.current) setStatus(next);
    } catch (failure) {
      if (alive.current) setError(errorMessage(failure));
    } finally {
      epoch.current++;
      operation.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const working = busy || (phase !== undefined && updateBusy(phase));
  const action = "g-button g-button-outline g-button-28";
  return (
    <section
      className="g-card-row settings-row"
      aria-label="Application updates"
      data-setting="Updates"
    >
      <div className="g-card-text settings-row-text">
        <div>
          <strong role="status">
            {status ? UPDATE_LABEL[status.phase] : "Reading update status…"}
          </strong>
          <p>
            {status?.version ? (
              <>
                Version <span className="settings-mono">{status.version}</span>
              </>
            ) : status?.phase === "disabled" ? (
              "This copy does not update itself."
            ) : status?.current_version ? (
              <>
                You have <span className="settings-mono">{status.current_version}</span>.{" "}
                {status.automatic
                  ? "Ghost looks for a newer version a few times a day."
                  : "Ghost looks for a newer version only when you ask."}
              </>
            ) : (
              "Ghost looks for a newer version a few times a day."
            )}
          </p>
        </div>
      </div>
      {status && phase !== "disabled" && phase !== "restart_required" ? (
        phase === "available" ? (
          <button
            type="button"
            className={action}
            disabled={working}
            onClick={() => void run("download")}
          >
            Download
          </button>
        ) : phase === "ready" || phase === "waiting_for_idle" ? (
          <button
            type="button"
            className={action}
            disabled={working || confirm}
            onClick={() => setConfirm(true)}
          >
            Install update
          </button>
        ) : (
          <button
            type="button"
            className={action}
            disabled={working}
            onClick={() => void run("check")}
          >
            {phase === "downloading"
              ? "Downloading…"
              : phase === "installing"
                ? "Installing…"
                : working
                  ? "Checking…"
                  : "Check for updates"}
          </button>
        )
      ) : null}
      {status?.channel === "staging" ? (
        <p className="settings-note g-card-span" role="status">
          Staging build. Updates are restricted to release qualification builds.
        </p>
      ) : null}
      {/* A failure comes as the status's message and as the error: it is said once, as the alert. */}
      {status?.message && status.message !== error ? (
        <p className="settings-note g-card-span">{status.message}</p>
      ) : null}
      {phase === "downloading" && status ? (
        <div className="settings-download g-card-span">
          <progress
            className="g-meter"
            aria-label="Update download"
            value={status.total_bytes ? status.downloaded_bytes : undefined}
            max={status.total_bytes ?? undefined}
          />
          <span>
            {(status.downloaded_bytes / 1_048_576).toFixed(1)} MB
            {status.total_bytes
              ? ` of ${(status.total_bytes / 1_048_576).toFixed(1)} MB`
              : " downloaded"}
          </span>
        </div>
      ) : null}
      {status?.notes ? (
        <details className="g-fold settings-notes g-card-span">
          <summary>Release notes</summary>
          <div className="g-fold-body">
            <p>{status.notes}</p>
          </div>
        </details>
      ) : null}
      {confirm ? (
        <Notice className="g-card-span">
          <p>
            <strong>Install and restart Ghost?</strong>
          </p>
          <p>
            Installing stops every chat's agent and closes terminals, then restarts. Chats pick up
            where they were, and drafts are saved first. It waits if a Git change is still running,
            and if a newer version came out since the download, Ghost gets that one first.
          </p>
          <div className="g-actions">
            <button
              type="button"
              className="g-button g-button-28"
              onClick={() => setConfirm(false)}
            >
              Keep working
            </button>
            <button
              type="button"
              className="g-button g-button-primary g-button-28"
              onClick={() => void run("install")}
            >
              Install and restart
            </button>
          </div>
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger" role="alert" className="g-card-span">
          <p>{error}</p>
          <button
            type="button"
            className="g-button g-button-28"
            disabled={working}
            onClick={() => void run("status")}
          >
            Reload update status
          </button>
        </Notice>
      ) : null}
    </section>
  );
}
