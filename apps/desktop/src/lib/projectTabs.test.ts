import { describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "../bindings";
import { projectMenuItems } from "./projectTabs";

const project = { id: "project-ghost", name: "ghost" } as ProjectSummary;

describe("projectMenuItems", () => {
  it("lists the page, its variables, Software Factory, settings and removal, in that order", () => {
    const open = vi.fn();
    const factory = vi.fn();
    const remove = vi.fn();
    const items = projectMenuItems({ project, archived: false, open, factory, remove });
    expect(items.map((item) => item.testId ?? (item.separator ? "line" : item.label))).toEqual([
      "project-menu-open",
      "project-menu-variables",
      "project-menu-factory",
      "project-menu-settings",
      "line",
      "project-menu-remove",
    ]);
    expect(items.map((item) => item.label)).toEqual([
      "Open project",
      "Variables and secrets",
      "Software Factory",
      "Project settings",
      "remove",
      "Remove project…",
    ]);
    expect(items.filter((item) => item.danger).map((item) => item.testId)).toEqual([
      "project-menu-remove",
    ]);
    for (const item of items) item.onSelect?.();
    expect(open.mock.calls).toEqual([[], ["Variables"], ["Settings"]]);
    expect(factory).toHaveBeenCalledWith(project);
    expect(remove).toHaveBeenCalledWith(project);
  });

  it("offers only the page and its settings for an archived project", () => {
    const items = projectMenuItems({
      project,
      archived: true,
      open: vi.fn(),
      factory: vi.fn(),
      remove: vi.fn(),
    });
    expect(items.map((item) => item.label)).toEqual(["Open project", "Project settings"]);
  });

  it("leaves Software Factory out while the experiment is off", () => {
    const items = projectMenuItems({ project, archived: false, open: vi.fn(), remove: vi.fn() });
    expect(items.some((item) => item.label === "Software Factory")).toBe(false);
    expect(items).toHaveLength(5);
  });

  it("offers nothing where the workspace is not read", () => {
    expect(projectMenuItems({ project: null, archived: false, open: null })).toEqual([]);
  });
});
