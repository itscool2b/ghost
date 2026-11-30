import { Logo } from "@ghost/ui/graphite";
import { ArrowUpRight } from "lucide-react";
import { type CSSProperties, Fragment, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type WhatsNew, whatsNewSummary } from "../../lib/whatsNew";
import { DialogClose, showDialog } from "../chat/Modal";
import "./whats-new.css";

/** The website's changelog: every change, by the day it merged. */
export const CHANGELOG_URL = "https://onghost.dev/changelog";

/**
 * What's new, the card a window opens on after Ghost updates (owner, 30 November 2026: "make a
 * nice card or something on boot, which really sexy by the way, it matches the styling ...
 * showcasing what is new"). It stands over the chats as a dialog: the wing, "What's new" in ink
 * and "in Ghost 0.17.0" in grey with its words flipping up as New chat's line does, one quiet line
 * that counts the changes and names the version they came after, then each change as the
 * changelog says it, its opening statement in ink and the rest in grey, rising in one after
 * another. A skipped run of versions is one card of everything they brought; past a dozen the rest
 * are counted, with the changelog a click away. Got it, its close button and Escape close it; a
 * click beside it does not, so the click that brings the window forward cannot dismiss it unread.
 * A window that starts hidden (at sign-in) opens the card once it is shown.
 */
export function WhatsNewCard({
  found,
  onClose,
}: {
  readonly found: WhatsNew;
  /** Called once the card has gone; the caller then unmounts it. */
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [closing, setClosing] = useState(false);
  // Shown once the window can be seen, so a copy that opened in the tray shows it when it is
  // opened; closed before it leaves the page.
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const show = () => {
      if (!node.open && document.visibilityState === "visible") showDialog(node);
    };
    show();
    document.addEventListener("visibilitychange", show);
    return () => {
      document.removeEventListener("visibilitychange", show);
      node.close();
    };
  }, []);
  // It settles out before it goes; where nothing animates (reduced motion, the app's motion
  // setting: whats-new.css) it goes at once.
  const close = () => {
    const panel = dialog.current?.querySelector(".whats-new-panel");
    const moving = panel ? getComputedStyle(panel).animationName !== "none" : false;
    if (moving) setClosing(true);
    else onClose();
  };
  const versionWords = `in Ghost ${found.version}`;
  return createPortal(
    <dialog
      ref={dialog}
      className="g-root whats-new"
      data-testid="whats-new"
      data-closing={closing ? "" : undefined}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // The browser may close it itself (an Escape it will not let the page hold back): then it is
      // simply gone. A close the card made and undid at once (React's development remount) has
      // left it open by the time its event arrives, and changes nothing.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
    >
      <div
        className="whats-new-panel"
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) onClose();
        }}
      >
        <div className="whats-new-close">
          <DialogClose label="Close What's new" onClick={close} />
        </div>
        <header className="whats-new-hero">
          <Logo size={56} className="whats-new-wing" />
          <h2 id={title} className="whats-new-title">
            <Words text="What's new" />{" "}
            <span className="whats-new-tone">
              <Words text={versionWords} from={2} />
            </span>
          </h2>
          <p className="whats-new-summary" data-testid="whats-new-summary">
            {whatsNewSummary(found)}
          </p>
        </header>
        {/*
         * The changes scroll under the hero and over the foot; the list is a stop for Tab, so a
         * long run of them scrolls from the keyboard too.
         */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus. */}
        <section className="whats-new-scroll" tabIndex={0} aria-label="The changes">
          <ol className="whats-new-list">
            {found.changes.map((change, index) => (
              <li
                key={change.pull}
                className="whats-new-change"
                style={{ "--whats-new-row": index } as CSSProperties}
                data-testid="whats-new-change"
              >
                <p>
                  <span className="whats-new-statement">{change.head}</span>
                  {change.rest ? ` ${change.rest}` : null}
                </p>
              </li>
            ))}
          </ol>
          {found.more > 0 ? (
            <p className="whats-new-more" data-testid="whats-new-more">
              And {found.more} more {found.more === 1 ? "change" : "changes"}, on the changelog.
            </p>
          ) : null}
        </section>
        <footer className="whats-new-foot">
          <a
            className="g-button g-button-ghost whats-new-changelog"
            href={CHANGELOG_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            Full changelog
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="g-button g-button-primary"
            data-autofocus=""
            data-testid="whats-new-done"
            onClick={close}
          >
            Got it
          </button>
        </footer>
      </div>
    </dialog>,
    document.body,
  );
}

/**
 * A line whose words flip up into place one after another, as New chat's does (whats-new.css),
 * read as one line by everyone else. `from` continues the count of a line that runs on.
 */
function Words({ text, from = 0 }: { readonly text: string; readonly from?: number }) {
  return text.split(" ").map((word, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a word's place in a fixed line is its identity
    <Fragment key={index}>
      {index > 0 ? " " : null}
      <span
        className="whats-new-word"
        style={{ "--whats-new-word": from + index } as CSSProperties}
      >
        {word}
      </span>
    </Fragment>
  ));
}
