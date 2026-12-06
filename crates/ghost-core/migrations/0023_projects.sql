-- A project's environment (owner, 5 December 2026): the variables and secrets its agents get in
-- their shells and in the agent terminal, set on the project's page. Every value is sealed with
-- AES-GCM under a key kept in the OS keychain, its project and name bound in, so no value can be
-- read from this file and no sealed value fits another row. Device-local and never synced.
CREATE TABLE project_env (
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 -- A secret's value is never shown again and is hidden wherever a chat would show it.
 secret INTEGER NOT NULL CHECK(secret IN (0, 1)),
 nonce BLOB NOT NULL,
 sealed BLOB NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY (project_id, name)
);

-- A project's page adds up its chats' line edits.
CREATE INDEX line_edits_chat ON line_edits(chat_id);
