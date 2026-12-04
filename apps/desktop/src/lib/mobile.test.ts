import { afterEach, describe, expect, it, vi } from "vitest";
import { emulator, FakeMobile, held, mobileStatus, phone } from "../dev/mobileFixture";
import {
  avcCodec,
  DevicePanels,
  deviceKey,
  MobileStore,
  megabytes,
  ScreenPlayer,
  type ScreenState,
  SUMMON_QUIET_MS,
  screenProbe,
  videoPoint,
} from "./mobile";

const flush = () => new Promise((done) => setTimeout(done, 0));

describe("the devices' store", () => {
  it("reads one status and replaces it whole on every change", async () => {
    const fake = new FakeMobile(mobileStatus({ devices: [emulator()] }));
    const store = new MobileStore(fake);
    expect(store.status()).toBeNull();
    expect(store.usable()).toBe(false);
    let changes = 0;
    const stop = store.subscribe(() => {
      changes += 1;
    });
    await flush();
    expect(changes).toBe(1);
    expect(store.usable()).toBe(true);
    expect(store.devices().map((device) => device.title)).toEqual(["Phone 1"]);
    expect(store.held("chat")).toBeNull();
    fake.change({ chats: [held("chat", { agent: "Tapping d3" })] });
    expect(changes).toBe(2);
    expect(store.held("chat")?.agent).toBe("Tapping d3");
    expect(store.held("another")).toBeNull();
    stop();
    fake.change({ chats: [] });
    expect(changes).toBe(2);
  });

  it("opens a chat's pane when its agent calls on the device, until the person closes it", async () => {
    let now = 1_000_000;
    const fake = new FakeMobile(mobileStatus({ summons: [{ chat_id: "old", seq: 1 }] }));
    const store = new MobileStore(fake, () => now);
    store.subscribe(() => {});
    await flush();
    // A call from before the window started opens nothing.
    expect(store.summoned("old")).toBe(false);

    fake.change({ summons: [{ chat_id: "chat", seq: 2 }] });
    expect(store.summoned("chat")).toBe(true);
    expect(store.summoned("other")).toBe(false);
    store.answer("chat");
    expect(store.summoned("chat")).toBe(false);
    // The same number again is not a new call.
    fake.change({ summons: [{ chat_id: "chat", seq: 2 }] });
    expect(store.summoned("chat")).toBe(false);

    // The person closes the pane while the agent works: its next calls leave it closed.
    now += 1_000;
    fake.change({ summons: [{ chat_id: "chat", seq: 3 }] });
    store.closed("chat");
    now += 5_000;
    fake.change({ summons: [{ chat_id: "chat", seq: 4 }] });
    expect(store.summoned("chat")).toBe(false);

    // After a quiet minute, a new stretch of work opens it again.
    now += SUMMON_QUIET_MS;
    fake.change({ summons: [{ chat_id: "chat", seq: 5 }] });
    expect(store.summoned("chat")).toBe(true);

    // A call nobody answered expires with its stretch of work.
    now += SUMMON_QUIET_MS;
    expect(store.summoned("chat")).toBe(false);
  });

  it("is not offered while Mobile is off or Android's tools do not exist here", async () => {
    for (const status of [
      mobileStatus({ enabled: false }),
      mobileStatus({ unavailable: "Android's tools are not published for this kind of computer." }),
    ]) {
      const store = new MobileStore(new FakeMobile(status));
      store.subscribe(() => {});
      await flush();
      expect(store.usable()).toBe(false);
    }
  });

  it("offers nothing when the app cannot be asked", async () => {
    const fake = new FakeMobile();
    fake.status = () => Promise.reject(new Error("no app"));
    const store = new MobileStore(fake);
    store.subscribe(() => {});
    await flush();
    expect(store.usable()).toBe(false);
    expect(store.status()?.unavailable).toBe("Devices are not available here.");
  });

  it("looks again when the pane opens", async () => {
    const fake = new FakeMobile(mobileStatus({ devices: [phone()] }));
    const store = new MobileStore(fake);
    store.refresh();
    await flush();
    expect(fake.calls).toEqual(["refresh"]);
    expect(store.devices()).toHaveLength(1);
  });
});

