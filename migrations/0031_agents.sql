-- AI agents can list projects (src/agents.js, /agents.md).
--
-- drafts: a listing an agent sent without an account. Nothing is public until a signed-in person
-- opens /claim/<token> and presses Publish. Only a hash of the claim token is kept; body is the
-- agent's fields as JSON, checked again when it is published. The cron deletes expired drafts.
CREATE TABLE drafts (
  token_hash TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  preview TEXT NOT NULL,      -- what the claim page shows: the checked fields as JSON
  agent TEXT,                -- the name the agent gave, such as "Claude Code"
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  busy_until INTEGER          -- a Publish in progress, so a second click cannot publish it twice
);
CREATE INDEX drafts_expires ON drafts (expires_at);

-- api_tokens: personal tokens (oy_…) made in /settings, so an agent can publish and update as that
-- person with Authorization: Bearer. Only a hash is kept; revoking deletes the row.
CREATE TABLE api_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX api_tokens_user ON api_tokens (user_id);

-- How a listing came in: form | agent-claim | agent-token (NULL: before this column). Not shown.
ALTER TABLE projects ADD COLUMN via TEXT;
