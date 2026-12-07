import { describe, expect, it } from "vitest";
import { customizeHint } from "./customize";

describe("what Customize says to type", () => {
  it("names only commands seen in each agent", () => {
    expect(customizeHint("claude")).toBe("Type /mcp for MCP servers or /plugin for plugins.");
    expect(customizeHint("codex")).toBe("Type /mcp for MCP servers.");
    expect(customizeHint("pi")).toBe("Type /mcp for MCP servers.");
    // Grok Build manages MCP servers outside a session; its plugins command is the one it lists.
    expect(customizeHint("grok")).toBe("Type /plugins for plugins.");
    expect(customizeHint("hermes")).toBe("Type / to see what it offers.");
  });
});
