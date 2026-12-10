import { Smartphone } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { type MobileStore, mobileStore as nativeMobileStore } from "../../lib/mobile";
import type { Preferences } from "../settings/preferences";
import { Card, Row, Section, State } from "../settings/SettingsRow";
import { type AgentTools, ToolPage } from "../settings/ToolPage";

/** What an agent can do on the chat's device, in a person's words. The tool names are Ghost's. */
const AGENT_TOOLS: AgentTools = [
  ["mobile_devices", "See the devices"],
  ["mobile_start", "Start a phone"],
  ["mobile_install", "Install an app"],
  ["mobile_launch", "Start an app"],
  ["mobile_stop_app", "Stop an app"],
  ["mobile_snapshot", "Read the screen"],
  ["mobile_tap", "Tap"],
  ["mobile_type", "Type"],
  ["mobile_swipe", "Swipe"],
  ["mobile_press", "Press buttons"],
  ["mobile_screenshot", "Take a screenshot"],
  ["mobile_logs", "Read the app's log"],
  ["mobile_open_link", "Open a link"],
  ["mobile_settings", "Change device settings"],
  ["mobile_wait_for", "Wait for something"],
  ["mobile_stop", "Stop the phone"],
];

/**
 * Mobile, the universal plugin (docs/superpowers/plans/2026-11-21-mobile.md): Ghost's own, for every
 * agent, like Browser use. It comes with Ghost and cannot be added or removed, only turned off,
 * which stops every device Ghost started and takes the Device pane out of the app.
 */
export function MobileSettings({
  prefs,
  mobile = nativeMobileStore,
}: {
  readonly prefs: Preferences;
  readonly mobile?: MobileStore;
}) {
  useSyncExternalStore(mobile.subscribe, mobile.getVersion, mobile.getVersion);
  // The page says what is installed now, not what was when the app started.
  useEffect(() => mobile.refresh(), [mobile]);
  const status = mobile.status();
  const general = prefs.shown?.general ?? null;
  const on = general?.mobile ?? true;
  const setup = status?.setup ?? null;
  const running =
    status?.devices.filter((device) => device.kind === "emulator" && device.state !== "stopped")
      .length ?? 0;
  const iphones =
    status?.devices.filter((device) => device.kind === "simulator" && device.state !== "stopped")
      .length ?? 0;
  const slow = setup?.emulator && setup.acceleration && !setup.acceleration.usable;
  return (
    <ToolPage
      testId="mobile-settings"
      name="Mobile"
      mark={<Smartphone size={18} />}
      prefs={prefs}
      on={on}
      line={
        on
          ? "A phone beside each chat, for building phone apps: an Android emulator of the chat's own, an iPhone simulator of its own on a Mac, or your phone on a cable. You and the agent use the same device."
          : "Off for every agent: chats show no device, agents' device tools stop working, and every phone Ghost started is stopped."
      }
      toggle={{
        testId: "plugins-mobile",
        onChange: (enabled) => prefs.change({ type: "mobile", enabled }),
      }}
      unavailable={status?.unavailable}
      tools={{
        setting: "Device tools for agents",
        label: "Device tools agents get",
        note: "Every agent you chat with, on its own chat's device. Your own phone only once you allow it in the Device pane; no agent can accept Google's licence for you.",
        list: AGENT_TOOLS,
      }}
    >
      <Section title="Devices">
        <Card>
          <Row
            title="Android"
            detail={
              <span data-testid="mobile-android">
                {setup === null
                  ? "Looking for Android's tools."
                  : setup.emulator
                    ? setup.acceleration && !setup.acceleration.usable
                      ? `The emulator is installed, but this computer cannot run it fast yet. ${setup.acceleration.fix ?? setup.acceleration.detail}`
                      : running
                        ? `Set up. ${running === 1 ? "One phone is" : `${running} phones are`} running.`
                        : "Set up. Open the Device pane in a chat to start a phone."
                    : setup.adb
                      ? "Phones on a cable work. The emulator is not downloaded yet: open the Device pane in a chat to set it up."
                      : "Not set up. Open the Device pane in a chat (the phone button in its header) and Ghost downloads Android's emulator from Google."}
              </span>
            }
          >
            {setup === null ? (
              <State tone="off">Looking</State>
            ) : slow ? (
              <State tone="amber">Too slow here</State>
            ) : setup.emulator ? (
              <State tone="green">{running ? `${running} running` : "Set up"}</State>
            ) : setup.adb ? (
              <State tone="off">Cable only</State>
            ) : (
              <State tone="off">Not set up</State>
            )}
          </Row>
          <Row
            title="iPhone"
            detail={
              <span data-testid="mobile-iphone">
                {setup === null
                  ? "Looking for Xcode."
                  : !setup.ios.possible
                    ? "An iPhone simulator needs a Mac with Xcode."
                    : setup.ios.ready
                      ? iphones
                        ? `Ready: ${setup.ios.detail}. ${iphones === 1 ? "One iPhone is" : `${iphones} iPhones are`} running.`
                        : `Ready: ${setup.ios.detail}. Open the Device pane in a chat to start an iPhone.`
                      : (setup.ios.missing ?? "Looking for Xcode.")}
              </span>
            }
          >
            {setup === null ? (
              <State tone="off">Looking</State>
            ) : !setup.ios.possible ? (
              <State tone="off">Needs a Mac</State>
            ) : setup.ios.ready ? (
              <State tone="green">{iphones ? `${iphones} running` : "Ready"}</State>
            ) : (
              <State tone="amber">Not ready</State>
            )}
          </Row>
        </Card>
      </Section>
    </ToolPage>
  );
}
