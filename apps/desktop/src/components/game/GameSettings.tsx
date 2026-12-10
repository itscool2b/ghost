import { Gamepad2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { type GameStore, megabytes, gameStore as nativeGameStore } from "../../lib/game";
import type { Preferences } from "../settings/preferences";
import { Card, Row, Section, State } from "../settings/SettingsRow";
import { type AgentTools, ToolPage } from "../settings/ToolPage";

/** What an agent can do with the chat's game, in a person's words. The tool names are Ghost's. */
const AGENT_TOOLS: AgentTools = [
  ["game_status", "See what the project is"],
  ["game_check", "Check the scripts"],
  ["game_run", "Start the game"],
  ["game_stop", "Stop the game"],
  ["game_look", "Look at the game"],
  ["game_tree", "Read the scene"],
  ["game_inspect", "Inspect an object"],
  ["game_set", "Try a value"],
  ["game_act", "Play with keys and mouse"],
  ["game_wait_for", "Wait for something"],
  ["game_logs", "Read errors and output"],
  ["game_eval", "Run code in the game"],
  ["game_perf", "Measure speed"],
  ["game_time", "Freeze and resume"],
  ["game_replay", "Replay what you played"],
];

/**
 * Game, the universal plugin (docs/game.md): Ghost's own, for every agent, like Browser use and
 * Mobile. It comes with Ghost and cannot be added or removed, only turned off, which stops every
 * game Ghost started and takes the Game pane out of the app.
 */
export function GameSettings({
  prefs,
  game = nativeGameStore,
}: {
  readonly prefs: Preferences;
  readonly game?: GameStore;
}) {
  useSyncExternalStore(game.subscribe, game.getVersion, game.getVersion);
  const status = game.status();
  const general = prefs.shown?.general ?? null;
  const on = general?.game ?? true;
  const godot = status?.godot ?? null;
  const running = status?.chats.filter((chat) => chat.state === "running").length ?? 0;
  const games = running === 1 ? "One game is" : `${running} games are`;
  return (
    <ToolPage
      testId="game-settings"
      name="Game"
      mark={<Gamepad2 size={18} />}
      prefs={prefs}
      on={on}
      line={
        on
          ? "The game you are building, running beside the chat. You play it with your keyboard and mouse; the agent runs it, sees it and plays it too, with time frozen while it thinks."
          : "Off for every agent: chats show no game, agents' game tools stop working, and every game Ghost started is stopped."
      }
      toggle={{
        testId: "plugins-game",
        onChange: (enabled) => prefs.change({ type: "game", enabled }),
      }}
      tools={{
        setting: "Game tools for agents",
        label: "Game tools agents get",
        note: "In a chat whose folder holds a game, for that game only. One of them runs code inside your game. Agents cannot export or upload it.",
        list: AGENT_TOOLS,
      }}
    >
      <Section title="Engines">
        <Card>
          <Row
            title="Godot"
            detail={
              <span data-testid="game-godot">
                {godot === null || !godot.looked
                  ? "Ghost runs Godot projects itself. Open the Game pane in a game's chat and it looks for Godot on this computer."
                  : godot.fetched
                    ? `Ghost has its own Godot ${godot.pinned}.${
                        godot.found.length > 0
                          ? ` Yours (${godot.found.join(", ")}) is used for projects made with it.`
                          : ""
                      }${running > 0 ? ` ${games} running.` : ""}`
                    : godot.found.length > 0
                      ? `Using the Godot you installed (${godot.found.join(", ")}).${running > 0 ? ` ${games} running.` : ""}`
                      : godot.size > 0
                        ? `Not on this computer yet. The Game pane offers to get Godot ${godot.pinned} (${megabytes(godot.size)}) from Godot's own releases, when a game needs it.`
                        : "Not on this computer, and Godot publishes no build Ghost can fetch for it. Install Godot yourself and Ghost uses it."}
              </span>
            }
          >
            {godot === null || !godot.looked ? (
              <State tone="off">Not looked yet</State>
            ) : godot.fetched || godot.found.length > 0 ? (
              <State tone="green">{running > 0 ? `${running} running` : "Ready"}</State>
            ) : godot.size > 0 ? (
              <State tone="off">Not here yet</State>
            ) : (
              <State tone="amber">Install it yourself</State>
            )}
          </Row>
          <Row
            title="Other engines"
            detail="A web game (Three.js, Phaser and the like) runs in Ghost's browser beside the chat, where the agent plays it with the same tools and the same frozen time. A Unity, Unreal Engine or Roblox project is worked on in its own editor with its maker's agent tools: its Game pane says how to connect them."
          />
        </Card>
      </Section>
    </ToolPage>
  );
}
