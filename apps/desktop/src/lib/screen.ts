/**
 * A live picture in a pane: the decoder that turns a stream of packets into frames on a canvas,
 * and the mapping from a point of the pane to a point of the picture. The Device pane shows a
 * phone's video with it and the Game pane a game's frames (docs/mobile.md, docs/game.md).
 */

/** The kinds of packet a device's video is sent as (`ghost_devices::manager::Viewer`). */
const PACKET_SIZE = 1;
const PACKET_CONFIG = 2;
const PACKET_KEY = 3;
const PACKET_FRAME = 4;
const PACKET_ENDED = 5;
/** A whole picture as a JPEG: an iPhone simulator's screen. */
const PACKET_PICTURE = 6;

/**
 * The WebCodecs codec string for an H.264 configuration in Annex B form: `avc1.` and the three
 * bytes after the sequence parameter set's header (profile, constraints, level). `null` when
 * the bytes hold no such set.
 */
export function avcCodec(config: Uint8Array): string | null {
  for (let at = 0; at + 4 < config.length; at += 1) {
    const three = config[at] === 0 && config[at + 1] === 0 && config[at + 2] === 1;
    if (!three) continue;
    const header = config[at + 3];
    // A sequence parameter set is unit type 7.
    if (header !== undefined && (header & 0x1f) === 7 && at + 6 < config.length) {
      const hex = (value: number | undefined) => (value ?? 0).toString(16).padStart(2, "0");
      return `avc1.${hex(config[at + 4])}${hex(config[at + 5])}${hex(config[at + 6])}`;
    }
  }
  return null;
}

/** What the screen is doing, for the pane to say. */
export type ScreenState =
  | { readonly kind: "waiting" }
  | { readonly kind: "live"; readonly width: number; readonly height: number }
  | { readonly kind: "ended" }
  /** This system's webview cannot decode the video. */
  | { readonly kind: "unsupported" };

/** What a player did with its stream, for a check that measures it (`ScreenPlayer.counts`). */
export interface ScreenCounts {
  /** Frames the decoder gave back, or pictures that were decoded. */
  readonly decoded: number;
  /** Frames painted on the canvas. */
  readonly drawn: number;
  /** Decoded frames a newer one replaced before the window painted. */
  readonly skipped: number;
  /** Times the pane was told the screen's state: once a change, never once a frame. */
  readonly told: number;
}

/**
 * How a player drew while it was measured (`screenProbe`, docs/mobile.md "Measuring the pane").
 * Times are the page's clock (`performance.now()`) when a frame was painted on the canvas; the
 * window shows it at its next refresh after that.
 */
export interface ScreenMeasurement {
  /** How long it was measured, in seconds. */
  readonly seconds: number;
  /** Frames the stream brought that were decoded (H.264), or pictures drawn (an iPhone's). */
  readonly decoded: number;
  /** Frames painted on the canvas. */
  readonly drawn: number;
  /** Decoded frames a newer one replaced before the window painted. */
  readonly skipped: number;
  /** Frames painted a second. */
  readonly fps: number;
  /** The longest wait between two paints, in milliseconds: a stall shows here. */
  readonly longestGapMs: number;
  /**
   * For each input the pane sent (a touch, a key, text, a button), the milliseconds until the
   * first painted frame that differed from the screen as it was when the input went.
   */
  readonly delays: readonly number[];
  /** Inputs after which nothing changed before the next input or this reading. */
  readonly unanswered: number;
  /**
   * For each painted frame, the milliseconds from its packet reaching the pane to its paint: the
   * pane's own share of the delay (decoding, and waiting for the window's next paint).
   */
  readonly inPaneMs: readonly number[];
}

/** The width a screen is sampled at to tell whether a frame changed: one sample in about 4 pixels
 * of a 576-wide video, enough to see one typed character. */
const SAMPLE_WIDTH = 160;
/** A sample counts as changed when a colour moved by more than this (video noise stays under). */
const SAMPLE_STEP = 32;

let sampler: CanvasRenderingContext2D | null | undefined;

/** The canvas's picture, shrunk by nearest pixel to `SAMPLE_WIDTH`, as RGBA bytes. */
function fingerprint(source: HTMLCanvasElement): Uint8ClampedArray | null {
  if (source.width === 0 || source.height === 0) return null;
  sampler ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!sampler) return null;
  const width = Math.min(SAMPLE_WIDTH, source.width);
  const height = Math.max(1, Math.round((source.height * width) / source.width));
  if (sampler.canvas.width !== width || sampler.canvas.height !== height) {
    sampler.canvas.width = width;
    sampler.canvas.height = height;
  }
  sampler.imageSmoothingEnabled = false;
  sampler.drawImage(source, 0, 0, width, height);
  return sampler.getImageData(0, 0, width, height).data;
}

