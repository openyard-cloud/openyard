// One listing per project (src/dedupe.js, BEC-101): the keys, refusing a website or repository that
// is already listed, the double-submit window, and the redirect from a listing hidden as a duplicate.
// Runs the real worker against SQLite with every migration applied: npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { d1 } from "./d1.js";
import { urlKey, repoKey, keysOf, TWIN_MS } from "../src/dedupe.js";
import worker from "../src/worker.js";

const ORIGIN = "https://openyard.cloud";
globalThis.fetch = async () => new Response("", { status: 404 }); // GitHub, IndexNow and the like: nothing leaves the test

let env, pending;
const ctx = { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) };
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");

async function call(req) {
  const res = await worker.fetch(req, env, ctx);
  await Promise.all(pending.splice(0));
  return res;
}
// a signed-in account; returns its session cookie
async function signIn(id, login) {
  const now = Date.now();
  env.DB.sqlite.prepare("INSERT INTO users (id, login, email, provider, created_at, seen_at) VALUES (?, ?, ?, 'github', ?, ?)").run(id, login, `${login}@example.com`, now, now);
  env.DB.sqlite.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(await sha256(`tok-${login}`), id, now + 86400000);
  return `oy_s=tok-${login}`;
}
const form = fields => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ name: "Nano Banana 3", tagline: "Make pictures", description: "Makes pictures from words.", kinds: "people", free: "yes", lang: "en", ...fields })) fd.append(k, v);
  return fd;
};
const post = (path, cookie, fields, ip = "198.51.100.7") => call(new Request(ORIGIN + path, { method: "POST", body: form(fields), headers: { Origin: ORIGIN, Cookie: cookie, "CF-Connecting-IP": ip } }));
const submit = (cookie, fields) => post("/api/submit", cookie, fields);
const rows = () => env.DB.sqlite.prepare("SELECT slug, url, url_key, repo_key, owner_id, hidden FROM projects WHERE owner_id IS NOT NULL ORDER BY created_at").all(); // the ones made here, not the seeded ones
// a listing written straight to the database (moved_to only when given: it is newer than some tests' schema)
const addRow = (db, r) => {
  const cols = { slug: r.slug, name: r.name || r.slug, type: "app", kinds: '["people"]', status: "live", tagline: '{"en":"x"}', description: '{"en":"x"}', url: r.url, repo: r.repo ?? null,
    added: "2026-12-10", created_at: Date.now(), updated_at: Date.now(), hidden: r.hidden ?? 0, owner_id: r.owner ?? null, ...(r.moved_to ? { moved_to: r.moved_to } : {}) };
  db.prepare(`INSERT INTO projects (${Object.keys(cols).join(", ")}) VALUES (${Object.keys(cols).map(() => "?").join(", ")})`).run(...Object.values(cols));
};
// pretend a listing was made long enough ago that sending it again is no longer a double submit
const age = slug => env.DB.sqlite.prepare("UPDATE projects SET created_at = created_at - ? WHERE slug = ?").run(TWIN_MS + 60000, slug);

beforeEach(() => { env = { DB: d1(), ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } }; pending = []; });

// ---------- keys ----------

test("website keys: host in lowercase without www., no trailing /, default port, query or fragment", () => {
  const k = "nano-banana-3.me";
  for (const u of ["https://nano-banana-3.me", "https://nano-banana-3.me/", "https://WWW.Nano-Banana-3.ME//", "https://nano-banana-3.me:443/?ref=producthunt", "https://nano-banana-3.me/#pricing", "http://www.nano-banana-3.me:80"]) assert.equal(urlKey(u), k, u);
  assert.equal(urlKey("https://example.com/Tool/"), "example.com/Tool"); // a path can be case-sensitive, so it is kept
  assert.equal(urlKey("https://example.com:8443/app"), "example.com:8443/app");
  assert.notEqual(urlKey("https://user.github.io/one"), urlKey("https://user.github.io/two"));
  assert.equal(urlKey("not a link"), null);
  assert.equal(urlKey("ftp://example.com"), null);
});

