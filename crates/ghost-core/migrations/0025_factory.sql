-- Software Factory (December 2026) and prompts Ghost sends itself.
--
-- Who queued a prompt: NULL for the person; 'project' for a Software Factory event, 'continuation'
-- for the short message that carries a turn on after a usage limit (ghost_protocol::PromptOrigin).
-- A queued prompt keeps it across a restart, so Ghost's own text is never shown as the person's.
ALTER TABLE queued_prompts ADD COLUMN origin TEXT;
-- How each worker was routed: the kind of work, the agent, model and thinking level it runs on,
-- and why ('rule': the person's rule for the kind; 'coordinator': the coordinator named them;
-- 'auto': the router; 'fallback': nothing else applied), with a line saying what happened.
ALTER TABLE coordinator_workers ADD COLUMN kind TEXT;
ALTER TABLE coordinator_workers ADD COLUMN agent TEXT;
ALTER TABLE coordinator_workers ADD COLUMN model TEXT;
ALTER TABLE coordinator_workers ADD COLUMN effort TEXT;
ALTER TABLE coordinator_workers ADD COLUMN route_source TEXT;
ALTER TABLE coordinator_workers ADD COLUMN route_note TEXT;
-- The project's router mode (NULL: the one in Settings) and the last task the person gave it.
ALTER TABLE coordinator_projects ADD COLUMN mode TEXT;
ALTER TABLE coordinator_projects ADD COLUMN last_task TEXT;
ALTER TABLE coordinator_projects ADD COLUMN last_task_at INTEGER;
-- What the coordinator itself runs on and why, as for a worker (its kind is always the
-- coordinator). A new coordinator replaces the last one's.
ALTER TABLE coordinator_projects ADD COLUMN route_agent TEXT;
ALTER TABLE coordinator_projects ADD COLUMN route_model TEXT;
ALTER TABLE coordinator_projects ADD COLUMN route_effort TEXT;
ALTER TABLE coordinator_projects ADD COLUMN route_source TEXT;
ALTER TABLE coordinator_projects ADD COLUMN route_note TEXT;