/** Two fingerprints differ when at least two samples changed colour. */
function differs(before: Uint8ClampedArray | null, after: Uint8ClampedArray | null): boolean {
  if (!before || !after || before.length !== after.length) return before !== after;
  let changed = 0;
  for (let at = 0; at < before.length; at += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      if (Math.abs((before[at + channel] ?? 0) - (after[at + channel] ?? 0)) > SAMPLE_STEP) {
        changed += 1;
        if (changed >= 2) return true;
        break;
      }
    }
  }
  return false;
}

/** One player's measurement while it runs. */
class Measure {
  readonly #canvas: HTMLCanvasElement;
  readonly #from: ScreenCounts;
  readonly #start = performance.now();
  #last = this.#start;
  #longest = 0;
  readonly #delays: number[] = [];
  #unanswered = 0;
  /** An input waiting for the screen to change: when it went, and the screen then. */
  #waiting: { at: number; before: Uint8ClampedArray | null } | null = null;
  /** When each frame not yet painted arrived, by its time in the stream. */
  readonly #arrivals = new Map<number, number>();
  /** For each painted frame, the milliseconds from its packet's arrival to its paint. */
  readonly #through: number[] = [];

  constructor(canvas: HTMLCanvasElement, from: ScreenCounts) {
    this.#canvas = canvas;
    this.#from = from;
  }

  /** A frame's packet reached the player. */
  arrived(key: number): void {
    this.#arrivals.set(key, performance.now());
  }

  /** The frame with `key` was painted; frames that came before it were skipped. */
  painted(key: number): void {
    const now = performance.now();
    this.#longest = Math.max(this.#longest, now - this.#last);
    this.#last = now;
    const arrived = this.#arrivals.get(key);
    if (arrived !== undefined) {
      this.#through.push(now - arrived);
      // Frames that came before it were skipped, and are forgotten with it.
      for (const [earlier] of this.#arrivals) {
        this.#arrivals.delete(earlier);
        if (earlier === key) break;
      }
    }
    if (this.#waiting && differs(this.#waiting.before, fingerprint(this.#canvas))) {
      this.#delays.push(now - this.#waiting.at);
      this.#waiting = null;
    }
  }