test("repository keys: owner/name in any case, with or without .git or a trailing /", () => {
  for (const r of ["https://github.com/Owner/Name", "https://github.com/owner/name/", "https://github.com/OWNER/name.git", "https://www.github.com/owner/name/tree/main", "https://github.com/owner/name?tab=readme"]) assert.equal(repoKey(r), "github.com/owner/name", r);
  assert.equal(repoKey("https://gitlab.com/Group/Sub/Proj/-/tree/main"), "gitlab.com/group/sub/proj");
  assert.equal(repoKey("https://github.com/owner"), null);
  assert.equal(repoKey(""), null);
  // a website on a code host is that repository too
  assert.deepEqual(keysOf("https://github.com/Owner/Name", ""), { url: "github.com/Owner/Name", repo: "github.com/owner/name" });
  assert.deepEqual(keysOf("https://name.dev", "https://github.com/owner/name.git"), { url: "name.dev", repo: "github.com/owner/name" });
  assert.deepEqual(keysOf("https://name.dev", ""), { url: "name.dev", repo: null });
});

// ---------- submitting ----------

test("a new website is listed, with its keys stored", async () => {
  const a = await signIn(1, "ana");
  const r = await submit(a, { url: "https://nano-banana-3.me/" });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.equal(d.slug, "nano-banana-3");
  assert.match(d.edit, /^\/submit\?edit=nano-banana-3#/);
  assert.deepEqual(rows().map(x => [x.slug, x.url_key, x.repo_key]), [["nano-banana-3", "nano-banana-3.me", null]]);
});

test("someone else's website: refused with a link to the listing, no edit offer", async () => {
  const a = await signIn(1, "ana"), b = await signIn(2, "bao");
  await submit(a, { url: "https://nano-banana-3.me" });
  const r = await submit(b, { url: "https://www.Nano-Banana-3.me/?utm_source=x", name: "Nano Banana 3 AI Image Generator" });
  assert.equal(r.status, 409);
  const d = await r.json();
  assert.equal(d.error, "Already on OpenYard.");
  assert.equal(d.error_vi, "Đã có trên OpenYard.");
  assert.deepEqual(d.listed, { slug: "nano-banana-3", name: "Nano Banana 3", page: "/p/nano-banana-3", mine: false, edit: null });
  assert.equal(rows().length, 1);
});

test("your own website, sent again later: refused, with Edit this one", async () => {
  const a = await signIn(1, "ana");
  await submit(a, { url: "https://nano-banana-3.me" });
  age("nano-banana-3");
  const r = await submit(a, { url: "https://nano-banana-3.me/", name: "Nano Banana 3 AI Image Generator" });
  assert.equal(r.status, 409);
  const { listed } = await r.json();
  assert.equal(listed.mine, true);
  assert.equal(listed.edit, "/submit?edit=nano-banana-3");
  assert.equal(rows().length, 1);
});

test("a listed repository is refused, as a repository or as the website", async () => {
  const a = await signIn(1, "ana"), b = await signIn(2, "bao");
  assert.equal((await submit(a, { url: "https://tool.example", repo: "https://github.com/ana/tool", name: "Tool" })).status, 201);
  const other = await submit(b, { url: "https://another-site.example", repo: "https://github.com/Ana/Tool.git", name: "Tool fork" });
  assert.equal(other.status, 409);
  assert.equal((await other.json()).listed.slug, "tool");
  const asSite = await submit(b, { url: "https://github.com/ana/tool/", name: "Tool again" });
  assert.equal(asSite.status, 409);
  assert.equal((await asSite.json()).listed.mine, false);
  assert.equal(rows().length, 1);
});

test("a different path on a shared host is a different project", async () => {
  const a = await signIn(1, "ana");
  assert.equal((await submit(a, { url: "https://ana.github.io/one", name: "One" })).status, 201);
  assert.equal((await submit(a, { url: "https://ana.github.io/two", name: "Two" })).status, 201);
});

// ---------- double submit ----------

test("double submit: the second send answers with the first listing", async () => {
  const a = await signIn(1, "ana");
  const first = await (await submit(a, { url: "https://nano-banana-3.me" })).json();
  const r = await submit(a, { url: "https://nano-banana-3.me/", name: "Nano Banana 3 AI Image Generator" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { slug: first.slug, page: first.page, owner: "ana", again: true });
  assert.equal(rows().length, 1);
});

test("double submit window: after it, the same send is refused as already listed", async () => {
  const a = await signIn(1, "ana");
  await submit(a, { url: "https://nano-banana-3.me" });
  age("nano-banana-3");
  assert.equal((await submit(a, { url: "https://nano-banana-3.me" })).status, 409);
});

test("double submit only counts the very same website and repository from the same person", async () => {
  const a = await signIn(1, "ana"), b = await signIn(2, "bao");
  await submit(a, { url: "https://tool.example", repo: "https://github.com/ana/tool" });
  // same website, other repository: already listed, not a second click
  assert.equal((await submit(a, { url: "https://tool.example", repo: "https://github.com/ana/other" })).status, 409);
  // someone else, right away: already listed
  assert.equal((await submit(b, { url: "https://tool.example", repo: "https://github.com/ana/tool" })).status, 409);
});

test("two sends at the same time make one listing", async () => {
  const a = await signIn(1, "ana");
  const [r1, r2] = await Promise.all([submit(a, { url: "https://nano-banana-3.me" }), submit(a, { url: "https://nano-banana-3.me/" })]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 201]);
  const [d1, d2] = [await r1.json(), await r2.json()];
  assert.equal(d1.slug, d2.slug);
  assert.equal(rows().length, 1);
});

// ---------- hidden listings ----------

test("a listing its maker removed does not block listing the project again", async () => {
  const a = await signIn(1, "ana");
  await submit(a, { url: "https://nano-banana-3.me" });
  env.DB.sqlite.prepare("UPDATE projects SET hidden = 1 WHERE slug = 'nano-banana-3'").run();
  const r = await submit(a, { url: "https://nano-banana-3.me" });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).slug, "nano-banana-3-2");
});

