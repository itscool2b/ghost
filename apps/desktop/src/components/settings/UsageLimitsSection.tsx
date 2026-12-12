import { DEFAULT_GENERAL } from "../../lib/setup";
import type { Preferences } from "./preferences";
import { Card, Row, Section, Switch } from "./SettingsRow";

/**
 * Settings > Agents, under the agents: what happens when an account reaches its usage limit. Off
 * by default, since a second account may be a work account: the chat waits at its limit card for
 * the person to choose. On, Ghost moves the chat to the added account with the most room, as the
 * card's filled answer would, says so in a quiet line, and stops at the card when no account has
 * room or only the chat's model ran out (docs/agent-accounts.md).
 */
export function UsageLimitsSection({ prefs }: { readonly prefs: Preferences }) {
  const general = prefs.shown?.general ?? DEFAULT_GENERAL;
  return (
    <Section title="Usage limits">
      <Card>
        <Row
          title="Continue on another account"
          detail="When an account reaches its usage limit, the chat carries on on the account with the most room and says so. Off, the chat waits for you to choose."
        >
          <Switch
            label="Continue on another account"
            testId="settings-continue-on-another-account"
            checked={general.continue_on_another_account}
            disabled={!prefs.saved}
            onChange={(enabled) => prefs.change({ type: "continue_on_another_account", enabled })}
          />
        </Row>
      </Card>
    </Section>
  );
}
