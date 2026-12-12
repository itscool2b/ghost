import { describe, expect, it } from "vitest";
import { projectEvent, queuedWords, sentPrompt } from "./projectEvent";

describe("projectEvent", () => {
  it("reads the title and what was sent after it", () => {
    expect(
      projectEvent(
        '[auracode project event] Worker report\n\nWorker "api" finished a turn.\n\nDone.',
      ),
    ).toEqual({ title: "Worker report", body: 'Worker "api" finished a turn.\n\nDone.' });
    expect(projectEvent("[auracode project event] Routine: Watch pull requests")).toEqual({
      title: "Routine: Watch pull requests",
      body: "",
    });
  });

  it("leaves the person's own messages alone, also ones that mention the marker", () => {
    for (const text of [
      "What does [auracode project event] mean?",
      " [auracode project event] Worker report",
      "[auracode project event]",
      "[auracode project event] \nbody",
      "",
    ]) {
      expect(projectEvent(text)).toBeNull();
    }
  });
});

describe("sentPrompt", () => {
  const marked = "[auracode project event] New task\n\nBuild the billing page.";

  it("trusts the origin a turn names: typed text with the marker stays the person's", () => {
    expect(sentPrompt(marked, "person")).toEqual({ kind: "person" });
    expect(sentPrompt(marked, "project")).toEqual({
      kind: "event",
      event: { title: "New task", body: "Build the billing page." },
    });
    expect(sentPrompt("Carry on.", "continuation")).toEqual({ kind: "continuation" });
    expect(sentPrompt("no marker", "project")).toEqual({
      kind: "event",
      event: { title: "Software Factory", body: "no marker" },
    });
  });

  it("reads the marker for a turn from before origins", () => {
    expect(sentPrompt(marked, null).kind).toBe("event");
    expect(sentPrompt("hello", undefined)).toEqual({ kind: "person" });
  });
});

describe("queuedWords", () => {
  it("lists what Ghost queued by what it is, and the person's own by what they wrote", () => {
    expect(queuedWords("Your usage limit stopped the last turn.", "continuation")).toBe(
      "Carry on after the usage limit",
    );
    expect(queuedWords("[auracode project event] Worker report\n\nDone.", "project")).toBe(
      "Software Factory: Worker report",
    );
    expect(queuedWords("anything", "project")).toBe("Software Factory");
    expect(queuedWords("[auracode project event] Worker report", null)).toBeNull();
    expect(queuedWords("my words", "person")).toBeNull();
  });
});
