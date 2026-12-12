import { describe, expect, it } from "vitest";
import { secretShape } from "./secretShapes";

// Every key here is assembled at run time from a prefix and filler: none is a real key, and none
// looks like one to a secret scanner reading the source.
const fill = (count: number, unit = "a1") =>
  unit.repeat(Math.ceil(count / unit.length)).slice(0, count);

describe("keys pasted into the message box", () => {
  it("names each vendor's key by its prefix and length", () => {
    const cases: [string, string][] = [
      [`sk-ant-api03-${fill(93)}`, "ANTHROPIC_API_KEY"],
      [`sk-ant-oat01-${fill(93)}`, "CLAUDE_CODE_OAUTH_TOKEN"],
      [`sk-proj-${fill(120)}`, "OPENAI_API_KEY"],
      [`sk-${fill(48)}`, "OPENAI_API_KEY"],
      [`ghp_${fill(36)}`, "GITHUB_TOKEN"],
      [`github_pat_${fill(82)}`, "GITHUB_TOKEN"],
      [`sk_live_${fill(24)}`, "STRIPE_SECRET_KEY"],
      [`AKIA${fill(16, "Q7")}`, "AWS_ACCESS_KEY_ID"],
      [`xoxb-${"1".repeat(12)}-${fill(24)}`, "SLACK_TOKEN"],
      [`AIza${fill(35)}`, "GOOGLE_API_KEY"],
      [`xai-${fill(80)}`, "XAI_API_KEY"],
      [`hf_${fill(34)}`, "HF_TOKEN"],
    ];
    for (const [key, name] of cases) expect(secretShape(key)?.name, key.slice(0, 12)).toBe(name);
  });

  it("keeps the name a NAME=key line gives, and the key alone as the value", () => {
    const key = `sk-proj-${fill(120)}`;
    expect(secretShape(`export billing_key="${key}"`)).toEqual({
      kind: "an OpenAI API key",
      name: "BILLING_KEY",
      value: key,
    });
  });

  it("never questions ordinary text, a short look-alike or a key inside a sentence", () => {
    for (const text of [
      "",
      "please fix the tests",
      "sk-short",
      `ghp_${fill(10)}`,
      `use sk-proj-${fill(120)} for this`,
      `pk_live_${fill(24)}`,
      `${`sk-proj-${fill(120)}`}\n${`sk-proj-${fill(120)}`}`,
    ])
      expect(secretShape(text), text.slice(0, 16)).toBeNull();
  });
});
