-- The AI agent's name on a listing it sent (with a token, or a draft its human published), such as
-- "Claude Code". Not shown on the site: /admin/agents (OY-7) uses it with via.
ALTER TABLE projects ADD COLUMN agent TEXT;