describe("each chat's pane", () => {
  it("is closed until opened, per chat, and survives a storage that fails", () => {
    const kept = new Map<string, string>();
    const panels = new DevicePanels({
      getItem: (key) => kept.get(key) ?? null,
      setItem: (key, value) => void kept.set(key, value),
    });
    expect(panels.open("a")).toBe(false);
    let changes = 0;
    panels.subscribe(() => {
      changes += 1;
    });
    panels.set("a", true);
    expect(panels.open("a")).toBe(true);
    expect(panels.open("b")).toBe(false);
    expect(changes).toBe(1);
    expect([...kept.keys()]).toEqual(["o7.device-panel.a"]);
    panels.set("a", false);
    expect(panels.open("a")).toBe(false);

    const broken = new DevicePanels({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    });
    broken.set("a", true);
    expect(broken.open("a")).toBe(false);
    expect(new DevicePanels(null).open("a")).toBe(false);
  });
});

describe("the video", () => {
  // The configuration scrcpy sent from a real emulator: a sequence and a picture parameter set.
  const CONFIG = Uint8Array.from([
    0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x29, 0x8d, 0x68, 0x09, 0x00, 0xa1, 0xa4, 0x20, 0x20, 0x20, 0x20,
    0xf0, 0x88, 0x46, 0xa0, 0, 0, 0, 1, 0x68, 0xce, 0x3c, 0x80,
  ]);

  it("names the codec from the stream's own parameter set", () => {
    expect(avcCodec(CONFIG)).toBe("avc1.42c029");
    // A three-byte start code, and a set that is not first.
    expect(
      avcCodec(Uint8Array.from([0, 0, 1, 0x68, 1, 2, 3, 0, 0, 1, 0x27, 0x64, 0x00, 0x1f, 9])),
    ).toBe("avc1.64001f");
    expect(avcCodec(Uint8Array.from([0, 0, 0, 1, 0x68, 0xce]))).toBeNull();
    expect(avcCodec(new Uint8Array())).toBeNull();
    expect(avcCodec(Uint8Array.from([0, 0, 1, 0x67, 0x42]))).toBeNull();
  });

  it("maps a point of the pane to a point of the video, and nothing outside it", () => {
    const box = { left: 100, top: 50, width: 360, height: 800 };
    const video = { width: 720, height: 1600 };
    expect(videoPoint(100, 50, box, video)).toEqual({ x: 0, y: 0 });
    expect(videoPoint(280, 450, box, video)).toEqual({ x: 360, y: 800 });
    expect(videoPoint(459.9, 849.9, box, video)).toEqual({ x: 719, y: 1599 });
    expect(videoPoint(460, 450, box, video)).toBeNull();
    expect(videoPoint(99, 450, box, video)).toBeNull();
    expect(videoPoint(280, 850, box, video)).toBeNull();
    expect(videoPoint(280, 450, { ...box, width: 0 }, video)).toBeNull();
  });

  it("forwards the keys a phone has and leaves the rest as text", () => {
    expect(deviceKey("Enter")).toBe("enter");
    expect(deviceKey("Backspace")).toBe("delete");
    expect(deviceKey("Delete")).toBe("forward_delete");
    expect(deviceKey("Escape")).toBe("back");
    expect(deviceKey("ArrowDown")).toBe("down");
    expect(deviceKey("a")).toBeNull();
    expect(deviceKey("F5")).toBeNull();
    expect(deviceKey("Shift")).toBeNull();
  });

  it("says sizes the way people do", () => {
    expect(megabytes(7.8)).toBe("8 MB");
    expect(megabytes(435.5)).toBe("436 MB");
    expect(megabytes(1807.6)).toBe("1.8 GB");
    expect(megabytes(2250.9)).toBe("2.2 GB");
    expect(megabytes(0)).toBe("0 MB");
    expect(megabytes(null)).toBe("0 MB");
    expect(megabytes(Number.NaN)).toBe("0 MB");
  });

  describe("the player", () => {
    interface Chunk {
      type: string;
      timestamp: number;
      data: Uint8Array;
    }
    let decoders: FakeDecoder[] = [];
    class FakeDecoder {
      state = "unconfigured";
      configured: unknown = null;
      readonly chunks: Chunk[] = [];
      readonly init: { output: (frame: unknown) => void; error: (error: Error) => void };
      constructor(init: { output: (frame: unknown) => void; error: (error: Error) => void }) {
        this.init = init;
        decoders.push(this);
      }
      configure(config: unknown) {
        this.configured = config;
        this.state = "configured";
      }
      decode(chunk: Chunk) {
        this.chunks.push(chunk);
      }
      close() {
        this.state = "closed";
      }
    }
    const canvas = () =>
      ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: () => {} }),
      }) as unknown as HTMLCanvasElement;
    const frame = (kind: number, pts: number, data: number[]) => {
      const packet = new Uint8Array(9 + data.length);
      packet[0] = kind;
      new DataView(packet.buffer).setBigUint64(1, BigInt(pts));
      packet.set(data, 9);
      return packet;
    };
    /** The window's paints, run by hand: what was asked for with requestAnimationFrame. */
    let paints = new Map<number, () => void>();
    let asked = 0;
    const paint = () => {
      const due = [...paints.values()];
      paints = new Map();
      for (const one of due) one();
    };
    const install = () => {
      decoders = [];
      paints = new Map();
      vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
        asked += 1;
        paints.set(asked, run);
        return asked;
      });
      vi.stubGlobal("cancelAnimationFrame", (id: number) => paints.delete(id));
      vi.stubGlobal("VideoDecoder", FakeDecoder);
      vi.stubGlobal(
        "EncodedVideoChunk",
        class {
          type: string;
          timestamp: number;
          data: Uint8Array;
          constructor(init: Chunk) {
            this.type = init.type;
            this.timestamp = init.timestamp;
            this.data = init.data;
          }
        },
      );
    };
    afterEach(() => vi.unstubAllGlobals());

    it("says so where the web view cannot decode an Android phone's video", () => {
      vi.stubGlobal("VideoDecoder", undefined);
      const states: ScreenState[] = [];
      const player = new ScreenPlayer(canvas(), (state) => states.push(state));
      player.push(Uint8Array.from([1, 2, 208, 6, 64]));
      expect(states).toEqual([{ kind: "waiting" }]);
      player.push(Uint8Array.from([2, ...CONFIG]));
      expect(states).toEqual([{ kind: "waiting" }, { kind: "unsupported" }]);
    });

    it("draws an iPhone's pictures with no video decoder, and only the newest when they come fast", async () => {
      vi.stubGlobal("VideoDecoder", undefined);
      const drawn: number[] = [];
      vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
        drawn.push(blob.size);
        return { width: 603, height: 1311, close: () => {} };
      });
      const states: ScreenState[] = [];
      const element = canvas();
      const player = new ScreenPlayer(element, (state) => states.push(state));
      player.push(Uint8Array.from([6, 1]));
      // Two more while the first is drawn: the second is dropped for the third.
      player.push(Uint8Array.from([6, 2, 2]));
      player.push(Uint8Array.from([6, 3, 3, 3]));
      await flush();
      await flush();
      expect(drawn).toEqual([1, 3]);
      expect(element.width).toBe(603);
      expect(element.height).toBe(1311);
      expect(player.size()).toEqual({ width: 603, height: 1311 });
      expect(states.at(-1)).toEqual({ kind: "live", width: 603, height: 1311 });
      expect(states).not.toContainEqual({ kind: "unsupported" });
      player.close();
      player.push(Uint8Array.from([6, 4, 4, 4, 4]));
      await flush();
      expect(drawn).toEqual([1, 3]);
    });

    it("starts at a key frame that carries the configuration, then feeds what follows", () => {
      install();
      const states: ScreenState[] = [];
      const element = canvas();
      const player = new ScreenPlayer(element, (state) => states.push(state));
      expect(states).toEqual([{ kind: "waiting" }]);
      player.push(Uint8Array.from([1, 2, 208, 6, 64]));
      expect(player.size()).toEqual({ width: 720, height: 1600 });
      // A frame before any configuration cannot be drawn.
      player.push(frame(4, 10, [9, 9]));
      expect(decoders).toHaveLength(0);
      player.push(Uint8Array.from([2, ...CONFIG]));
      // Nor one that builds on a picture this viewer never had.
      player.push(frame(4, 20, [8, 8]));
      expect(decoders).toHaveLength(0);
      player.push(frame(3, 30, [1, 2, 3]));
      expect(decoders).toHaveLength(1);
      const decoder = decoders[0];
      expect(decoder?.configured).toEqual({ codec: "avc1.42c029", optimizeForLatency: true });
      expect(decoder?.chunks).toHaveLength(1);
      expect(decoder?.chunks[0]?.type).toBe("key");
      expect(decoder?.chunks[0]?.timestamp).toBe(30);
      expect([...(decoder?.chunks[0]?.data ?? [])]).toEqual([...CONFIG, 1, 2, 3]);
      player.push(frame(4, 40, [7]));
      expect(decoder?.chunks[1]).toMatchObject({ type: "delta", timestamp: 40 });
      expect([...(decoder?.chunks[1]?.data ?? [])]).toEqual([7]);

      // A decoded picture sizes the canvas and marks the screen live, at the window's next paint.
      decoder?.init.output({ displayWidth: 720, displayHeight: 1600, close: () => {} });
      expect(element.width).toBe(0);
      paint();
      expect(element.width).toBe(720);
      expect(element.height).toBe(1600);
      expect(states.at(-1)).toEqual({ kind: "live", width: 720, height: 1600 });

      // A new configuration (the device turned) starts a new decoder at its key frame.
      player.push(Uint8Array.from([2, ...CONFIG]));
      player.push(frame(4, 50, [6]));
      expect(decoder?.chunks).toHaveLength(2);
      player.push(frame(3, 60, [5]));
      expect(decoders).toHaveLength(2);
      expect(decoder?.state).toBe("closed");

      // After an error nothing is fed until the next key frame.
      decoders[1]?.init.error(new Error("bad frame"));
      player.push(frame(4, 70, [4]));
      expect(decoders[1]?.chunks).toHaveLength(1);

      player.push(Uint8Array.from([5]));
      expect(states.at(-1)).toEqual({ kind: "ended" });
      player.close();
      player.push(frame(3, 80, [3]));
      expect(decoders).toHaveLength(2);
    });

    it("paints the newest frame once a paint, and tells the pane only what changed", () => {
      install();
      const states: ScreenState[] = [];
      const drawn: unknown[] = [];
      const element = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: (picture: unknown) => drawn.push(picture) }),
      } as unknown as HTMLCanvasElement;
      const player = new ScreenPlayer(element, (state) => states.push(state));
      player.push(Uint8Array.from([2, ...CONFIG]));
      player.push(frame(3, 10, [1]));
      const decoder = decoders[0];
      const closed: number[] = [];
      const decoded = (id: number, width = 576, height = 1280) => {
        const picture = {
          id,
          displayWidth: width,
          displayHeight: height,
          close: () => closed.push(id),
        };
        decoder?.init.output(picture);
        return picture;
      };

      // Five frames arrive before the window paints: one paint is asked for, and it draws the
      // last. The four it replaced were let go at once, not drawn late.
      for (const id of [1, 2, 3, 4]) decoded(id);
      const fifth = decoded(5);
      expect(paints.size).toBe(1);
      expect(closed).toEqual([1, 2, 3, 4]);
      expect(drawn).toEqual([]);
      paint();
      expect(drawn).toEqual([fifth]);
      expect(closed).toEqual([1, 2, 3, 4, 5]);
      expect(player.counts()).toEqual({ decoded: 5, drawn: 1, skipped: 4, told: 2 });

      // A hundred more frames of the same size: a hundred paints, and the pane hears nothing,
      // where it used to be told, and to render again, on every one.
      for (let id = 6; id < 106; id += 1) {
        decoded(id);
        paint();
      }
      expect(drawn).toHaveLength(101);
      expect(states).toEqual([{ kind: "waiting" }, { kind: "live", width: 576, height: 1280 }]);
      expect(player.counts().told).toBe(2);

      // The device turns: the size is new, so the pane is told once.
      decoded(200, 1280, 576);
      paint();
      expect(states.at(-1)).toEqual({ kind: "live", width: 1280, height: 576 });
      expect(element.width).toBe(1280);
      expect(player.counts().told).toBe(3);

      // Closing lets go of a frame that was still waiting, and its paint never runs.
      decoded(300);
      expect(paints.size).toBe(1);
      player.close();
      expect(paints.size).toBe(0);
      expect(closed.at(-1)).toBe(300);
      expect(drawn).toHaveLength(102);
    });

    it("ignores packets that are too short or of no known kind", () => {
      install();
      const player = new ScreenPlayer(canvas(), () => {});
      for (const packet of [[], [1, 2], [3, 0, 0], [9, 1, 2, 3, 4, 5, 6, 7, 8, 9]])
        player.push(Uint8Array.from(packet));
      expect(player.size()).toBeNull();
      expect(decoders).toHaveLength(0);
    });

    it("measures paints, each frame's time in the pane, and an input's delay only while asked", () => {
      install();
      // The screen as the probe samples it: what the canvas shows now.
      let shown = 0;
      vi.stubGlobal("document", {
        createElement: () => {
          const sample = { width: 0, height: 0 };
          return Object.assign(sample, {
            getContext: () => ({
              canvas: sample,
              drawImage: () => {},
              getImageData: () => ({ data: new Uint8ClampedArray(16).fill(shown) }),
            }),
          });
        },
      });
      const player = new ScreenPlayer(canvas(), () => {});
      player.push(Uint8Array.from([2, ...CONFIG]));
      const decoded = (pts: number) =>
        decoders[0]?.init.output({ displayWidth: 4, displayHeight: 4, timestamp: pts, close() {} });
      // Before a measurement nothing is kept.
      player.push(frame(3, 10, [1]));
      decoded(10);
      paint();
      expect(screenProbe.read()).toEqual([]);
      screenProbe.input();

      screenProbe.start();
      player.push(frame(4, 20, [2]));
      player.push(frame(4, 30, [3]));
      decoded(20);
      decoded(30);
      paint();
      // An input, then a frame that looks the same, then one that changed.
      screenProbe.input();
      player.push(frame(4, 40, [4]));
      decoded(40);
      paint();
      shown = 200;
      player.push(frame(4, 50, [5]));
      decoded(50);
      paint();
      // An input the screen never answers.
      screenProbe.input();
      // Players other tests left open are measured too; this one's reading is its own.
      const reading = player.measured();
      expect(screenProbe.stop().map((one) => one.drawn)).toContain(3);
      expect(reading).toMatchObject({ decoded: 4, drawn: 3, skipped: 1, unanswered: 1 });
      expect(reading?.delays).toHaveLength(1);
      expect(reading?.inPaneMs).toHaveLength(3);
      expect(screenProbe.read()).toEqual([]);
      expect(player.measured()).toBeNull();
      player.close();
    });
  });
});
