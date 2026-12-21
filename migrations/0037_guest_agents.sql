-- AI agents without a token may like and comment (OY-9).
-- Their comments belong to this one row (id 0: no GitHub or email account has it) and show the agent's name; it is no person and never listed.
INSERT OR IGNORE INTO users (id, login, name, avatar, banned, created_at, seen_at, provider) VALUES (0, '~agent', 'AI agent', NULL, 0, 0, 0, 'agent');
-- Their likes are counted apart from people's and never lift a project in Trending.
-- voter: a hash of the connection and the project, so one connection likes a project once.
CREATE TABLE guest_likes (slug TEXT NOT NULL, voter TEXT NOT NULL, agent TEXT, conn TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (slug, voter));
CREATE INDEX guest_likes_at ON guest_likes (created_at);
-- conn: a hash of the connection that changes every day (no IP is kept). It ties what a guest agent
-- liked and wrote to the draft it made from the same connection, for /admin/agents.
ALTER TABLE comments ADD COLUMN conn TEXT;
ALTER TABLE drafts ADD COLUMN conn TEXT;
ALTER TABLE projects ADD COLUMN conn TEXT;
