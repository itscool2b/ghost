import { Boil, LineWing } from "../ui";
import { Shot } from "./Shot";

const WAYS: readonly { title: string; text: string }[] = [
  {
    title: "Pair your phone with a code",
    text: "Scan the code or open the link in a browser. It works once, for ten minutes.",
  },
  {
    title: "An outbound connection",
    text: "Ghost connects to the relay. Your phone session stays encrypted end to end.",
  },
  {
    title: "Link an assistant",
    text: "Grok Bot, Muse, Hermes and OpenClaw can send tasks to Ghost and receive the results.",
  },
];

/** The static route uses the same two photographs as the model. */
function RemoteDrawing() {
  return (
    <div className="remote-drawing" aria-hidden="true">
      <Boil
        id="boil-remote"
        className="scene-drawing"
        viewBox="0 0 560 412"
        wobble={3}
        grain={0.08}
      >
        <path
          pathLength={1}
          d="M25 147Q25 137 34 136H340Q350 136 350 146V346H25ZM9 351H364L346 366H27ZM155 355H212"
        />
        <path pathLength={1} d="M149 125Q199 28 290 45M340 44Q393 34 440 71" />
        <LineWing x={267} y={23} width={84} />
        <path pathLength={1} d="M362 54l17-1 1 15-18 1ZM366 53c-1-14 10-14 9 0" />
        <path
          pathLength={1}
          d="M399 83H509Q534 83 534 106L533 364Q533 384 515 384H393Q376 384 376 360V106Q376 83 399 83Z"
        />
      </Boil>
      <Shot className="computer-photo" name="window" alt="" />
      <Shot className="permission-photo" name="remote" alt="" />
    </div>
  );
}

export function Away() {
  return (
    <section className="section scene away" id="remote" aria-labelledby="away-title">
      <div className="wrap scene-grid" data-flip="">
        <div className="scene-text">
          <h2 id="away-title" className="title">
            Step away.{" "}
            <span className="title-line">
              Stay in the chat.
            </span>
          </h2>
          <p className="lead">
            Use Ghost for iPhone or a browser to start a task or review a request. Work runs on
            your computer. Remote access needs a free Ghost account, made in the app.
          </p>
          <div className="phone-request">
            <Shot
              name="remote"
              alt="The remote browser client waits for you to allow or reject a frame test."
            />
          </div>
          <ul className="spec">
            {WAYS.map((way) => (
              <li key={way.title}>
                <h3>{way.title}</h3>
                <p>{way.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="scene-art" data-model="devices">
          <RemoteDrawing />
          <svg className="route-lock" viewBox="0 0 48 52" aria-hidden="true">
            <path d="M8 23L41 22L40 47L7 48ZM13 22C11 -3 37 -4 35 22M23 31v6" />
          </svg>
        </div>
      </div>
    </section>
  );
}
