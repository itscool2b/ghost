import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

/** The dialog widths (visual-language 4.6): sm 440, md 560, lg 760. */
export type ModalSize = "sm" | "md" | "lg";

/** The classes of every dialog in the app, for the few that manage their own `<dialog>`. */
export function dialogClassName(size: ModalSize, className = ""): string {
  return ["g-root", "g-dialog", size === "sm" ? "" : `g-dialog-${size}`, className]
    .filter(Boolean)
    .join(" ");
}

/**
 * Shows a modal dialog with focus on the control it opens for, marked `data-autofocus` (a form's
 * first field), and not on the close button, where the platform puts it as the first control in
 * the document. React's own `autoFocus` runs before the dialog is shown, so it cannot do this.
 */
export function showDialog(node: HTMLDialogElement): void {
  node.showModal();
  node.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)")?.focus();
}

/**
 * The one dialog shell (visual-language 4.6, 6.19): Graphite's `.g-dialog` on a native modal
 * `<dialog>`, the title and a close button on the first line, the rest in its scrolling body.
 * Native focus containment and Escape handling; it portals outside the app root.
 */
export function Modal({
  title,
  onClose,
  children,
  className = "",
  size = "sm",
  closeLabel = "Close",
  closeDisabled = false,
  scroll = "body",
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly className?: string;
  readonly size?: ModalSize;
  /** The close button's accessible name. */
  readonly closeLabel?: string;
  readonly closeDisabled?: boolean;
  /**
   * What scrolls when the dialog is taller than the window: its body, under the title (the
   * default), or a part the dialog lays out itself (the palette's list, a document's text), which
   * then takes the children as they are.
   */
  readonly scroll?: "body" | "own";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => {
    const node = dialog.current;
    // The control it opened from gets focus back when it goes. A <dialog> closed in place does
    // this itself; one taken out of the page while open (React unmounts it before this cleanup)
    // leaves focus on nothing, and the keyboard would start again from the top of the window.
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    if (node) showDialog(node);
    return () => {
      node?.close();
      const now = document.activeElement;
      const lost = now === null || now === document.body || (node?.contains(now) ?? false);
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      className={dialogClassName(size, className)}
      aria-labelledby={label}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!closeDisabled) onClose();
      }}
    >
      <header className="g-dialog-header">
        <h2 id={label} className="g-dialog-title">
          {title}
        </h2>
        <DialogClose label={closeLabel} onClick={onClose} disabled={closeDisabled} />
      </header>
      {scroll === "body" ? <DialogBody>{children}</DialogBody> : children}
    </dialog>,
    document.body,
  );
}

/**
 * Everything in a dialog under its title (Graphite's `.g-dialog-body`): what scrolls when the
 * dialog is taller than the window, with its action row (its last row, or its form's) held at the
 * foot. It marks which of its edges has more of it behind, for the hairline there.
 */
/** A dialog body's action row, as Graphite holds it: the body's last row, or its form's. */
const FOOT =
  ":scope > :is(.g-dialog-actions, footer):last-child, :scope > :last-child > :is(.g-dialog-actions, footer):last-child";

export function DialogBody({ children }: { readonly children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = body.current;
    if (!node) return;
    const update = () => {
      // What the keyboard brings into view stops above the held action row, not under it.
      const foot = node.querySelector<HTMLElement>(FOOT);
      node.style.scrollPaddingBottom = foot ? `${foot.offsetHeight}px` : "";
      node.toggleAttribute("data-above", node.scrollTop > 0);
      node.toggleAttribute(
        "data-below",
        node.scrollHeight - node.scrollTop - node.clientHeight > 1,
      );
    };
    // The body's own size and its rows' (a step, an error, a list that grows) move its edges.
    const sizes = new ResizeObserver(update);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(node);
      for (const row of node.children) sizes.observe(row);
    };
    const rows = new MutationObserver(() => {
      watch();
      update();
    });
    watch();
    update();
    rows.observe(node, { childList: true });
    node.addEventListener("scroll", update, { passive: true });
    return () => {
      node.removeEventListener("scroll", update);
      rows.disconnect();
      sizes.disconnect();
    };
  }, []);
  return (
    <div ref={body} className="g-dialog-body">
      {children}
    </div>
  );
}

/** The dialog's close button: a 28px ghost icon button, the same in every dialog. */
export function DialogClose({
  label,
  onClick,
  disabled = false,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="g-button g-button-ghost g-button-icon g-button-28"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <X size={16} aria-hidden="true" />
    </button>
  );
}