  input(): void {
    if (this.#waiting) this.#unanswered += 1;
    this.#waiting = { at: performance.now(), before: fingerprint(this.#canvas) };
  }

  reading(counts: ScreenCounts): ScreenMeasurement {
    const now = performance.now();
    const seconds = (now - this.#start) / 1000;
    const drawn = counts.drawn - this.#from.drawn;
    return {
      seconds,
      decoded: counts.decoded - this.#from.decoded,
      drawn,
      skipped: counts.skipped - this.#from.skipped,
      fps: seconds > 0 ? drawn / seconds : 0,
      longestGapMs: Math.max(this.#longest, now - this.#last),
      delays: [...this.#delays],
      unanswered: this.#unanswered + (this.#waiting ? 1 : 0),
      inPaneMs: [...this.#through],
    };
  }
}

/** Every player on the page, so a measurement reaches the one a pane shows. */
const players = new Set<ScreenPlayer>();
let measuring = false;

/**
 * Measures how the page's screens draw: frames painted a second, and the delay from an input the
 * pane sends to the first frame that shows a change. Nothing is counted or sampled until `start`,
 * so it costs nothing when unused; a development build puts it on `window.ghostScreenProbe` for
 * `check-device.mjs` and for measuring against a real device.
 */
export const screenProbe = {
  /** Starts measuring every screen now on the page, and every one that opens. */
  start(): void {
    measuring = true;
    for (const player of players) player.measure(true);
  },
  /** The pane sent an input to its device: the screens wait for a frame that changes. */
  input(): void {
    if (!measuring) return;
    for (const player of players) player.inputSent();
  },
  /** One reading for each screen measured so far, oldest first. */
  read(): ScreenMeasurement[] {
    return [...players].flatMap((player) => player.measured() ?? []);
  },
  /** Stops measuring, and answers the last readings. */
  stop(): ScreenMeasurement[] {
    const readings = screenProbe.read();
    measuring = false;
    for (const player of players) player.measure(false);
    return readings;
  },
};

declare global {
  interface Window {
    ghostScreenProbe?: typeof screenProbe;
  }
}

if (import.meta.env.DEV && typeof window !== "undefined") window.ghostScreenProbe = screenProbe;

/**
 * Draws a device's video on a canvas. Packets go in as they arrive. A configuration packet starts
 * the decoder again, and the key frame after it carries the configuration in front of it, as
 * Annex B decoding needs. An iPhone's screen arrives as whole pictures instead, which every web
 * view can draw.
 *
 * Decoded frames are painted once per frame of the window, the newest one: a stream at 60 a
 * second into a window that paints fewer (a busy page, a slow machine) used to paint every frame
 * in turn, each later than the last, which is what "laggy" was (owner, 1 December 2026). And the
 * pane is told the screen's state when it changes, where it used to be told on every frame and
 * rendered again each time.
 */
export class ScreenPlayer {
  readonly #canvas: HTMLCanvasElement;
  readonly #onState: (state: ScreenState) => void;
  /** The canvas's context, asked for once, without alpha: a screen is opaque. */
  #context: CanvasRenderingContext2D | null | undefined;
  /** The newest decoded frame, waiting for the window's next paint. */
  #latest: VideoFrame | null = null;
  #painting = 0;
  /** What the pane was last told, so it is told again only when that changes. */
  #said = "";
  #counts = { decoded: 0, drawn: 0, skipped: 0, told: 0 };
  #decoder: VideoDecoder | null = null;
  #config: Uint8Array | null = null;
  #configured = false;
  #size: { width: number; height: number } | null = null;
  #closed = false;
  /** A picture is being drawn; the newest one that came meanwhile waits here. */
  #drawing = false;
  #waiting: { jpeg: Uint8Array; number: number } | null = null;
  /** Pictures received, which numbers each one for a measurement. */
  #pictures = 0;
  /** The measurement under way (`screenProbe`), if any. */
  #measure: Measure | null = null;

  constructor(canvas: HTMLCanvasElement, onState: (state: ScreenState) => void) {
    this.#canvas = canvas;
    this.#onState = onState;
    this.#say({ kind: "waiting" });
    players.add(this);
    if (measuring) this.measure(true);
  }

  /** How the stream has gone so far. */
  counts(): ScreenCounts {
    return { ...this.#counts };
  }

  /** Starts measuring this screen from now (`screenProbe`), or stops. */
  measure(on: boolean): void {
    this.#measure = on ? new Measure(this.#canvas, this.counts()) : null;
  }

  /** The pane sent its device an input, while measured. */
  inputSent(): void {
    this.#measure?.input();
  }

  /** How this screen drew since its measurement began; `null` when it is not measured. */
  measured(): ScreenMeasurement | null {
    return this.#measure?.reading(this.counts()) ?? null;
  }

  /** Tells the pane the screen's state, once per change. */
  #say(state: ScreenState): void {
    const key = state.kind === "live" ? `live ${state.width} ${state.height}` : state.kind;
    if (key === this.#said) return;
    this.#said = key;
    this.#counts.told += 1;
    this.#onState(state);
  }

  #paintOn(): CanvasRenderingContext2D | null {
    if (this.#context === undefined)
      this.#context = this.#canvas.getContext("2d", { alpha: false });
    return this.#context;
  }

  /** Sets the canvas to the picture's size, which clears it, only when the size changed. */
  #fit(width: number, height: number): void {
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width;
      this.#canvas.height = height;
    }
  }

  /** The video's size now, in its own pixels: what a touch's coordinates are measured in. */
  size(): { width: number; height: number } | null {
    return this.#size;
  }

  push(packet: Uint8Array): void {
    if (this.#closed || packet.length === 0) return;
    const kind = packet[0];
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    if (kind === PACKET_SIZE && packet.length >= 5) {
      this.#size = { width: view.getUint16(1), height: view.getUint16(3) };
      return;
    }
    if (kind === PACKET_ENDED) {
      this.#say({ kind: "ended" });
      return;
    }
    if (kind === PACKET_PICTURE) {
      this.#pictures += 1;
      this.#measure?.arrived(this.#pictures);
      this.#picture(packet.subarray(1), this.#pictures);
      return;
    }
    // The rest is H.264, which needs the web view's video decoder.
    if (typeof VideoDecoder === "undefined") {
      if (kind === PACKET_CONFIG || kind === PACKET_KEY) this.#say({ kind: "unsupported" });
      return;
    }
    if (kind === PACKET_CONFIG) {
      this.#config = packet.slice(1);
      this.#configured = false;
      return;
    }
    if ((kind !== PACKET_KEY && kind !== PACKET_FRAME) || packet.length < 9) return;
    const key = kind === PACKET_KEY;
    const timestamp = Number(view.getBigUint64(1));
    this.#measure?.arrived(timestamp);
    let data = packet.subarray(9);
    if (key && !this.#configured) {
      if (!this.#config || !this.#start(this.#config)) return;
      // The first key frame after a configuration carries it.
      const joined = new Uint8Array(this.#config.length + data.length);
      joined.set(this.#config, 0);
      joined.set(data, this.#config.length);
      data = joined;
      this.#configured = true;
    }
    if (!this.#configured || !this.#decoder || this.#decoder.state !== "configured") return;
    try {
      this.#decoder.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp, data }));
    } catch {
      // A frame the decoder refuses: wait for the next key frame.
      this.#configured = false;
    }
  }

  #start(config: Uint8Array): boolean {
    const codec = avcCodec(config);
    if (!codec) return false;
    this.#decoder?.close();
    const decoder = new VideoDecoder({
      output: (frame) => this.#draw(frame),
      error: () => {
        // The stream starts again from its next configuration and key frame.
        this.#configured = false;
      },
    });
    try {
      decoder.configure({ codec, optimizeForLatency: true });
    } catch {
      this.#say({ kind: "unsupported" });
      return false;
    }
    this.#decoder = decoder;
    return true;
  }

  /** A decoded frame: it waits for the window's next paint, in place of any still waiting. */
  #draw(frame: VideoFrame): void {
    if (this.#closed) {
      frame.close();
      return;
    }
    this.#counts.decoded += 1;
    if (this.#latest) {
      this.#latest.close();
      this.#counts.skipped += 1;
    }
    this.#latest = frame;
    if (this.#painting !== 0) return;
    this.#painting = requestAnimationFrame(() => {
      this.#painting = 0;
      const newest = this.#latest;
      this.#latest = null;
      if (!newest) return;
      if (this.#closed) {
        newest.close();
        return;
      }
      const { displayWidth: width, displayHeight: height, timestamp } = newest;
      this.#fit(width, height);
      this.#paintOn()?.drawImage(newest, 0, 0, width, height);
      newest.close();
      this.#counts.drawn += 1;
      this.#measure?.painted(timestamp);
      this.#say({ kind: "live", width, height });
    });
  }

  /** Draws one JPEG. Pictures can come faster than a slow machine draws them: only the newest
   * one waits, and the rest are dropped. */
  #picture(jpeg: Uint8Array, number: number): void {
    if (this.#drawing) {
      if (this.#waiting) this.#counts.skipped += 1;
      this.#waiting = { jpeg, number };
      return;
    }
    this.#drawing = true;
    createImageBitmap(new Blob([jpeg.slice()], { type: "image/jpeg" }))
      .then(
        (bitmap) => {
          if (this.#closed) {
            bitmap.close();
            return;
          }
          const { width, height } = bitmap;
          this.#fit(width, height);
          this.#paintOn()?.drawImage(bitmap, 0, 0, width, height);
          bitmap.close();
          this.#counts.decoded += 1;
          this.#counts.drawn += 1;
          this.#measure?.painted(number);
          this.#size = { width, height };
          this.#say({ kind: "live", width, height });
        },
        () => {
          // A picture that would not decode: the next one replaces it.
        },
      )
      .finally(() => {
        this.#drawing = false;
        const next = this.#waiting;
        this.#waiting = null;
        if (next && !this.#closed) this.#picture(next.jpeg, next.number);
      });
  }

  close(): void {
    this.#closed = true;
    players.delete(this);
    this.#measure = null;
    if (this.#painting !== 0) cancelAnimationFrame(this.#painting);
    this.#painting = 0;
    this.#latest?.close();
    this.#latest = null;
    if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.close();
    this.#decoder = null;
  }
}

/**
 * A point of the pane's canvas as a point of the video: the canvas shows the whole video, scaled
 * to fit, so the two differ only by that scale. `null` outside the picture.
 */
export function videoPoint(
  clientX: number,
  clientY: number,
  box: { left: number; top: number; width: number; height: number },
  video: { width: number; height: number },
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0) return null;
  const x = ((clientX - box.left) / box.width) * video.width;
  const y = ((clientY - box.top) / box.height) * video.height;
  if (x < 0 || y < 0 || x >= video.width || y >= video.height) return null;
  return { x: Math.floor(x), y: Math.floor(y) };
}
