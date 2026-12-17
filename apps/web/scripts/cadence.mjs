// Self-contained product page for the desktop Annotate fixture. The picker freezes
// DOM elements, so the waveform is built from the same narrow bars as the mark.
const bars = Array.from({ length: 128 }, (_, i) => {
  const envelope = Math.abs(Math.sin(i * 0.126) * Math.cos(i * 0.068));
  const height = Math.round(4 + (24 + 58 * Math.abs(Math.cos(i * 2.37))) * envelope);
  return `<i style="height:${height}px"></i>`;
}).join("");

export const cadence = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Cadence</title>
<style>
  * { box-sizing:border-box }
  body { margin:0; padding:26px 32px; background:#0b0e14; color:#f5f8ff; font:16px Arial,sans-serif }
  header, nav, .wave, .track, .cue { display:flex; align-items:center }
  header { font-size:21px; font-weight:600; letter-spacing:-1px; gap:4px }
  header i { width:4px; border-radius:4px; background:#82aaff; height:14px }
  header i:nth-child(2) { height:24px }
  header i:nth-child(3) { height:19px }
  header i:last-of-type { height:10px; margin-right:5px }
  main { display:flex; justify-content:space-between; align-items:flex-start; margin:21px 0 21px }
  h1 { font-size:58px; line-height:0.98; font-weight:500; margin:0; letter-spacing:-3.6px }
  p { width:229px; font-size:19px; line-height:1.35; letter-spacing:-.4px; color:#929eae; margin:4px 0 0 }
  strong { color:#f5f8ff; font-weight:500 }
  nav { margin-top:18px; gap:10px }
  button { font:500 16px Arial,sans-serif; border:1px solid #394051; background:none; color:#f5f8ff; padding:0 18px; height:38px; border-radius:24px }
  .demo {background:#1d2739}
  .download { border-color:#f5f8ff; background:#f5f8ff; color:#101117 }
  section { padding:18px; border-radius:18px; border:1px solid #283043; background:#141924 }
  .track { justify-content:space-between; font-size:14px }
  .cue { gap:16px; font:13px monospace; color:#b1c1df }
  .cue b { background:#ecf2ff; color:#0d121a; text-align:center; width:28px; border-radius:14px; line-height:28px }
  .wave { height:108px; background:#101621; border-radius:10px; margin:14px 0; justify-content:space-evenly }
  .wave i { width:3px; border-radius:2px; background:#8cb4ff }
  .wave i:nth-child(n+100) { background:#395a94 }
  .wave i:nth-child(99) { background:#f5f8ff; height:106px !important; width:2px }
  .script { font-size:19px; letter-spacing:-.3px; line-height:1.5; margin:24px 10px }
  mark { background:#253e69; color:white; padding:2px 4px; border-radius:4px }
</style>
<header><i></i><i></i><i></i><i></i>Cadence</header>
<main>
  <div>
    <h1>Edit audio<br>like text.</h1>
    <nav><button class="download">Download</button><button class="demo">View demo</button></nav>
  </div>
  <p><strong>Cut a sentence from<br>your transcript.</strong><br>Hear the edit in your<br>recording instantly.</p>
</main>
<section>
  <div class="track">Studio session<div class="cue">02:14 / 02:52 <b>▶</b></div></div>
  <div class="wave">${bars}</div>
  <div class="script">The first time we played the song live, <mark>well, actually,</mark> the audience knew every word.</div>
</section>
</html>`;
