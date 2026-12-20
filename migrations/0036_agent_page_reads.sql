-- Reads of the pages written for AI agents (OY-8): /agents.md, /agents and /llms.txt, and calls to
-- /mcp. Per page, day and reader (who: an AI named in src/ai.js such as claude or chatgpt, "person"
-- for a browser, "other" for a client that gives no name, such as curl or a coding agent's HTTP
-- library). Deduplicated like AI reads through view_seen (once per connection, page and day; a
-- crawler once per page and day), so no IP or other personal data is kept. For /admin/agents only.
CREATE TABLE agent_page_reads (
  page TEXT NOT NULL,
  day TEXT NOT NULL,
  who TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (page, day, who)
);
