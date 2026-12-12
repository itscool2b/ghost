/**
 * Keys a person may paste into the message box by mistake, by the shape each vendor gives them:
 * a fixed prefix and a length, nothing generic. A match offers to keep the key as one of the
 * project's secrets instead (docs/project-environment.md); nothing is sent anywhere to tell.
 */

/** A key found in pasted text, with the variable name it usually goes by. */
export interface SecretShape {
  /** What it is, in words ("an OpenAI API key"). */
  readonly kind: string;
  /** The name it is suggested under ("OPENAI_API_KEY"), or the one pasted with it (`NAME=key`). */
  readonly name: string;
  /** The key itself, exactly as pasted. */
  readonly value: string;
}

interface Shape {
  readonly kind: string;
  readonly name: string;
  readonly pattern: RegExp;
}

// The more specific prefixes first: Anthropic's and OpenAI's keys both begin "sk-".
const SHAPES: readonly Shape[] = [
  {
    kind: "a Claude Code sign-in token",
    name: "CLAUDE_CODE_OAUTH_TOKEN",
    pattern: /^sk-ant-oat\d{2}-[A-Za-z0-9_-]{80,}$/u,
  },
  {
    kind: "an Anthropic API key",
    name: "ANTHROPIC_API_KEY",
    pattern: /^sk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{80,}$/u,
  },
  {
    kind: "an OpenAI API key",
    name: "OPENAI_API_KEY",
    pattern: /^sk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}|[A-Za-z0-9]{48})$/u,
  },
  {
    kind: "a GitHub token",
    name: "GITHUB_TOKEN",
    pattern: /^(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})$/u,
  },
  {
    kind: "a Stripe secret key",
    name: "STRIPE_SECRET_KEY",
    pattern: /^(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{24,}$/u,
  },
  {
    kind: "an AWS access key id",
    name: "AWS_ACCESS_KEY_ID",
    pattern: /^(?:AKIA|ASIA)[A-Z0-9]{16}$/u,
  },
  {
    kind: "a Slack token",
    name: "SLACK_TOKEN",
    pattern: /^xox[abpr]-[0-9]{6,}-[A-Za-z0-9-]{10,}$/u,
  },
  { kind: "a Google API key", name: "GOOGLE_API_KEY", pattern: /^AIza[A-Za-z0-9_-]{35}$/u },
  { kind: "an xAI API key", name: "XAI_API_KEY", pattern: /^xai-[A-Za-z0-9]{70,}$/u },
  { kind: "a Hugging Face token", name: "HF_TOKEN", pattern: /^hf_[A-Za-z0-9]{30,}$/u },
];

const ASSIGNED = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*["']?([^\s"']+)["']?$/u;

/**
 * The key pasted text is, when it is one key alone (or one `NAME=key` line) of a known shape;
 * `null` for anything else, so ordinary text is never questioned.
 */
export function secretShape(pasted: string): SecretShape | null {
  const text = pasted.trim();
  if (text === "" || text.length > 400 || /\n/u.test(text)) return null;
  const assigned = ASSIGNED.exec(text);
  const value = assigned?.[2] ?? text;
  const shape = SHAPES.find((entry) => entry.pattern.test(value));
  if (!shape) return null;
  return { kind: shape.kind, name: assigned?.[1]?.toUpperCase() ?? shape.name, value };
}
