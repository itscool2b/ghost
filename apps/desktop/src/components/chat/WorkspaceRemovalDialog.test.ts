import { expect, it } from "vitest";
import { removalTitle, savedChats } from "./WorkspaceRemovalDialog";

it("counts saved chats in words", () => {
  expect(savedChats(0)).toBe("no saved chats");
  expect(savedChats(1)).toBe("1 saved chat");
  expect(savedChats(12)).toBe("12 saved chats");
});

it("titles the dialog with the question it asks", () => {
  const project = { kind: "project", id: "p" } as const;
  const folder = { kind: "folder", id: "f" } as const;
  // Before the review has loaded, the title says what is being removed.
  expect(removalTitle(project, null)).toBe("Remove project");
  expect(removalTitle(folder, null)).toBe("Remove folder");
  // With it, the question names the thing.
  expect(removalTitle(project, { action: "remove", name: "Orbit" })).toBe("Remove Orbit?");
  expect(removalTitle(null, { action: "restore", name: "Orbit" })).toBe("Restore Orbit?");
  expect(removalTitle(null, null)).toBe("Removed projects and folders");
});
