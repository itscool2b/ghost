import { type ReactNode, useEffect, useId, useRef, useState } from "react";

/*
 * What Remote access's dialogs share (docs/remote-sessions.md): the field that shows something to
 * copy, the choice of an assistant by its mark, and where a stepped dialog stands.
 */

/** What went wrong, in the service's own words when it gave some. */
export const message = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : "Something went wrong.";

/** About how many characters of a dialog's monospace type fit on one line, before it is measured. */
const COMMAND_LINE = 56;

/**
 * Something to copy, often shown once: one line, selected whole on focus, with Copy beside it; or
 * the lines or the command as they will be used, with Copy under them.
 */
export function CopyField({
  value,
  label,
  whole = false,
}: {
  readonly value: string;
  readonly label: string;
  /**
   * A command to run: shown whole and wrapped, so all of it can be read before it is run. What
   * is copied is still the one line.
   */
  readonly whole?: boolean;
}) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const field = useId();
  useEffect(
    () => () => {
      if (reset.current !== null) clearTimeout(reset.current);
    },
    [],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (reset.current !== null) clearTimeout(reset.current);
    reset.current = setTimeout(() => setState("ready"), 1600);
  };
  // Lines to paste (a config entry) are shown whole, with Copy under them.
  const lines = value.includes("\n");
  const wrapped = whole && !lines && value.length > COMMAND_LINE;
  const tall = lines || wrapped;
  // A wrapped command is as tall as its lines turn out to be: the rows are a first guess, and the
  // field is measured once it is on screen (a frame later, when its dialog has opened) and again
  // when its type has loaded, which is when its lines are final.
  useEffect(() => {
    // Measured again whenever what it holds changes.
    void value;
    const node = area.current;
    if (!node || !tall) return;
    let live = true;
    const measure = () => {
      if (!live || !node.scrollHeight) return;
      node.style.height = "auto";
      const edges = node.offsetHeight - node.clientHeight;
      node.style.height = `${node.scrollHeight + edges}px`;
    };
    measure();
    const frame = requestAnimationFrame(measure);
    void document.fonts?.ready.then(measure);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [tall, value]);
  return (
    <div
      className="remote-copy"
      data-lines={tall ? "" : undefined}
      data-wrapped={wrapped ? "" : undefined}
    >
      <label className="sr-only" htmlFor={field}>
        {label}
      </label>
      {tall ? (
        <textarea
          id={field}
          ref={area}
          className="g-input remote-secret"
          readOnly
          rows={wrapped ? Math.ceil(value.length / COMMAND_LINE) : value.split("\n").length}
          wrap={wrapped ? "soft" : "off"}
          value={value}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : (
        <input
          id={field}
          className="g-input remote-secret"
          readOnly
          value={value}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
      <button
        className="g-button g-button-outline"
        type="button"
        data-state={state === "ready" ? undefined : state}
        onClick={() => void copy()}
      >
        <span aria-live="polite">
          {state === "copied" ? "Copied" : state === "failed" ? "Could not copy" : "Copy"}
        </span>
      </button>
    </div>
  );
}

/**
 * Which assistant: each a tile with its mark and its name, the whole tile the radio. The link
 * dialog and the call-back dialog both ask it.
 */
export function Kinds<Kind extends string>({
  legend,
  name,
  value,
  choices,
  focus = false,
  onChange,
}: {
  readonly legend: string;
  /** The radios' group name, one per dialog. */
  readonly name: string;
  readonly value: Kind;
  /** The dialog opens with the keyboard on the choice that stands. */
  readonly focus?: boolean;
  readonly choices: readonly {
    readonly id: Kind;
    readonly label: string;
    readonly mark: ReactNode;
  }[];
  readonly onChange: (choice: Kind) => void;
}) {
  return (
    <fieldset className="remote-kinds">
      <legend>{legend}</legend>
      <div className="remote-kind-row">
        {choices.map((choice) => (
          <label key={choice.id} className="remote-kind">
            <input
              type="radio"
              name={name}
              checked={value === choice.id}
              data-autofocus={focus && value === choice.id ? "" : undefined}
              onChange={() => onChange(choice.id)}
            />
            {choice.mark}
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Where a stepped dialog stands, for its foot: a dot a step, and the same in words for a screen
 * reader as the step changes. It never sits above the title: a title has no label over it.
 */
export function StepDots({
  steps,
  at,
}: {
  /** What each step is about, in order. */
  readonly steps: readonly string[];
  readonly at: number;
}) {
  return (
    <>
      <span className="g-steps" aria-hidden="true">
        {steps.map((step, index) => (
          <span
            key={step}
            data-done={index < at ? "" : undefined}
            data-current={index === at ? "" : undefined}
          />
        ))}
      </span>
      <span className="sr-only" role="status">
        Step {at + 1} of {steps.length}: {steps[at]}
      </span>
    </>
  );
}
