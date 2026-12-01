import type { AgentAuthStatus } from "../bindings";

/**
 * An agent's own status answer as the one thing a sign-in needs to know: signed in, signed out,
 * or `null` when the agent cannot say (no status command, or it failed).
 */
export function signedInFrom(status: AgentAuthStatus): boolean | null {
  switch (status.state) {
    case "credentials_present":
      return true;
    case "sign_in_required":
      return false;
    default:
      return null;
  }
}

/** [`signedInFrom`] for a status still being fetched. A failed fetch is "cannot say". */
export function authSignedIn(status: Promise<AgentAuthStatus>): Promise<boolean | null> {
  return status.then(signedInFrom, () => null);
}
