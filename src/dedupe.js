// One listing per project. A website or repository that is already on OpenYard does not get a
// second listing, and a listing hidden as a duplicate sends its old address to the one that was kept.
//
// Two websites are the same project when their host (lowercase, without www. and a default port)
// and path (without a trailing /) match; the query and #fragment do not count. Two repositories are
// the same when their host and owner/name match, in any case, with or without .git. A website on a
// code host (https://github.com/owner/name) counts as that repository too.
//
// projects.url_key and projects.repo_key keep these keys. Rows written before them (or changed by
// hand: set url_key = NULL) get theirs from fillKeys the next time anyone submits.
//
// What counts as "already on OpenYard": a visible listing, or one hidden as a duplicate
// (moved_to set), which stands for the listing it points at. A listing hidden without moved_to was
// removed (its maker pressed Remove listing): it has no page and cannot be edited, so it does not
// stop anyone from listing the project again.

export const TWIN_MS = 10 * 60000; // the same person sending the same project again this soon is a double submit

const CODE_HOSTS = new Set(["github.com", "gitlab.com", "codeberg.org", "bitbucket.org"]);
const parse = raw => { try { const u = new URL(String(raw ?? "").trim()); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
const host = u => u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");

// "nano-banana-3.me", "example.com:8443/app", "user.github.io/tool". URL already drops the scheme's
// default port and lowercases the host.
export function urlKey(raw) {
  const u = parse(raw);
  return u ? host(u) + (u.port ? `:${u.port}` : "") + u.pathname.replace(/\/+$/, "") : null;
}

// "github.com/owner/name". On GitHub only owner/name count (…/tree/main is the same repository);
// elsewhere the whole path up to GitLab's /-/ (GitLab has subgroups).
export function repoKey(raw) {
  const u = parse(raw);
  if (!u) return null;
  const h = host(u), parts = u.pathname.split("/-/")[0].split("/").filter(Boolean);
  const path = (h === "github.com" ? parts.slice(0, 2) : parts).join("/").replace(/\.git$/i, "");
  return parts.length >= 2 && path ? `${h}/${path}`.toLowerCase() : null;
}

// The keys of a listing: its website, and its repository (or the website, when that is a repository).
export function keysOf(url, repo) {
  const u = parse(url);
  return { url: urlKey(url), repo: repoKey(repo) || (u && CODE_HOSTS.has(host(u)) ? repoKey(url) : null) };
}

// Rows that have no keys yet. An address that does not parse gets "" so it is not read again.
export async function fillKeys(env) {
  for (;;) {
    const { results } = await env.DB.prepare("SELECT slug, url, repo FROM projects WHERE url_key IS NULL LIMIT 200").all();
    if (!results.length) return;
    await env.DB.batch(results.map(r => {
      const k = keysOf(r.url, r.repo);
      return env.DB.prepare("UPDATE projects SET url_key = ?2, repo_key = ?3 WHERE slug = ?1").bind(r.slug, k.url ?? "", k.repo);
    }));
  }
}

const COLS = "slug, name, owner_id, maintainers, created_at, hidden, moved_to";

// The visible listing a slug stands for: itself, or where a duplicate was moved (a few hops at most).
async function visible(env, slug) {
  for (let hops = 0; slug && hops < 4; hops++) {
    const r = await env.DB.prepare(`SELECT ${COLS} FROM projects WHERE slug = ?1`).bind(slug).first();
    if (!r) return null;
    if (!r.hidden) return r;
    slug = r.moved_to;
  }
  return null;
}

// Where /p/<slug> of a listing hidden as a duplicate goes now, or null.
export async function movedTo(env, slug) {
  const r = await env.DB.prepare("SELECT moved_to FROM projects WHERE slug = ?1 AND hidden = 1 AND moved_to IS NOT NULL").bind(slug).first();
  return r ? (await visible(env, r.moved_to))?.slug ?? null : null;
}

// The listing that already has this website or repository, other than `except` (the one being edited).
export async function findListed(env, keys, except = null) {
  if (!keys.url && !keys.repo) return null;
  await fillKeys(env);
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM projects
    WHERE (url_key = ?1 OR repo_key = ?2) AND (hidden = 0 OR moved_to IS NOT NULL) AND slug != ?3
    ORDER BY hidden, created_at LIMIT 5`).bind(keys.url, keys.repo, except ?? "").all();
  for (const r of results) {
    const p = r.hidden ? await visible(env, r.moved_to) : r;
    if (p && p.slug !== except) return p;
  }
  return null;
}

// A double submit: the listing this person made from the very same website and repository a few
// minutes ago. Answering with it (instead of "already listed") lets the second click end like the first.
export async function findTwin(env, userId, keys, now) {
  if (!keys.url) return null;
  await fillKeys(env);
  return env.DB.prepare(`SELECT ${COLS} FROM projects WHERE owner_id = ?1 AND hidden = 0 AND created_at > ?2 AND url_key = ?3 AND repo_key IS ?4
    ORDER BY created_at LIMIT 1`).bind(userId, now - TWIN_MS, keys.url, keys.repo).first();
}

// Appended to the INSERT … SELECT of a new listing (with the keys as ?a and ?b): the insert does
// nothing if a visible listing got the same keys meanwhile, such as a second click still in flight.
export const NOT_LISTED = (a, b) => `WHERE NOT EXISTS (SELECT 1 FROM projects WHERE hidden = 0 AND (url_key = ${a} OR repo_key = ${b}))`;
