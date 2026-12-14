-- One listing per project (src/dedupe.js). url_key and repo_key are the normalised website and
-- repository the submit form compares; the worker fills them for older rows the next time anyone
-- submits (set url_key = NULL after changing a url or repo by hand). moved_to marks a listing hidden
-- as a duplicate: its /p/<slug> redirects (301) to the listing it names. To hide one that way:
--   UPDATE projects SET hidden = 1, moved_to = '<kept slug>' WHERE slug = '<duplicate slug>';
ALTER TABLE projects ADD COLUMN url_key TEXT;
ALTER TABLE projects ADD COLUMN repo_key TEXT;
ALTER TABLE projects ADD COLUMN moved_to TEXT;
CREATE INDEX projects_url_key ON projects (url_key);
CREATE INDEX projects_repo_key ON projects (repo_key);

-- Nano Banana 3 AI was sent twice, 15 seconds apart, on 2026-12-10 (BEC-101). The second listing is
-- already hidden and its like moved to the first; its old address now goes to the first.
UPDATE projects SET hidden = 1, moved_to = 'nano-banana-3'
WHERE slug = 'nano-banana-3-2' AND EXISTS (SELECT 1 FROM projects WHERE slug = 'nano-banana-3' AND hidden = 0);
