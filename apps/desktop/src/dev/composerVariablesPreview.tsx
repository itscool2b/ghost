/**
 * The message box of a chat in a project (`?preview=composer-variables`): its "+" adds a variable
 * or secret to the project, and a key pasted into it is offered a place among the project's
 * secrets instead of in the message. `&case=unavailable` has no secure storage, `&case=refused`
 * refuses the save. Nothing is stored and no agent runs: the project's variables live in memory,
 * read through `window.composerFixture`.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { ProjectEnvironment } from "../bindings";
import { Composer } from "../components/chat/Composer";
import type { ComposerTransport } from "../lib/composer";
import type { ProjectEnvApi } from "../lib/projectEnv";

const params = new URLSearchParams(location.search);
const kind = params.get("case");
const values = new Map<string, { value: string; secret: boolean }>([
  ["DATABASE_URL", { value: "postgres://localhost:5432/billing", secret: false }],
]);
const sent: string[] = [];

const read = (): ProjectEnvironment => ({
  project_id: "project-billing",
  entries: [...values]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, entry]) => ({
      name,
      secret: entry.secret,
      value: entry.secret ? null : entry.value,
      unreadable: false,
      updated_at: Date.now(),
    })),
  unavailable:
    kind === "unavailable"
      ? "This computer has no secure storage Ghost can keep account tokens in. Project variables need it to keep their key."
      : null,
  max_entries: 48,
  max_bytes: 48 * 1024,
});

const env: ProjectEnvApi = {
  read: async () => {
    await new Promise((done) => setTimeout(done, 100));
    return read();
  },
  set: async (_project, entries) => {
    await new Promise((done) => setTimeout(done, 150));
    if (kind === "refused") throw new Error("Ghost could not write to secure storage just now.");
    for (const entry of entries)
      values.set(entry.name, { value: entry.value, secret: entry.secret });
    return read();
  },
  remove: async (_project, name) => {
    values.delete(name);
    return read();
  },
};

const unused = async (): Promise<never> => {
  throw new Error("Not used by this fixture");
};
const composer: ComposerTransport = {
  draft: async () => ({ input: { text: "", attachments: [], mentions: [] }, files: [] }),
  saveDraft: async () => {},
  pick: async () => null,
  import: unused,
  paste: unused,
  mentions: async () => [],
  send: unused,
};

declare global {
  interface Window {
    composerFixture?: {
      /** The project's variables: names, whether each is a secret, and the plain values. */
      readonly variables: () => { name: string; secret: boolean; value: string }[];
      readonly sent: () => string[];
    };
  }
}
window.composerFixture = {
  variables: () =>
    [...values].map(([name, entry]) => ({ name, secret: entry.secret, value: entry.value })),
  sent: () => [...sent],
};

export function mountComposerVariablesPreview(container: HTMLElement) {
  createRoot(container).render(
    <StrictMode>
      <main
        className="chat-main"
        style={{ height: "100vh", padding: 24, justifyContent: "flex-end" }}
      >
        <h1 className="sr-only">A chat in billing</h1>
        <div className="chat-compose-slot" style={{ marginTop: "auto" }}>
          <Composer
            chatId="composer-variables"
            contextApi={composer}
            commands={[]}
            status="ready"
            error={null}
            variables={{ projectId: "project-billing", projectName: "billing", api: env }}
            onSend={async (text) => {
              sent.push(text);
              return true;
            }}
            onStop={() => {}}
            onForceStop={() => {}}
          />
        </div>
      </main>
    </StrictMode>,
  );
}
