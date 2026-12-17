import { Factory, FolderOpen, KeyRound, Settings, Trash2 } from "lucide-react";
import type { ProjectSummary } from "../bindings";
import type { RowMenuItem } from "../components/RowMenu";

/**
 * The tabs of a project's page (components/project/ProjectPanel.tsx), which the sidebar's menu,
 * the chat header, the composer and the palette open it on.
 */
export type ProjectTab = "Overview" | "Chats" | "Variables" | "Settings";

export const PROJECT_TABS: readonly ProjectTab[] = ["Overview", "Chats", "Variables", "Settings"];

/**
 * A project heading's menu in the sidebar, in its order: Open project, Variables and secrets,
 * Software Factory (while the experiment is on), Project settings, then Remove project after a
 * line. An archived project offers only its page and its settings; a heading whose workspace is
 * not read offers nothing.
 */
export function projectMenuItems({
  project,
  archived,
  open,
  factory,
  remove,
}: {
  readonly project: ProjectSummary | null;
  readonly archived: boolean;
  /** Opens the project's page on a tab; `null` where it has none. */
  readonly open: ((tab?: ProjectTab) => void) | null;
  /** Software Factory for the project; absent while the experiment is off. */
  readonly factory?: (project: ProjectSummary) => void;
  readonly remove?: (project: ProjectSummary) => void;
}): RowMenuItem[] {
  const items: RowMenuItem[] = [];
  if (open) {
    items.push({
      label: "Open project",
      icon: FolderOpen,
      testId: "project-menu-open",
      onSelect: () => open(),
    });
    if (!archived)
      items.push({
        label: "Variables and secrets",
        icon: KeyRound,
        testId: "project-menu-variables",
        onSelect: () => open("Variables"),
      });
  }
  if (!archived && factory && project)
    items.push({
      label: "Software Factory",
      icon: Factory,
      testId: "project-menu-factory",
      onSelect: () => factory(project),
    });
  if (open)
    items.push({
      label: "Project settings",
      icon: Settings,
      testId: "project-menu-settings",
      onSelect: () => open("Settings"),
    });
  if (!archived && project && remove)
    items.push(
      { label: "remove", separator: true },
      {
        label: "Remove project…",
        icon: Trash2,
        testId: "project-menu-remove",
        danger: true,
        onSelect: () => remove(project),
      },
    );
  return items;
}
