import { describe, expect, it } from "vitest";
import { envRoom, looksSecret, nameProblem, parseDotenv } from "./projectEnv";

describe("pasted .env text", () => {
  it("reads names and values as dotenv does", () => {
    const text = [
      "# a comment",
      "",
      "DATABASE_URL=postgres://localhost/app",
      "export NODE_ENV=development",
      'QUOTED="two\\nlines # kept"',
      "SINGLE='as $is'",
      "SPACED = padded   # cut",
      "EMPTY=",
      "not a variable",
      "DATABASE_URL=postgres://localhost/second",
    ].join("\n");
    const parsed = parseDotenv(text);
    expect(parsed.entries).toEqual([
      { name: "NODE_ENV", value: "development" },
      { name: "QUOTED", value: "two\nlines # kept" },
      { name: "SINGLE", value: "as $is" },
      { name: "SPACED", value: "padded" },
      { name: "EMPTY", value: "" },
      { name: "DATABASE_URL", value: "postgres://localhost/second" },
    ]);
    expect(parsed.skipped).toEqual([9]);
  });

  it("lets a double-quoted value run over lines, and skips one never closed", () => {
    expect(parseDotenv('KEY="line one\nline two"\nNEXT=1').entries).toEqual([
      { name: "KEY", value: "line one\nline two" },
      { name: "NEXT", value: "1" },
    ]);
    expect(parseDotenv('KEY="never closed').skipped).toEqual([1]);
  });

  it("takes Windows line endings", () => {
    expect(parseDotenv("A=1\r\nB=2\r\n").entries).toEqual([
      { name: "A", value: "1" },
      { name: "B", value: "2" },
    ]);
  });
});

describe("names", () => {
  it("guesses secrets from their words", () => {
    expect(looksSecret("STRIPE_SECRET_KEY")).toBe(true);
    expect(looksSecret("github_token")).toBe(true);
    expect(looksSecret("DB_PASSWORD")).toBe(true);
    expect(looksSecret("DATABASE_URL")).toBe(false);
  });

  it("says what is wrong with a name's shape", () => {
    expect(nameProblem("")).toBeNull();
    expect(nameProblem("API_KEY")).toBeNull();
    expect(nameProblem("1KEY")).toMatch(/begins with a letter/);
    expect(nameProblem("MY-KEY")).toMatch(/letters, digits and underscores/);
    expect(nameProblem("A".repeat(129))).toMatch(/128/);
  });

  it("says the limit only once it is near", () => {
    expect(envRoom(3, 48)).toBeNull();
    expect(envRoom(40, 48)).toBe("Room for 8 more: a project holds up to 48 variables.");
    expect(envRoom(47, 48)).toBe("Room for 1 more: a project holds up to 48 variables.");
    expect(envRoom(48, 48)).toBe(
      "Full: a project holds up to 48 variables. Delete one to add another.",
    );
  });
});
