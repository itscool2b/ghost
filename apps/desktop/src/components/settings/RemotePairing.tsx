import { Check, Clock } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { encode } from "uqr";
import type { RemoteDevice, RemotePairing } from "../../bindings";
import { remaining } from "../../lib/remote";
import { RemoteDrawing } from "../art/Drawings";
import { Modal } from "../chat/Modal";
import { CopyField } from "./RemoteParts";
import { Notice, State } from "./SettingsRow";

/** A QR code as one SVG path: dark modules on white, whatever the app's appearance. */
export function QrCode({ text, label }: { readonly text: string; readonly label: string }) {
  const { size, path } = useMemo(() => {
    // Four modules of quiet space on every side, as scanners expect.
    const code = encode(text, { ecc: "M", border: 4 });
    let d = "";
    code.data.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      });
    });
    return { size: code.size, path: d };
  }, [text]);
  return (
    <svg
      className="remote-qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}

/**
 * Pairing a device: the link as a code on a plate and as text to copy, a line that says it is
 * waiting, and how long the link has left, as a meter and in words with what the link lets its
 * opener do. Then the device that opened it, by name. A link opens once: the spent or expired one
 * leaves the screen.
 */
export function PairingDialog({
  pairing,
  paired,
  onRenew,
  onClose,
}: {
  readonly pairing: RemotePairing;
  readonly paired: RemoteDevice | null;
  readonly onRenew: () => void;
  readonly onClose: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // How long this link had when it was first shown: the meter's whole.
  const span = useMemo(() => Math.max(1, pairing.expires_at - Date.now()), [pairing.expires_at]);
  const left = Math.max(0, pairing.expires_at - now);
  const expired = left === 0;
  return (
    <Modal title="Pair a device" className="g-dialog-stepped" onClose={onClose}>
      {paired ? (
        <>
          <div className="remote-step">
            <div className="remote-paired">
              <RemoteDrawing state="live" />
            </div>
            <Notice tone="done" role="status" icon={<Check size={16} aria-hidden="true" />}>
              Paired with {paired.name}. It can open your chats from now on, without another link.
            </Notice>
          </div>
          <div className="g-dialog-actions">
            {/* The next device needs a link of its own: a link opens once. */}
            <button className="g-button" type="button" onClick={onRenew}>
              Pair another device
            </button>
            <button className="g-button g-button-primary" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : expired ? (
        <>
          <div className="remote-step">
            <Notice role="status" icon={<Clock size={16} aria-hidden="true" />}>
              This link expired before a device opened it.
            </Notice>
          </div>
          <div className="g-dialog-actions">
            <button className="g-button" type="button" onClick={onClose}>
              Close
            </button>
            <button className="g-button g-button-primary" type="button" onClick={onRenew}>
              New link
            </button>
          </div>
        </>
      ) : (
        <div className="remote-step">
          <div className="g-plate remote-code">
            <QrCode text={pairing.url} label="Pairing code" />
            <p>
              Scan it with your phone's camera, or open the link in the browser of the device you
              want to pair.
            </p>
          </div>
          <CopyField value={pairing.url} label="Pairing link" />
          <div className="remote-waiting">
            <State tone="amber">Waiting for a device to open it</State>
            <span
              className="g-meter"
              data-tone={left < 60_000 ? "amber" : undefined}
              style={{ "--g-meter": Math.min(1, left / span) } as CSSProperties}
              aria-hidden="true"
            />
            <p className="remote-note" data-testid="remote-pairing-time">
              Opens once, for another {remaining(pairing.expires_at, now)}. Whoever opens it first
              can read and steer this computer's chats, so keep it to yourself.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
