import { Bell } from "lucide-react";
import {
  type FocusEvent,
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Popover } from "./Popover";

/** One notice in the panel: a list item (a toast's row, an agent's update, the repair notice). */
export interface NoticeItem {
  readonly key: string;
  /** A failure or a warning keeps the bell marked until it is settled; other notices are news. */
  readonly level?: "warning" | "error";
  /** A row that only acts on the others (Update all): never news, never counted. */
  readonly quiet?: boolean;
  /**
   * Called when the panel closes after showing this notice: news that has been read and needs
   * nothing more (an update that finished) goes then.
   */
  readonly settles?: () => void;
  readonly node: ReactNode;
}

/** What the bell's dot says: a failure, a warning, news not yet looked at, or nothing. */
export type BellAttention = "error" | "warning" | "new" | null;

export function bellAttention(
  items: readonly NoticeItem[],
  seen: ReadonlySet<string>,
): BellAttention {
  const counted = items.filter((item) => !item.quiet);
  if (counted.some((item) => item.level === "error")) return "error";
  if (counted.some((item) => item.level === "warning")) return "warning";
  if (counted.some((item) => !seen.has(item.key))) return "new";
  return null;
}

/**
 * The number on the bell: the notices that fail or warn while one does, else the ones not yet seen.
 * Nothing while there is nothing to look at.
 */
export function bellCount(
  items: readonly NoticeItem[],
  seen: ReadonlySet<string>,
  attention: BellAttention,
): string | null {
  if (attention === null) return null;
  const counted = items.filter((item) => !item.quiet);
  const count =
    attention === "new"
      ? counted.filter((item) => !seen.has(item.key)).length
      : counted.filter((item) => item.level === attention).length;
  return count > 9 ? "9+" : String(count);
}

const ATTENTION_WORD: Record<Exclude<BellAttention, null>, string> = {
  error: "one needs attention",
  warning: "one needs attention",
  new: "new",
};

/** What the keyboard can land on in a row. */
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The window's notifications, behind a bell at the foot of the sidebar beside Settings (owner,
 * 7 November 2026, of the toasts that floated over the pane: "the notifications thing still
 * sucks"). Agents' new releases and updates, startup notices, the database repair notice and
 * agents' memory edits wait here with their actions, each until its X or until it no longer
 * applies. While something is new the bell lights up with a count on its shoulder and swings once
 * as each notice arrives (owner, 27 November 2026: notifications such as agents' updates "should
 * be more obvious"); the count turns amber or red while one needs attention. Only what cannot wait
 * also shows over the pane (`Banners`). Opening the panel counts its notices as seen.
 *
 * A row can leave while the keyboard is on it (an update that finished, a dismissed notice): focus
 * then moves to the row that took its place, or to the panel's title, never out of the panel.
 */
export function Notifications({ items }: { readonly items: readonly NoticeItem[] }) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  // While the panel is open, whatever arrives is seen as it arrives.
  const keys = items.map((item) => item.key).join("\n");
  useEffect(() => {
    if (!open || keys === "") return;
    setSeen((current) => {
      const next = new Set(current);
      for (const key of keys.split("\n")) next.add(key);
      return next.size === current.size ? current : next;
    });
  }, [open, keys]);
  const counted = items.filter((item) => !item.quiet);
  const attention = bellAttention(items, seen);
  const fresh = counted.filter((item) => !seen.has(item.key)).length;
  const count = bellCount(items, seen, attention);
  // Each arrival swings the bell once: the icon is drawn anew, which restarts its animation.
  const [rings, setRings] = useState(0);
  const before = useRef(fresh);
  useEffect(() => {
    if (fresh > before.current && !open) setRings((value) => value + 1);
    before.current = fresh;
  }, [fresh, open]);

  // Closing the panel puts away the news it showed that needs nothing more.
  const latestItems = useRef(items);
  latestItems.current = items;
  const latestSeen = useRef(seen);
  latestSeen.current = seen;
  const openChanged = (next: boolean) => {
    setOpen(next);
    if (next) return;
    for (const item of latestItems.current)
      if (item.settles && latestSeen.current.has(item.key)) item.settles();
  };

  // The row the keyboard is on, so focus has somewhere to go when it leaves.
  const list = useRef<HTMLUListElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const focused = useRef<{ key: string; index: number } | null>(null);
  const onFocus = (event: FocusEvent<HTMLUListElement>) => {
    const rows = [...(list.current?.children ?? [])];
    const index = rows.findIndex((row) => row.contains(event.target));
    const item = index >= 0 ? items[index] : undefined;
    focused.current = item ? { key: item.key, index } : null;
  };
  const onBlur = (event: FocusEvent<HTMLUListElement>) => {
    // Focus that went somewhere else on purpose; a row taken away moves it to nowhere.
    if (event.relatedTarget instanceof Node && !list.current?.contains(event.relatedTarget))
      focused.current = null;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the notices' keys are the cue.
  useLayoutEffect(() => {
    const last = focused.current;
    if (last === null) return;
    const index = items.findIndex((item) => item.key === last.key);
    if (index >= 0) {
      focused.current = { key: last.key, index };
      return;
    }
    focused.current = null;
    if (!open) return;
    const active = document.activeElement;
    const panel = title.current?.parentElement;
    if (active && active !== document.body && panel?.contains(active)) return;
    const rows = [...(list.current?.children ?? [])] as HTMLElement[];
    const next = rows[Math.min(last.index, rows.length - 1)];
    (next?.querySelector<HTMLElement>(FOCUSABLE) ?? title.current)?.focus();
  }, [keys, open]);

  const label =
    counted.length === 0
      ? "Notifications, none"
      : `Notifications, ${counted.length}${
          attention === "error" || attention === "warning"
            ? `, ${ATTENTION_WORD[attention]}`
            : fresh > 0
              ? `, ${fresh} new`
              : ""
        }`;
  return (
    <Popover
      className="chat-inbox"
      label="Notifications"
      triggerLabel={label}
      tip="Notifications"
      onOpenChange={openChanged}
      trigger={
        <span
          className="chat-inbox-bell"
          data-testid="notifications-bell"
          data-tour="notifications"
          data-attention={attention ?? undefined}
        >
          <Bell key={rings} size={16} aria-hidden="true" data-ring={rings > 0 ? "" : undefined} />
          {count !== null ? (
            <span className="chat-inbox-count" aria-hidden="true">
              {count}
            </span>
          ) : null}
        </span>
      }
    >
      <h2 className="chat-inbox-title" ref={title} tabIndex={-1}>
        Notifications
      </h2>
      {items.length > 0 ? (
        <ul
          className="chat-inbox-list"
          data-testid="notifications"
          ref={list}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          {items.map((item) => (
            <Fragment key={item.key}>{item.node}</Fragment>
          ))}
        </ul>
      ) : (
        <p className="chat-inbox-empty">No notifications.</p>
      )}
    </Popover>
  );
}
