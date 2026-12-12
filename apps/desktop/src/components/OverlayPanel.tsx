import {
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { DialogClose, showDialog } from "./chat/Modal";
import "./overlay-panel.css";

/** What a surface over the window can be told from inside it. */
export interface OverlayHandle {
  /**
   * Closes it as Escape does: through the guard, then out with its motion. `then` runs once it
   * has gone (opening a chat from it, say), and not at all when the person keeps editing.
   */
  close(then?: () => void): void;
}

/**
 * One surface over the window (owner, 26 November 2026, of the Dashboard: "something that breifly
 * opens up without going to a whole different location"): a native modal dialog that draws one
 * panel in the pane's colour, 40px under the window's top, over half the dialogs' scrim, so the
 * chats stay where they were behind it. The Dashboard, a project's page and Software Factory are
 * each one of these (docs/design/visual-language.md, Desktop composition).
 *
 * It unrolls from its head as it opens and rolls back up as it goes; under reduced motion it is
 * simply there and simply gone. Escape, its close button or a click beside the panel close it, and
 * the native dialog hands focus back to what opened it. An Escape or a cancel that belongs to a
 * dialog opened inside it (a task's, a routine's) is that dialog's alone. While `guard` names
 * something unsaved (a half-written task, an edited file), closing asks first.
 */
export function OverlayPanel({
  title,
  summary,
  summaryTestId,
  actions,
  closeLabel,
  under,
  children,
  page,
  className,
  testId,
  size = "wide",
  guard,
  handle,
  onClose,
}: {
  /** The heading, at title size: a name, with a project's colour as a small spot before it. */
  readonly title: ReactNode;
  /** One line under it that says how things stand. */
  readonly summary?: ReactNode;
  readonly summaryTestId?: string;
  /** The head's own actions, before its close button: at most one of them filled. */
  readonly actions?: ReactNode;
  readonly closeLabel: string;
  /** What stays under the head while the page scrolls: tabs, a task box. */
  readonly under?: ReactNode;
  readonly children: ReactNode;
  /** The scrolling page's own attributes (a tab panel's role and names). */
  readonly page?: HTMLAttributes<HTMLDivElement>;
  /** The dialog's own class, for what only that surface draws. */
  readonly className?: string;
  readonly testId: string;
  /** "wide" for a board (1180px), "page" for a reading column of sections (880px). */
  readonly size?: "wide" | "page";
  /**
   * What closing would lose, in a sentence ("The task you wrote is not sent."), or null when
   * nothing would be lost.
   */
  readonly guard?: () => string | null;
  readonly handle?: Ref<OverlayHandle>;
  /** Called once the panel has gone; the caller then unmounts it. */
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [closing, setClosing] = useState(false);
  // A close the guard held back: what would be lost, asked about under the head.
  const [held, setHeld] = useState<string | null>(null);
  // What to do once it has gone, for a close asked for from inside it.
  const after = useRef<(() => void) | null>(null);
  const gone = () => {
    const then = after.current;
    after.current = null;
    onClose();
    then?.();
  };
  // Shown as a modal at once, and closed before it leaves the page, so the dialog itself hands
  // focus back to the control that opened it.
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) showDialog(node);
    return () => node.close();
  }, []);
  // The panel settles out before it goes; where nothing animates (reduced motion, the app's motion
  // setting: overlay-panel.css) it goes at once.
  const leave = () => {
    const panel = dialog.current?.querySelector(".overlay-panel");
    const moving = panel ? getComputedStyle(panel).animationName !== "none" : false;
    if (moving) setClosing(true);
    else gone();
  };
  const close = (force = false, then?: () => void) => {
    if (!force) after.current = then ?? null;
    const losing = force ? null : (guard?.() ?? null);
    if (losing !== null) {
      setHeld(losing);
      return;
    }
    setHeld(null);
    leave();
  };
  useImperativeHandle(handle, () => ({ close: (then) => close(false, then) }));
  return createPortal(
    // A click on the dialog itself is a click beside the panel: the dialog fills the window and
    // the panel is the only thing drawn in it.
    <dialog
      ref={dialog}
      className={className ? `g-root overlay ${className}` : "g-root overlay"}
      data-testid={testId}
      data-size={size}
      data-closing={closing ? "" : undefined}
      aria-labelledby={heading}
      onCancel={(event) => {
        // React carries a dialog's cancel up to the dialogs it was opened from: one opened inside
        // this panel (a task's, a routine's) closes itself and leaves this one open.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
      // The browser may close it itself (an Escape it will not let the page hold back): then it is
      // simply gone. A close the panel made and undid at once (React's development remount) has
      // left it open by the time its event arrives, and changes nothing.
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        if (!dialog.current?.open) gone();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="overlay-panel"
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) gone();
        }}
      >
        <header className="overlay-bar">
          <div className="overlay-head">
            <h2 id={heading}>{title}</h2>
            {summary !== undefined ? <p data-testid={summaryTestId}>{summary}</p> : null}
          </div>
          <div className="overlay-actions">
            {actions}
            <DialogClose label={closeLabel} onClick={() => close()} />
          </div>
        </header>
        {held !== null ? (
          <div className="g-notice overlay-held" data-tone="warning" role="alert">
            <div>
              <p>{held}</p>
            </div>
            <div className="g-actions">
              <button
                type="button"
                className="g-button g-button-ghost g-button-28"
                data-testid="overlay-keep"
                // biome-ignore lint/a11y/noAutofocus: the question takes focus so Escape is answered here.
                autoFocus
                onClick={() => {
                  after.current = null;
                  setHeld(null);
                }}
              >
                Keep editing
              </button>
              <button
                type="button"
                className="g-button g-button-outline g-button-28"
                data-testid="overlay-discard"
                onClick={() => close(true)}
              >
                Close anyway
              </button>
            </div>
          </div>
        ) : null}
        {under ? <div className="overlay-under">{under}</div> : null}
        {/*
         * Focus starts on the page, so the arrow keys scroll it; it is a stop of its own for Tab
         * too, so a page with nothing to press still scrolls from the keyboard.
         */}
        <div
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus.
          tabIndex={0}
          data-autofocus=""
          {...page}
          className={page?.className ? `overlay-page ${page.className}` : "overlay-page"}
        >
          {children}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
