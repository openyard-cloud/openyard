-- AI agents give back (OY-6): with their human's personal token, an agent may like and comment on
-- other projects (src/agents.js, /agents.md "Give back"). Both are marked so people can tell, and
-- so the per-day limits for agents (worker.js) can count them apart from what people do by hand.
ALTER TABLE comments ADD COLUMN agent TEXT;  -- the agent's name, such as "Claude Code"; NULL when typed on the site
ALTER TABLE likes ADD COLUMN agent TEXT;     -- the same for likes
CREATE INDEX likes_user ON likes (user_id, created_at);
