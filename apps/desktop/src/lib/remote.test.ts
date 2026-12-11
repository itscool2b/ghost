import { describe, expect, it } from "vitest";
import type { RemoteDevice, RemoteStatus } from "../bindings";
import { lightWords, linkTone } from "./remote";

const device = (id: string, name: string, connected: boolean): RemoteDevice => ({
  id,
  name,
  created_at: 1,
  last_seen_at: 1,
  connected,
});

const status = (overrides: Partial<RemoteStatus>): RemoteStatus => ({
  enabled: true,
  link: { state: "online" },
  host_name: "Studio PC",
  devices: [],
  bots: [],
  automations: [],
  pairing_expires_at: null,
  keep_awake: false,
  ...overrides,
});

describe("the remote access light", () => {
  it("says whether this computer can be reached, in the dot's colour too", () => {
    expect(lightWords(status({}))).toBe("Remote access is on");
    expect(linkTone(status({}))).toBe("green");
    expect(lightWords(status({ link: { state: "connecting" } }))).toBe("Remote access: connecting");
    expect(lightWords(status({ link: { state: "off" } }))).toBe("Remote access: connecting");
    expect(linkTone(status({ link: { state: "connecting" } }))).toBe("amber");
    const away = status({ link: { state: "offline", reason: "The relay did not answer." } });
    expect(lightWords(away)).toBe("Remote access: not reachable, trying again");
    expect(linkTone(away)).toBe("amber");
    expect(lightWords(status({ enabled: false, link: { state: "off" } }))).toBe(
      "Remote access is off",
    );
  });

  it("names the one device connected now, and counts more than one", () => {
    const one = status({
      devices: [device("a", "iPhone", true), device("b", "Laptop browser", false)],
    });
    expect(lightWords(one)).toBe("Remote access is on, iPhone connected");
    const two = status({ devices: [device("a", "iPhone", true), device("b", "iPad", true)] });
    expect(lightWords(two)).toBe("Remote access is on, 2 devices connected");
    // A device is never said to be connected while the computer cannot be reached.
    expect(lightWords({ ...two, link: { state: "connecting" } })).toBe("Remote access: connecting");
  });
});
