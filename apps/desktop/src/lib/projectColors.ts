/**
 * The colours a project can carry, as stored with the project, each drawn by its Graphite tone
 * (--g-project-*). The stored values are data and must not change. A project's colour shows as a
 * small spot beside its name on its page; the sidebar stays neutral.
 */
export const PROJECT_COLORS = [
  { value: "#8a98a6", tone: "slate", name: "Slate" },
  { value: "#a59e92", tone: "sand", name: "Sand" },
  { value: "#8c9c88", tone: "sage", name: "Sage" },
  { value: "#a88e80", tone: "clay", name: "Clay" },
] as const;

export type ProjectTone = (typeof PROJECT_COLORS)[number]["tone"];

/** The tone a stored colour is drawn in: `null` for none, or for one this build does not know. */
export function projectTone(color: string | null | undefined): ProjectTone | null {
  const stored = color?.toLowerCase();
  return PROJECT_COLORS.find((entry) => entry.value === stored)?.tone ?? null;
}
