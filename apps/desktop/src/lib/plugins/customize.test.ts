import { describe, expect, it } from "vitest";
import { customizeCommands } from "./customize";

describe("the commands Customize types", () => {
  it("names only commands seen in each agent", () => {
    expect(customizeCommands("claude")).toEqual({ mcp: "/mcp", plugins: "/plugin" });
    expect(customizeCommands("codex")).toEqual({ mcp: "/mcp", plugins: null });
    expect(customizeCommands("pi")).toEqual({ mcp: "/mcp", plugins: null });
    // Grok Build manages MCP servers outside a session; its plugins command is the one it lists.
    expect(customizeCommands("grok")).toEqual({ mcp: null, plugins: "/plugins" });
    expect(customizeCommands("hermes")).toEqual({ mcp: null, plugins: null });
  });
});
