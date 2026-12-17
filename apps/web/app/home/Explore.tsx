import type { ReactNode } from "react";
import { Boil } from "../ui";
import { Faq } from "./Faq";
import { Features } from "./Features";
import { Games } from "./Games";
import { boxPath, ringPath } from "./lines";
import { Trust } from "./Trust";

function Sketch({ name }: { name: "windows" | "controller" | "lock" | "chat" }) {
  return (
    <span className="explore-art" aria-hidden="true">
      <Boil
        id={`explore-${name}`}
        className="sketch"
        viewBox="0 0 200 124"
        wobble={3.6}
        grain={0.044}
        boil="hover"
        arrives={false}
      >
        {name === "windows" && (
          <g transform="rotate(-9 100 62)">
            <path className="soft" d={boxPath(61, 13, 89, 62, 7)} />
            <path className="soft" d="M151 28l13 3m-16-11 10-5M45 78l-10 5m13 1-7 10" />
            <path className="stock" d={boxPath(46, 24, 91, 66, 7)} />
            <path d="M47 38q54 -1 89 0 M54 31h1m5 0h1m5 0h1 M57 48h15 M57 54h24" />
            <g className="lift">
              <path className="stock" d={boxPath(72, 44, 86, 61, 6)} />
              <path d="M74 56q33 -1 83 0 M80 50h1m5 0h1m5 0h1 M98 68l-10 7 10 8m11 -16-6 19m12 -17 10 7-10 7" />
              <path className="soft" d="M83 95h29m3 0h9 M145 101l10-9m-4 10 4-4" />
            </g>
          </g>
        )}
        {name === "controller" && (
          <g transform="rotate(9 100 62)">
            <path className="soft" d="M94 41c-16-21 15-26 26-21s-3 17-8 7 20-19 37-13" />
            <path d="M72 38C55 36 49 49 45 67L39 91Q37 106 49 107Q60 107 74 84Q100 82 126 84Q149 118 158 103C164 94 152 49 141 41C130 33 113 41 100 40Z" />
            <path d="M46 64Q53 37 72 43Q95 46 121 42T150 62 M43 99q4 10 15-3 M151 79l5 18m-10-9 4 10" />
            <path d="M66 52h9v8h8v9h-8v8h-9v-8h-8v-9h8Z" />
            <g className="lift">
              <path d={ringPath(123, 69, 5.6)} />
              <path d={ringPath(135, 58, 5.6)} />
              <path className="soft" d="M120 71l4-5m8-6 4-5 M153 35l11-6m-7 12 12 1m-124-3-10-7" />
            </g>
            <path d="M93 76l5-2m5 2 5-2" />
          </g>
        )}
        {name === "lock" && (
          <g transform="rotate(-9 100 62)">
            <g className="lift">
              <path d="M75 54V40C76 5 125 6 125 40v14m-41-1V40C84 17 116 19 116 40v13" />
              <path className="soft" d="M80 42v10 M120 44v8 M122 23l5-9m2 15 11-5" />
            </g>
            <path className="stock" d={boxPath(63, 51, 74, 56, 8)} />
            <path d="M70 53q-4 37 0 49l62 1 M96 78a7 7 0 1 1 8 0l2 11H94Z" />
            <path className="soft" d="M119 99l14-16m-8 16 8-10m-2 10 2-3M53 63l-12-3m13 9-8 2" />
            <path d="M147 60q9 1 9-10 0 10 9 11-8 0-9 10-1-10-9-11Z" />
          </g>
        )}
        {name === "chat" && (
          <g transform="rotate(6 100 62)">
            <path d="M83 61c11-24 56-30 68-7 10 17 4 27-8 35l4 15-17-10c-16 8-47-1-47-18Z" />
            <path d="M122 67l6 6 12-15m-12 30 19-8m-11 9 5-2" />
            <g className="lift">
              <path
                className="stock"
                d="M63 76C31 60 39 17 82 17c39 0 54 49 15 61q-12 5-20 2L56 94Z"
              />
              <path d="M69 40c1-13 25-11 22 2-1 6-12 6-11 14m0 7v2 M46 50q1-19 19-25 M116 28l8-10m-3 15 11-3" />
            </g>
          </g>
        )}
      </Boil>
    </span>
  );
}

function Topic({
  name,
  title,
  copy,
  children,
}: {
  name: Parameters<typeof Sketch>[0]["name"];
  title: string;
  copy: string;
  children: ReactNode;
}) {
  return (
    <details className="expand">
      <summary data-boil-host="">
        <Sketch name={name} />
        <span className="explore-label">
          {title}
          <span>{copy}</span>
        </span>
        <span className="explore-toggle" aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}

export function Explore() {
  return (
    <div className="wrap extras">
      <Topic
        name="windows"
        title="All features"
        copy="Explore the browser, terminal, diffs and worktrees."
      >
        <Features />
      </Topic>
      <Topic
        name="controller"
        title="Game development"
        copy="Step through a jump, mark an object or replay a run."
      >
        <Games />
      </Topic>
      <Topic
        name="lock"
        title="Security and permissions"
        copy="See what stays local and what needs your approval."
      >
        <Trust />
      </Topic>
      <Topic
        name="chat"
        title="Frequently asked questions"
        copy="Find answers about agents, accounts and pricing."
      >
        <Faq />
      </Topic>
    </div>
  );
}
