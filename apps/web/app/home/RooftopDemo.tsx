import { useEffect, useRef, useState } from "react";
import type { RunState, runRooftop } from "./rooftop-game";

const labels = {
  ready: "Start run",
  running: "Jump",
  paused: "Resume",
  hit: "Try again",
  missed: "Try again",
  finished: "Play again",
};

export function RooftopDemo() {
  const [show, setShow] = useState(false);
  const [load, setLoad] = useState<"loading" | "done" | "failed">("loading");
  const [status, setStatus] = useState<RunState>("ready");
  const [score, setScore] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<ReturnType<typeof runRooftop> | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!show) return;
    let gone = false;
    import("./rooftop-game")
      .then(({ runRooftop }) => {
        if (gone || !canvas.current) return;
        game.current = runRooftop(canvas.current, (state, n) => {
          setStatus(state);
          setScore(n);
        });
        setLoad("done");
        canvas.current.closest("button")?.focus();
      })
      .catch(() => {
        if (!gone) setLoad("failed");
      });
    return () => {
      gone = true;
      game.current?.dispose();
      game.current = null;
    };
  }, [show]);
  const close = () => {
    setShow(false);
    setStatus("ready");
    setScore(0);
    setLoad("loading");
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <div className="rooftop" id="rooftop">
      {!show ? (
        <button type="button" ref={trigger} className="btn btn-quiet" onClick={() => setShow(true)}>
          Play Rooftop
        </button>
      ) : (
        <>
          <h3>Rooftop</h3>
          <p className="note" id="rooftop-help">
            {load === "failed"
              ? "The game couldn’t load. Close it and try again."
              : "Tap or press Space to jump. Stomp the demons and reach the flag."}
          </p>
          <button
            className="rooftop-screen"
            type="button"
            hidden={load === "failed"}
            disabled={load !== "done"}
            aria-describedby="rooftop-help"
            onClick={() => game.current?.act()}
          >
            <canvas ref={canvas} width={240} height={128} />
            <span>{load === "loading" ? "Loading…" : labels[status]}</span>
          </button>
          <p role="status">
            {status === "hit"
              ? "A demon caught you. "
              : status === "missed"
                ? "Missed the roof. "
                : status === "finished"
                  ? "You reached the flag! "
                  : status === "paused"
                    ? "Paused. "
                    : ""}
            {score} / 6 coins
          </p>
          <div className="rooftop-actions">
            {status === "running" && (
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  game.current?.pause();
                  canvas.current?.closest("button")?.focus();
                }}
              >
                Pause
              </button>
            )}
            <button className="btn btn-quiet" type="button" onClick={close}>
              Close game
            </button>
          </div>
        </>
      )}
    </div>
  );
}
