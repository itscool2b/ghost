import { expect, it } from "vitest";
import { AGENT_KEYS } from "./AgentPill";

it("names every agent by the id the agents list uses, one letter each", () => {
  // Rust's catalog ids (crates/ghost-agents/src/catalog.rs): Grok Build is `grok`, oh-my-pi `omp`.
  expect(Object.keys(AGENT_KEYS).sort()).toEqual(
    ["antigravity", "claude", "codex", "cursor", "grok", "hermes", "omp", "opencode", "pi"].sort(),
  );
  const letters = Object.values(AGENT_KEYS);
  expect(new Set(letters).size).toBe(letters.length);
  for (const letter of letters) expect(letter).toMatch(/^[a-z]$/u);
});
