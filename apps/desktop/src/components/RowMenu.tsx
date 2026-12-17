import { ArrowUpRight, ChevronDown, Ellipsis, type LucideIcon } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import "./row-menu.css";

/** One entry of a row's menu: an action, a page that opens outside, or the one divider. */
export interface RowMenuItem {
  readonly label: string;
  readonly icon?: LucideIcon;
  readonly href?: string;
  readonly onSelect?: () => void;
  readonly separator?: boolean;
  /** Shown, in its place, but not chosen: the row says why elsewhere. */
  readonly disabled?: boolean;
  /** An action that removes or ends something, in the red. */
  readonly danger?: boolean;
  /** Names the entry for the checks. */
  readonly testId?: string;
}

/** Opens a row's menu from elsewhere: a right-click on the row it belongs to. */
export interface RowMenuHandle {
  open(): void;
}

/**
 * A row's menu: one action stays on the row, the rest are here, plain
 * rows and at most one divider. It owns the keyboard while open: arrows move, Home and End jump,
 * Escape and Tab close and return focus. It opens in the page's landmark, or inside the dialog
 * the row is in, so it stands over the dialog's own layer.
 */
export function RowMenu({
  label,
  variant = "more",
  items,
  disabled = false,
  size = 28,
  className,
  testId,
  handle,
}: {
  readonly label: string;
  /** Dropdowns sit beside the name and open across their parent row. */
  readonly variant?: "more" | "dropdown";
  readonly items: readonly RowMenuItem[];
  readonly disabled?: boolean;
  /** The trigger's height: 28px in a dialog's or a pane's row, 24px in a sidebar heading. */
  readonly size?: 24 | 28;
  /** Positions the trigger in the row. */
  readonly className?: string;
  readonly testId?: string;
  readonly handle?: Ref<RowMenuHandle>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const close = (focus = true) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    let anchor: DOMRect | undefined;
    // The browser's controls can change the viewport height on click. Keep the
    // menu anchored to its button, without moving focus back to the first item.
    const position = () => {
      const height = menu.current?.offsetHeight ?? 0;
      const width = menu.current?.offsetWidth ?? 0;
      // A minimized webview can briefly have no room for the menu at all.
      if (window.innerHeight < height || window.innerWidth < width) return;
      const box = trigger.current?.getBoundingClientRect();
      if (!box?.width || box.bottom <= 0 || box.top >= window.innerHeight) {
        setOpen(false);
        return;
      }
      anchor = box;
      const below = box.bottom + 4 + height <= window.innerHeight - 8;
      // Align right unless that would leave the dialog the trigger is in.
      const edge = trigger.current?.closest("dialog")?.getBoundingClientRect().left ?? 0;
      const row =
        variant === "dropdown" ? trigger.current?.parentElement?.getBoundingClientRect() : null;
      const fromLeft = !!row || box.right - width < edge + 8;
      setPlace({
        top: below ? box.bottom + 4 : Math.max(8, box.top - 4 - height),
        width: row?.width,
        ...(fromLeft
          ? { left: Math.max(8, row?.left ?? box.left) }
          : { right: Math.max(8, window.innerWidth - box.right) }),
        transformOrigin: `${below ? "top" : "bottom"} ${fromLeft ? "left" : "right"}`,
      });
    };
    // A scroll that brought the button into view can arrive after the click.
    // Dismiss only when scrolling actually moved the button since we placed the menu.
    const dismiss = (event: Event) => {
      const button = trigger.current;
      if (!button || !(event.target instanceof Node) || !event.target.contains(button)) return;
      const box = button.getBoundingClientRect();
      if (anchor && (box.top !== anchor.top || box.left !== anchor.left)) setOpen(false);
    };
    position();
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open, variant]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) close(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  });
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  useImperativeHandle(handle, () => ({
    open: () => {
      if (!disabled) setOpen(true);
    },
  }));
  const move = (event: KeyboardEvent) => {
    const entries = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => entries[(index + entries.length) % entries.length]?.focus();
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(entries.length - 1);
    else if (event.key === "Escape") close();
    // Tab leaves from the trigger, so focus continues to the next row instead of the page's end.
    else if (event.key === "Tab") close();
    else return;
    if (event.key !== "Tab") event.preventDefault();
    event.stopPropagation();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`g-button g-button-ghost g-button-icon g-button-${size} row-menu-trigger${className ? ` ${className}` : ""}`}
        aria-label={label}
        title={variant === "dropdown" ? label : undefined}
        data-testid={testId}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {variant === "dropdown" ? (
          <ChevronDown size={14} aria-hidden="true" />
        ) : (
          <Ellipsis size={size === 24 ? 14 : 16} aria-hidden="true" />
        )}
      </button>
      {open
        ? createPortal(
            <div
              ref={menu}
              role="menu"
              aria-label={label}
              className={`g-root g-menu row-menu${variant === "dropdown" ? " row-menu-dropdown" : ""}`}
              style={place}
              onKeyDown={move}
            >
              {items.map((item) =>
                item.separator ? (
                  <hr key={`${item.label}-separator`} className="g-menu-separator" />
                ) : item.href ? (
                  <a
                    key={item.label}
                    role="menuitem"
                    tabIndex={-1}
                    className="g-menu-item"
                    data-testid={item.testId}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => close()}
                  >
                    {item.icon ? <item.icon size={16} aria-hidden="true" /> : null}
                    {item.label}
                    <ArrowUpRight className="row-menu-out" size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={item.danger ? "g-menu-item g-menu-item-danger" : "g-menu-item"}
                    data-testid={item.testId}
                    aria-disabled={item.disabled || undefined}
                    onClick={() => {
                      if (item.disabled) return;
                      close();
                      item.onSelect?.();
                    }}
                  >
                    {item.icon ? <item.icon size={16} aria-hidden="true" /> : null}
                    {item.label}
                  </button>
                ),
              )}
            </div>,
            // Into the dialog the row is in (a modal dialog is drawn over everything else), or the
            // page's landmark, so the menu belongs to it; fixed, so the list cannot clip it.
            trigger.current?.closest("dialog") ?? trigger.current?.closest("main") ?? document.body,
          )
        : null}
    </>
  );
}
