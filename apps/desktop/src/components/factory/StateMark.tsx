import { PixelLoader, StatusDot } from "@ghost/ui/graphite";
import type { chatState } from "../../lib/factory";

type Tone = ReturnType<typeof chatState>["tone"];

/** What a chat is doing, as a mark: the working loader, a dot that wants the person, or none. */
export function StateMark({ tone, label }: { readonly tone: Tone; readonly label: string }) {
  if (tone === "work") return <PixelLoader size={12} tempo="tool" label={label} />;
  if (tone === "you") return <StatusDot tone="volt" label={label} />;
  if (tone === "bad") return <StatusDot tone="red" label={label} />;
  return null;
}
