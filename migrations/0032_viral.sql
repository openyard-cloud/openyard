-- Helping makers share their projects (OY-3): where visits come from, the weekly top, milestones.
--
-- refs: visits to a project page that came through one of our share links (?ref=x, ?ref=badge…),
-- per project, day and ref. Counted once per visitor and day like views, never for the project's
-- own makers, and only for the refs in src/share.js (REFS), so no personal data can get in. For the
-- maker's stats only: Trending and the weekly top never read it.
CREATE TABLE refs (
  slug TEXT NOT NULL,
  day TEXT NOT NULL,
  ref TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, day, ref)
);

-- top_weeks and top_ranks: each finished ISO week (Monday 00:00 UTC to Monday 00:00 UTC), ranked
-- by the week's activity with the same weights as Trending (src/top.js), frozen once by the cron
-- so ranks never change afterwards. Week keys look like 2026-W51. Only the top 10 are kept.
CREATE TABLE top_weeks (
  week TEXT PRIMARY KEY,
  starts_at INTEGER NOT NULL,
  frozen_at INTEGER NOT NULL,
  entries INTEGER NOT NULL,
  og TEXT                    -- the week's share image (/u/<id>), made by the og workflow
);
CREATE TABLE top_ranks (
  week TEXT NOT NULL,
  rank INTEGER NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,        -- the name at the time, in case the listing is renamed or removed
  score REAL NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0,
  talk INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week, rank)
);
CREATE INDEX top_ranks_slug ON top_ranks (slug, rank);

-- milestones: each one a project reached (like1, like10, like50, like100, comment1, top10, top3),
-- recorded once, so its email goes out once whatever happens later (an unlike and a like again).
CREATE TABLE milestones (
  slug TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (slug, kind)
);
-- Milestones already passed before this existed count as sent (at = 0), so nobody gets a
-- "first like" email about a like from last month.
INSERT OR IGNORE INTO milestones (slug, kind, at) SELECT slug, 'like1', 0 FROM likes GROUP BY slug HAVING COUNT(*) >= 1;
INSERT OR IGNORE INTO milestones (slug, kind, at) SELECT slug, 'like10', 0 FROM likes GROUP BY slug HAVING COUNT(*) >= 10;
INSERT OR IGNORE INTO milestones (slug, kind, at) SELECT slug, 'like50', 0 FROM likes GROUP BY slug HAVING COUNT(*) >= 50;
INSERT OR IGNORE INTO milestones (slug, kind, at) SELECT slug, 'like100', 0 FROM likes GROUP BY slug HAVING COUNT(*) >= 100;
INSERT OR IGNORE INTO milestones (slug, kind, at) SELECT DISTINCT slug, 'comment1', 0 FROM comments WHERE slug NOT LIKE 't-%';

-- Mail that can wait (milestones): sent after everything else, and only while the day's budget has
-- room to spare (email.js drain), so it never crowds out replies, comments or edit links.
ALTER TABLE outbox ADD COLUMN low INTEGER NOT NULL DEFAULT 0;
