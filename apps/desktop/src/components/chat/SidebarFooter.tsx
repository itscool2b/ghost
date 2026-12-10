import { Logo } from "@ghost/ui/graphite";
import { Settings } from "lucide-react";
import type { ReactNode } from "react";
import { commandKey } from "./Keys";

/**
 * The foot of the sidebar, as calm as Grok's: the logo, the notifications bell and one Settings
 * button, with Update before them while a newer Ghost is on offer and Remote access's light while
 * it is on. Profiles, agents and diagnostics live in Settings and the command palette.
 */
export function SidebarFooter({
  onSettings,
  notifications,
  update,
  remote,
  wingAway = false,
}: {
  readonly onSettings?: () => void;
  /** The Update pill (`AppUpdate`), which draws nothing while the app is current. */
  readonly update?: ReactNode;
  /** The notifications bell (`Notifications`), beside Settings. */
  readonly notifications?: ReactNode;
  /** Remote access's light (`RemoteLight`), which draws nothing while it is off. */
  readonly remote?: ReactNode;
  /**
   * The tour's wing is out: it lifted off from this logo and draws itself until it lands here
   * again, so the logo keeps its place and is not drawn twice.
   */
  readonly wingAway?: boolean;
}) {
  return (
    <div className="chat-sidebar-footer" data-wing-away={wingAway ? "" : undefined}>
      <Logo size={30} className="chat-sidebar-footer-logo" />
      <div className="chat-sidebar-footer-actions">
        {update}
        {remote}
        {notifications}
        {onSettings ? (
          <button
            type="button"
            className="g-button g-button-ghost g-button-icon g-button-28 chat-sidebar-settings"
            aria-label="Open settings"
            aria-keyshortcuts="Control+, Meta+,"
            data-tip={`Settings (${commandKey()} ,)`}
            data-testid="sidebar-settings"
            data-tour="settings"
            onClick={onSettings}
          >
            {/* Two more of the tour's stops stand here, for what is done in Settings: choosing
                Ghost's theme (the glyph's box) and linking an assistant (the glyph). */}
            <span data-tour="colorways">
              <Settings size={16} aria-hidden="true" data-tour="assistants" />
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
