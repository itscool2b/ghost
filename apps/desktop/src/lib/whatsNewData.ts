import type { WhatsNewData } from "./whatsNew";

/**
 * The changelog as the What's new card reads it: the newest changes with their words, and every
 * change's number. This file is a stand-in: the app's build replaces its contents with the
 * repository's CHANGELOG.md, parsed (scripts/whats-new.mjs), so a build always carries the changes
 * it was built with. Where that does not run (unit tests), there is nothing to show.
 */
const data: WhatsNewData = { changes: [], known: [] };

export default data;
