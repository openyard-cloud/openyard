-- AI reads (OY-5): an AI assistant or AI crawler that names itself (src/ai.js) fetched a project's
-- page or its .md twin, or the project came back from search_projects on /mcp. Per project, day and
-- assistant (who: chatgpt, claude, perplexity, mcp, other…). Deduplicated like views through
-- view_seen, so no personal data is kept here. For the maker's share kit only: Trending and the
-- weekly top never read it, and these visits never count as views or clicks.
CREATE TABLE ai_reads (
  slug TEXT NOT NULL,
  day TEXT NOT NULL,
  who TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, day, who)
);
