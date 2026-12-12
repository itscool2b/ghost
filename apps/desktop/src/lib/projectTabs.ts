/**
 * The tabs of a project's page (components/project/ProjectPanel.tsx), which the sidebar's menu,
 * the chat header, the composer and the palette open it on.
 */
export type ProjectTab = "Overview" | "Chats" | "Variables" | "Settings";

export const PROJECT_TABS: readonly ProjectTab[] = ["Overview", "Chats", "Variables", "Settings"];
