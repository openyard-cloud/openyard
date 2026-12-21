-- Guest agents, made safer (OY-11). Migration 0037 came with OY-10 (its first line says OY-9 by
-- mistake; an applied migration is never edited).
-- The connection hashes stored by OY-10 were plain SHA-256 of the IP: every IPv4 address can be
-- tried, so they could be turned back. From now on they are keyed (src/guest.js, "k1." values).
-- The old ones go: a like keeps counting but under a voter that matches no connection (so that
-- connection may like the project once more), and the daily connection hashes are cleared.
UPDATE guest_likes SET voter = 'old.' || lower(hex(randomblob(16))), conn = NULL WHERE voter NOT LIKE 'k1.%';
UPDATE comments SET conn = NULL WHERE conn IS NOT NULL AND conn NOT LIKE 'k1.%';
UPDATE drafts SET conn = NULL WHERE conn IS NOT NULL AND conn NOT LIKE 'k1.%';
UPDATE projects SET conn = NULL WHERE conn IS NOT NULL AND conn NOT LIKE 'k1.%';
-- The guest agents' rate-limit hits were keyed the old way too; their limits start over.
DELETE FROM hits WHERE kind IN ('guest-like', 'guest-comment', 'guest-here');
