/**
 * A made-up device stream for the Device pane's fixture (`?preview=device`), and the measurement
 * of how the pane draws it (`window.ghostScreenProbe`, docs/mobile.md "Measuring the pane").
 *
 * The frames are made in the page before anything is timed: H.264 key frames from the page's own
 * encoder (an Android phone's video, Chromium only) or JPEG pictures (an iPhone's, every engine).
 * They are then pushed to the pane at a fixed rate, as the app's channel would. Two runs:
 *
 * - `animate`: every frame differs, so the pane should paint as many as the window refreshes or
 *   the stream brings, whichever is fewer.
 * - `answer`: the screen stands still until the pane sends an input (a touch going down, a key,
 *   text), and the next frame shows a change, as a device answers a tap. The probe times each
 *   input to the first painted frame that changed.
 *
 * Fixture evidence only: the "device" is the page itself, so these numbers say whether the pane
 * keeps up with what it is given, never how fast a real emulator is.
 */

/** Makes the frames in the page and keeps them on `window.deviceStream`. */
async function prepare({ kind, width, height, count }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const draw = (scene) => {
    context.fillStyle = scene === "b" ? "#e8e8ec" : "#16161a";
    context.fillRect(0, 0, width, height);
    if (typeof scene === "number") {
      // A bar that moves a step a frame, so every frame of the run differs.
      context.fillStyle = "#f4f4f6";
      context.fillRect(0, Math.floor((scene / count) * (height - 80)), width, 80);
    }
  };
  const scenes = [...Array.from({ length: count }, (_, index) => index), "a", "b"];
  const packets = [];
  let config = null;
  if (kind === "h264") {
    const chunks = [];
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        chunks.push(data);
      },
      error: (error) => {
        throw error;
      },
    });
    encoder.configure({
      codec: "avc1.42002a",
      width,
      height,
      bitrate: 6_000_000,
      framerate: 30,
      latencyMode: "realtime",
      avc: { format: "annexb" },
    });
    // Every frame is kept: a realtime encoder drops frames that come faster than its rate, and
    // frames a millisecond apart look like a thousand a second (WebKit's on a Mac kept 10 of 62,
    // so the still scenes at the end were missing). Here they are a 30th of a second apart, one at
    // a time. Realtime, as a device streams: in quality mode WebKit's decoder held about 12
    // frames back (418 ms from arrival to paint).
    for (const [index, scene] of scenes.entries()) {
      draw(scene);
      const frame = new VideoFrame(canvas, { timestamp: index * 33_333 });
      encoder.encode(frame, { keyFrame: true });
      frame.close();
      await encoder.flush();
    }
    encoder.close();
    if (chunks.length !== scenes.length)
      throw new Error(`the encoder made ${chunks.length} frames of ${scenes.length}`);
    // The configuration is the first key frame's sequence and picture parameter sets.
    const first = chunks[0];
    const starts = [];
    for (let at = 0; at + 3 < first.length; at += 1)
      if (first[at] === 0 && first[at + 1] === 0 && first[at + 2] === 1) starts.push(at);
    const units = starts.map((start, index) => {
      const begin = start > 0 && first[start - 1] === 0 ? start - 1 : start;
      const end = index + 1 < starts.length ? starts[index + 1] : first.length;
      return { type: first[start + 3] & 0x1f, bytes: first.subarray(begin, end) };
    });
    const sets = units.filter((unit) => unit.type === 7 || unit.type === 8);
    config = new Uint8Array(sets.reduce((sum, unit) => sum + unit.bytes.length, 0));
    let offset = 0;
    for (const unit of sets) {
      config.set(unit.bytes, offset);
      offset += unit.bytes.length;
    }
    for (const data of chunks) {
      const packet = new Uint8Array(9 + data.length);
      packet[0] = 3;
      packet.set(data, 9);
      packets.push(packet);
    }
  } else {
    for (const scene of scenes) {
      draw(scene);
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      const packet = new Uint8Array(jpeg.length + 1);
      packet[0] = 6;
      packet.set(jpeg, 1);
      packets.push(packet);
    }
  }
  window.deviceStream = {
    kind,
    width,
    height,
    config,
    animation: packets.slice(0, count),
    a: packets[count],
    b: packets[count + 1],
    timer: 0,
    sent: 0,
  };
}