test("a listing hidden as a duplicate counts as the listing it moved to", async () => {
  const b = await signIn(2, "bao");
  addRow(env.DB.sqlite, { slug: "kept", url: "https://kept.example", owner: 1 });
  addRow(env.DB.sqlite, { slug: "dupe", url: "https://old-address.example", owner: 1, hidden: 1, moved_to: "kept" });
  const r = await submit(b, { url: "https://old-address.example/" });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).listed.slug, "kept");
});

// ---------- editing ----------

test("editing cannot move a listing onto another listing's website", async () => {
  const a = await signIn(1, "ana"), b = await signIn(2, "bao");
  await submit(a, { url: "https://nano-banana-3.me" });
  await submit(b, { url: "https://other.example", name: "Other" });
  const r = await post("/api/edit/other", b, { url: "https://www.nano-banana-3.me", name: "Other" });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).listed.slug, "nano-banana-3");
  // its own website is fine, and a new one updates the keys
  assert.equal((await post("/api/edit/other", b, { url: "https://other.example/", name: "Other" })).status, 200);
  assert.equal((await post("/api/edit/other", b, { url: "https://Moved.example", name: "Other" })).status, 200);
  assert.equal(rows().find(x => x.slug === "other").url_key, "moved.example");
});

// ---------- redirect ----------

test("the migration points nano-banana-3-2 at nano-banana-3, and its old addresses redirect (301)", async () => {
  env.DB = d1({
    "0029_dedupe.sql": db => {
      addRow(db, { slug: "nano-banana-3", name: "Nano Banana 3 AI", url: "https://nano-banana-3.me" });
      addRow(db, { slug: "nano-banana-3-2", name: "Nano Banana 3 AI Image Generator", url: "https://nano-banana-3.me", hidden: 1 });
      addRow(db, { slug: "gone", url: "https://gone.example", hidden: 1 });
    },
  });
  assert.equal(env.DB.sqlite.prepare("SELECT moved_to FROM projects WHERE slug = 'nano-banana-3-2'").get().moved_to, "nano-banana-3");
  const get = path => call(new Request(ORIGIN + path));
  for (const [from, to] of [["/p/nano-banana-3-2", "/p/nano-banana-3"], ["/p/nano-banana-3-2/", "/p/nano-banana-3"], ["/p/nano-banana-3-2.md", "/p/nano-banana-3.md"], ["/go/nano-banana-3-2", "/go/nano-banana-3"], ["/vi/p/nano-banana-3-2", "/vi/p/nano-banana-3"]]) {
    const r = await get(from);
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get("Location"), ORIGIN + to, from);
  }
  // a removed listing has nowhere to go: the project list, as before
  const r = await get("/p/gone");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("Location"), ORIGIN + "/projects");
});
