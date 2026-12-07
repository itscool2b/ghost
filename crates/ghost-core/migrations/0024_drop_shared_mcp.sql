-- Shared MCP servers were removed (owner, 6 December 2026: "no shared servers or per project").
-- An agent's MCP servers are its own, changed in its own program from Customize. Their tables go,
-- and with them any sign-in a shared server kept on this device.
DROP TABLE IF EXISTS shared_mcp_revisions;
DROP TABLE IF EXISTS shared_mcp_heads;
DROP TABLE IF EXISTS shared_mcp;
DROP TABLE IF EXISTS shared_mcp_settings;