/** Pushes frames to the pane at `rate` a second until stopped. */
function play({ chat, rate, mode }) {
  const stream = window.deviceStream;
  const push = window.deviceFixture.watching.get(chat);
  let time = 0;
  const send = (packet) => {
    // A frame's time on the device's clock, in microseconds, as the app sends it.
    if (packet[0] === 3) new DataView(packet.buffer).setBigUint64(1, BigInt(time));
    time += Math.round(1_000_000 / rate);
    push(packet);
    stream.sent += 1;
  };
  if (stream.kind === "h264") {
    push(
      new Uint8Array([
        1,
        stream.width >> 8,
        stream.width & 255,
        stream.height >> 8,
        stream.height & 255,
      ]),
    );
    push(new Uint8Array([2, ...stream.config]));
  }
  let scene = "a";
  let seen = window.deviceFixture.calls.length;
  const start = performance.now();
  let due = 0;
  stream.sent = 0;
  // Ticks every few milliseconds, sending each frame that is due, so the rate holds on average.
  stream.timer = setInterval(() => {
    if (mode === "answer") {
      const calls = window.deviceFixture.calls;
      for (; seen < calls.length; seen += 1)
        if (/^(touch:down|key:|text:)/.test(calls[seen])) scene = scene === "a" ? "b" : "a";
    }
    const target = Math.floor(((performance.now() - start) / 1000) * rate);
    for (; due < target; due += 1)
      send(mode === "animate" ? stream.animation[due % stream.animation.length] : stream[scene]);
  }, 2);
}

function stop() {
  clearInterval(window.deviceStream.timer);
  return window.deviceStream.sent;
}

/** How often the window refreshes, counted over `ms`. */
function refreshRate(ms) {
  return new Promise((done) => {
    let frames = 0;
    let first = 0;
    const tick = (now) => {
      if (first === 0) first = now;
      else frames += 1;
      if (now - first < ms) requestAnimationFrame(tick);
      else done((frames / (now - first)) * 1000);
    };
    requestAnimationFrame(tick);
  });
}

/**
 * Measures the pane in `page`, which shows a live device for `chat` in the fixture: frames
 * painted a second at each rate in `rates`, then the delay from each of `inputs` to the first
 * changed frame. `input(index)` sends one input through the pane (a click or a key).
 * `answerRate` is a rate, or a function of the runs that picks one.
 */
export async function measureScreen(page, { chat, kind, rates, answerRate, inputs, input }) {
  const width = 576;
  const height = 1280;
  await page.evaluate(prepare, { kind, width, height, count: 60 });
  const runs = [];
  for (const rate of rates) {
    await page.evaluate(play, { chat, rate, mode: "animate" });
    // A moment for the decoder to start before the clock does.
    await page.waitForTimeout(500);
    await page.evaluate(() => window.ghostScreenProbe.start());
    const refresh = await page.evaluate(refreshRate, 2000);
    const [reading] = await page.evaluate(() => window.ghostScreenProbe.stop());
    const sent = await page.evaluate(stop);
    runs.push({ rate, refresh, sent, ...reading });
  }
  const rate = typeof answerRate === "function" ? answerRate(runs) : answerRate;
  await page.evaluate(play, { chat, rate, mode: "answer" });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.ghostScreenProbe.start());
  // Each input waits for its answer, for up to a second, then a moment more: a slow runner's
  // answer can take longer than a fixed gap, and the next input would count it as unanswered.
  for (let index = 0; index < inputs; index += 1) {
    await input(index);
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const [reading] = await page.evaluate(() => window.ghostScreenProbe.read());
      if ((reading?.delays.length ?? 0) > index) break;
      await page.waitForTimeout(25);
    }
    await page.waitForTimeout(100);
  }
  const [answer] = await page.evaluate(() => window.ghostScreenProbe.stop());
  await page.evaluate(stop);
  return { runs, answer: { rate, ...answer } };
}

/** The middle of a list of numbers. */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? Number.NaN : sorted[Math.floor((sorted.length - 1) / 2)];
}
