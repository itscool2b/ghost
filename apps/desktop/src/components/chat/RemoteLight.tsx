import { StatusDot } from "@ghost/ui/graphite";
import { MonitorSmartphone } from "lucide-react";
import { useEffect, useState } from "react";
import type { RemoteStatus } from "../../bindings";
import { lightWords, linkTone, type RemoteApi, remoteApi } from "../../lib/remote";

/** What the light reads: the computer's own state and its changes, nothing from the relay. */
export type RemoteLightApi = Pick<RemoteApi, "status" | "subscribe">;

/**
 * Remote access at the foot of the sidebar, beside the bell: while it is on, its glyph with a dot
 * on the shoulder, green while this computer can be reached and amber while it tries; the glyph
 * turns to ink while a device is connected. A press opens Remote access in Settings. It reads what
 * this computer already knows and follows its changes; it asks the relay nothing, and while remote
 * access is off it draws nothing at all.
 */
export function RemoteLight({
  api = remoteApi,
  onOpen,
}: {
  readonly api?: RemoteLightApi;
  readonly onOpen: () => void;
}) {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  useEffect(() => {
    let live = true;
    const stop = api.subscribe((next) => {
      if (live) setStatus(next);
    });
    api.status().then(
      // A change that arrived first is the newer word.
      (first) => {
        if (live) setStatus((current) => current ?? first);
      },
      () => {},
    );
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  if (!status?.enabled) return null;
  const words = lightWords(status);
  const tone = linkTone(status);
  return (
    <button
      type="button"
      className="g-button g-button-ghost g-button-icon g-button-28 chat-remote-light"
      aria-label={words}
      data-tip={words}
      data-tone={tone}
      data-connected={
        status.link.state === "online" && status.devices.some((device) => device.connected)
          ? ""
          : undefined
      }
      data-testid="remote-light"
      onClick={onOpen}
    >
      <MonitorSmartphone size={16} aria-hidden="true" />
      <StatusDot tone={tone} />
    </button>
  );
}
