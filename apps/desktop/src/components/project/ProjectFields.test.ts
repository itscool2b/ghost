import { expect, it } from "vitest";
import { defaultsNote } from "./ProjectFields";

it("says what new chats in a project start with, in each of the three cases", () => {
  // No agent chosen: nothing about models, which no one was asked about.
  expect(defaultsNote("", false)).toBe("New chats in this project ask which agent to use.");
  expect(defaultsNote("", true)).toBe("New chats in this project ask which agent to use.");
  // The agent has listed its models: the choice above is from that list.
  expect(defaultsNote("Codex", true)).toBe(
    "New chats in this project start with Codex on this model.",
  );
  // It has not: say why there is a box to type in, and that leaving it empty is fine.
  const typed = defaultsNote("Pi", false);
  expect(typed).toContain("Pi lists its models once one of its chats has run.");
  expect(typed).toContain("leave it empty for Pi's default");
});
