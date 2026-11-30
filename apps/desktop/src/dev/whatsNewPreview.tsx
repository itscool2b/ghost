/**
 * What's new over a preview (`&whats-new=<case>`, on any `?preview=`), from the changelog this
 * build carries and an invented record of what was seen. Nothing is read from or written to a data
 * folder: `document.body.dataset.whatsNewCalls` lists what the card asked to record.
 *
 * - `update` (the default): an update from 0.16.1 that brought the three newest changes.
 * - `one`: an update that brought one change.
 * - `skipped`: several versions skipped in one go, more changes than the card lists.
 * - `first`: an update from a version before the card, which kept no record.
 * - `none`: nothing new since the record, so no card.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { WhatsNewStatus } from "../bindings";
import { WhatsNewCard } from "../components/whatsNew/WhatsNew";
import { loadWhatsNew, markSeen, type WhatsNew, type WhatsNewApi } from "../lib/whatsNew";
import built from "../lib/whatsNewData";

const CURRENT = "0.17.0";

/** What the record says for `kind`: everything but the newest `fresh` changes, or none. */
function status(kind: string): WhatsNewStatus {
  if (kind === "first") return { current: CURRENT, seen: null };
  const fresh = { one: 1, skipped: 20, none: 0 }[kind] ?? 3;
  const newest = new Set(built.changes.slice(0, fresh).map((change) => change.pull));
  return {
    current: CURRENT,
    seen: {
      version: kind === "skipped" ? "0.12.0" : "0.16.1",
      changes: built.known.filter((pull) => !newest.has(pull)),
    },
  };
}

export function mountWhatsNewPreview(kind: string): void {
  const calls: string[] = [];
  const api: WhatsNewApi = {
    status: async () => status(kind),
    seen: async (changes) => {
      calls.push(`seen:${changes.length}`);
      document.body.dataset.whatsNewCalls = calls.join(",");
      return null;
    },
  };
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  void loadWhatsNew(true, api).then((found) => {
    document.body.dataset.whatsNewLoaded = found ? "card" : "none";
    if (found) root.render(<Host found={found} api={api} />);
  });
}

function Host({ found, api }: { readonly found: WhatsNew; readonly api: WhatsNewApi }) {
  const [open, setOpen] = useState(true);
  return open ? (
    <WhatsNewCard
      found={found}
      onClose={() => {
        setOpen(false);
        void markSeen(api);
      }}
    />
  ) : null;
}
