/**
 * The production sidebar footer on its own, with a synthetic Settings action only. `?remote=on`
 * turns remote access on (dev/remoteFixture.ts), so its light stands beside Settings and
 * `window.remoteFixture` plays the relay and the devices.
 */
import "../styles.css";
import "../ui-tokens.css";
import "../chat.css";
import "../shell.css";
import { createRoot } from "react-dom/client";
import { RemoteLight } from "../components/chat/RemoteLight";
import { SidebarFooter } from "../components/chat/SidebarFooter";
import { remoteFixture } from "./remoteFixture";

const calls: string[] = [];
const remote = new URLSearchParams(location.search).has("remote") ? remoteFixture() : null;
Object.assign(window, {
  sidebarFooterFixture: {
    calls: () => [...calls],
    /** Remote access turned off in Settings. */
    remoteOff: () => remote?.setEnabled(false),
  },
});
function Fixture() {
  return (
    <main
      className="g-root"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 32,
        padding: 40,
        minHeight: "100vh",
        boxSizing: "border-box",
        background: "var(--g-bg)",
        color: "var(--g-fg-1)",
      }}
    >
      <h1>Sidebar footer</h1>
      <aside
        className="chat-sidebar"
        aria-label="Sidebar"
        style={{ width: 264, height: 160, boxSizing: "border-box", paddingTop: 0 }}
      >
        <div style={{ flex: 1 }} />
        <SidebarFooter
          onSettings={() => calls.push("settings")}
          remote={
            remote ? <RemoteLight api={remote} onOpen={() => calls.push("remote")} /> : undefined
          }
        />
      </aside>
    </main>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Fixture />);
