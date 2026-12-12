import { describe, expect, it } from "vitest";
import { commandMatches, type PaletteCommand } from "./CommandPalette";

const command = (title: string, detail: string, searchOnly = false): PaletteCommand => ({
  id: title,
  title,
  detail,
  searchOnly,
  run: () => {},
});

describe("commandMatches", () => {
  it("finds a command by its title or detail, ignoring case", () => {
    const variables = command(
      "Project variables and secrets",
      "billing: .env values, API keys and tokens",
    );
    expect(commandMatches(variables, "")).toBe(true);
    expect(commandMatches(variables, "SECRET")).toBe(true);
    expect(commandMatches(variables, "env")).toBe(true);
    expect(commandMatches(variables, "key")).toBe(true);
    expect(commandMatches(variables, "deploy")).toBe(false);
  });

  it("keeps a search-only command out of the empty palette", () => {
    const other = command("Variables: site", ".env values, secrets, API keys and tokens", true);
    expect(commandMatches(other, "")).toBe(false);
    expect(commandMatches(other, "   ")).toBe(false);
    expect(commandMatches(other, "token")).toBe(true);
    expect(commandMatches(other, "site")).toBe(true);
    expect(commandMatches(other, "billing")).toBe(false);
  });
});
