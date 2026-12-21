// Guest agents made safer (OY-11): keyed connection hashes, IPv6 /64 connections and /48 networks,
// limits that hold when requests come at the same moment, a cap per network, guest comments in the
// daily email instead of at once, the shared ~agent row (id 0) kept out of people's places, and
// links only to the project's own path on shared hosts.
// Runs the real worker against SQLite with every migration applied: node --test test/
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { d1 } from "./d1.js";
import worker from "../src/worker.js";
import * as mail from "../src/email.js";
import { rankWeek, weekOf } from "../src/top.js";
import { ipScope, guestLinksOk } from "../src/guest.js";

const ORIGIN = "https://openyard.cloud", DAY = 86400000;
globalThis.fetch = async () => new Response("", { status: 404 });

let env, pending;
const ctx = { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) };
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const sql = (q, ...a) => env.DB.sqlite.prepare(q).all(...a).map(r => ({ ...r }));
const run = (q, ...a) => env.DB.sqlite.prepare(q).run(...a);
async function call(req) { const res = await worker.fetch(req, env, ctx); await Promise.all(pending.splice(0)); return res; }
const req = (path, ip, { method = "POST", body, headers = {} } = {}) => new Request(ORIGIN + path, {
  method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip, ...headers } });
const api = (path, ip, o) => call(req(path, ip, o));
const like = (slug, ip, o = {}) => api(`/api/agent/projects/${slug}/like`, ip, o);
const comment = (slug, ip, body, o = {}) => api(`/api/agent/projects/${slug}/comments`, ip, { body: { body, agent: "Cursor", ...o } });
const COMMENT = "The README says it works offline but not how long entries wait before they sync. One line on that would help.";
const say = n => `${COMMENT} Point ${n}.`;

function listed(slug, { owner = null, url = `https://${slug}.example`, repo = null, maintainers = [], contact = null } = {}) {
  env.DB.sqlite.prepare(`INSERT INTO projects (slug, name, type, kinds, status, tagline, description, url, repo, logo, maintainers, tags, added, owner_id, created_at, updated_at, edit_hash, contact_email, contact_ok)
    VALUES (?, ?, 'open-source', '["dev"]', 'live', ?, ?, ?, ?, '', ?, '[]', '2026-12-01', ?, 0, 0, 'x', ?, 1)`)
    .run(slug, slug, JSON.stringify({ en: `${slug} tagline` }), JSON.stringify({ en: `${slug} description` }), url, repo, JSON.stringify(maintainers), owner, contact);
}
async function person(id, login, { emailOk = 0 } = {}) {
  const now = Date.now();
  run("INSERT INTO users (id, login, email, provider, created_at, seen_at, email_ok) VALUES (?, ?, ?, 'github', ?, ?, ?)", id, login, `${login}@example.com`, now, now, emailOk);
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", await sha256(`tok-${login}`), id, now + DAY);
  return `oy_s=tok-${login}`;
}

beforeEach(() => {
  env = { DB: d1(), ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) }, TURNSTILE_SECRET: "test-secret" };
  pending = [];
  run("UPDATE projects SET hidden = 1");
  for (const s of ["alpha", "beta", "gamma", "delta", "eps", "zeta", "eta", "theta"]) listed(s);
});

// ---------- 1. keyed hashes ----------

test("what is kept about a guest agent's connection is a keyed hash that no plain hash of the IP matches", async () => {
  const ip = "198.51.100.23";
  assert.equal((await like("alpha", ip)).status, 200);
  assert.equal((await comment("beta", ip, COMMENT)).status, 201);
  const [l] = sql("SELECT voter, conn FROM guest_likes"), [c] = sql("SELECT conn FROM comments WHERE user_id = 0");
  for (const v of [l.voter, l.conn, c.conn]) assert.match(v, /^k1\.[0-9a-f]{64}$/);
  const day = new Date().toISOString().slice(0, 10);
  // the plain hashes OY-10 stored, which anyone could have matched by trying every address
  const plain = [await sha256(`${ip}|guest-like|alpha`), await sha256(`${ip}|guest|${day}`)];
  for (const v of [l.voter, l.conn, c.conn]) assert.ok(!plain.some(p => v.endsWith(p)));
  assert.ok(!JSON.stringify(sql("SELECT * FROM hits")).includes(ip));
  // the same connection under another secret is another voter: the key is what makes the hash
  env.TURNSTILE_SECRET = "another-secret";
  assert.equal((await (await like("alpha", ip)).json()).agent_likes, 2);
});

test("without the secret to key them, guest likes and comments are refused with a 503, and drafts keep no connection", async () => {
  delete env.TURNSTILE_SECRET;
  const l = await like("alpha", "198.51.100.23");
  assert.equal(l.status, 503);
  assert.match((await l.json()).error, /without a token is off/);
  assert.equal((await comment("alpha", "198.51.100.23", COMMENT)).status, 503);
  assert.equal(sql("SELECT COUNT(*) AS n FROM guest_likes")[0].n + sql("SELECT COUNT(*) AS n FROM comments")[0].n, 0);
  const d = await api("/api/agent/projects", "198.51.100.23", { body: { name: "Rice Diary", url: "https://ricediary.app", tagline: "A field notebook", description: "Log planting and harvest, offline.", kinds: ["people"], free: true } });
  assert.equal(d.status, 201);
  assert.deepEqual(sql("SELECT conn FROM drafts"), [{ conn: null }]);
});

test("migration 0038 replaces the plain hashes OY-10 stored, and an old like then counts as another voter", async () => {
  const ip = "198.51.100.23", old = await sha256(`${ip}|guest-like|alpha`), oldConn = await sha256(`${ip}|guest|2026-12-21`);
  env.DB = d1({ "0038_guest_hashes.sql": db => {
    db.exec("UPDATE projects SET hidden = 1");
    db.prepare("INSERT INTO projects (slug, name, type, kinds, status, tagline, description, url, logo, maintainers, tags, added, created_at, updated_at, edit_hash, conn) VALUES ('alpha', 'alpha', 'app', '[]', 'live', '{}', '{}', 'https://alpha.example', '', '[]', '[]', '2026-12-01', 0, 0, 'x', ?)").run(oldConn);
    db.prepare("INSERT INTO guest_likes (slug, voter, agent, conn, created_at) VALUES ('alpha', ?, 'Cursor', ?, 1)").run(old, oldConn);
    db.prepare("INSERT INTO comments (slug, user_id, body, created_at, agent, conn) VALUES ('alpha', 0, 'x', 1, 'Cursor', ?)").run(oldConn);
    db.prepare("INSERT INTO drafts (token_hash, body, preview, created_at, expires_at, conn) VALUES ('t', '{}', '{}', 1, 9999999999999, ?)").run(oldConn);
    db.prepare("INSERT INTO hits (kind, key, created_at) VALUES ('guest-like', ?, ?)").run(old, Date.now());
  } });
  const after = ["SELECT * FROM guest_likes", "SELECT conn FROM comments", "SELECT conn FROM drafts", "SELECT conn FROM projects", "SELECT key FROM hits"].map(q => JSON.stringify(sql(q))).join();
  assert.ok(!after.includes(old) && !after.includes(oldConn));
  assert.match(sql("SELECT voter FROM guest_likes")[0].voter, /^old\.[0-9a-f]{32}$/);
  // the like still counts; the same connection liking again is a new voter
  assert.equal((await (await like("alpha", ip)).json()).agent_likes, 2);
  assert.equal((await (await like("alpha", ip)).json()).agent_likes, 2);
});

// ---------- 2. IPv6 /64 connections, and limits that hold at the same moment ----------

test("addresses: IPv4 as it is with its /24, IPv6 as its /64 with its /48, whatever way it is written", () => {
  assert.deepEqual(ipScope("203.0.113.9"), { conn: "203.0.113.9", net: "203.0.113.0/24" });
  assert.deepEqual(ipScope("::ffff:203.0.113.9"), { conn: "203.0.113.9", net: "203.0.113.0/24" });
  const a = ipScope("2001:db8:1:2::1"), b = ipScope("2001:0DB8:0001:0002:ffff:ffff:ffff:fffe"), c = ipScope("2001:db8:1:3::1");
  assert.deepEqual(a, { conn: "2001:db8:1:2::/64", net: "2001:db8:1::/48" });
  assert.deepEqual(b, a);
  assert.equal(c.net, a.net);
  assert.notEqual(c.conn, a.conn);
  assert.deepEqual(ipScope("::1"), { conn: "0:0:0:0::/64", net: "0:0:0::/48" });
  assert.deepEqual(ipScope("64:ff9b::192.0.2.33").conn, "64:ff9b:0:0::/64");
  assert.deepEqual(ipScope("nonsense"), { conn: "nonsense", net: "nonsense" });
  assert.deepEqual(ipScope(""), { conn: "0", net: "0" });
});

test("every address in one IPv6 /64 is one connection: one like per project and one daily limit", async () => {
  assert.equal((await (await like("alpha", "2001:db8:1:2::1")).json()).agent_likes, 1);
  assert.equal((await (await like("alpha", "2001:db8:1:2:aaaa:bbbb:cccc:dddd")).json()).agent_likes, 1);
  assert.equal((await (await like("alpha", "2001:db8:1:3::1")).json()).agent_likes, 2); // the next /64 is someone else
  assert.equal((await comment("beta", "2001:db8:1:2::1", say(1))).status, 201);
  assert.equal((await comment("beta", "2001:db8:1:2::2", say(2))).status, 429); // one new comment per project and connection
  assert.equal((await comment("gamma", "2001:db8:1:2::3", say(3))).status, 201);
  assert.equal((await comment("delta", "2001:db8:1:2::4", say(4))).status, 201);
  const r = await comment("eps", "2001:db8:1:2::5", say(5));
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /3 comments a day from one connection/);
});

// D1 answers over the network: every query lets the other requests run first, as in production
const tick = () => new Promise(r => setImmediate(r));
function laggy(db) {
  const wrap = st => ({ st, bind: (...a) => wrap(st.bind(...a)), first: async c => { await tick(); return st.first(c); }, all: async () => { await tick(); return st.all(); }, run: async () => { await tick(); return st.run(); } });
  return { sqlite: db.sqlite, prepare: q => wrap(db.prepare(q)), batch: async list => { await tick(); return db.batch(list.map(s => s.st)); } };
}

test("requests sent at the same moment cannot pass a limit together", async () => {
  env.DB = laggy(env.DB);
  // five comments from one connection at once, on five projects: three a day
  const at = ["alpha", "beta", "gamma", "delta", "eps"].map((s, i) => worker.fetch(req(`/api/agent/projects/${s}/comments`, "198.51.100.40", { body: { body: say(i) } }), env, ctx));
  const codes = (await Promise.all(at)).map(r => r.status).sort();
  await Promise.all(pending.splice(0));
  assert.deepEqual(codes, [201, 201, 201, 429, 429]);
  assert.equal(sql("SELECT COUNT(*) AS n FROM comments WHERE user_id = 0")[0].n, 3);
  // four connections on one project at once: it takes three new comments a day
  const here = [1, 2, 3, 4].map(i => worker.fetch(req("/api/agent/projects/zeta/comments", `198.51.${i}.1`, { body: { body: say(10 + i) } }), env, ctx));
  assert.deepEqual((await Promise.all(here)).map(r => r.status).sort(), [201, 201, 201, 429]);
  await Promise.all(pending.splice(0));
  // the same like twice at once is one like, and only one is counted against the day's 20
  const twice = [1, 2].map(() => worker.fetch(req("/api/agent/projects/eta/like", "198.51.100.41"), env, ctx));
  assert.deepEqual((await Promise.all(twice)).map(r => r.status), [200, 200]);
  await Promise.all(pending.splice(0));
  assert.equal(sql("SELECT COUNT(*) AS n FROM guest_likes WHERE slug = 'eta'")[0].n, 1);
  assert.equal(sql("SELECT COUNT(*) AS n FROM hits WHERE kind = 'guest-like'")[0].n, 1);
});

test("a refused comment takes nothing from the day's limits", async () => {
  const ip = "198.51.100.50";
  assert.equal((await comment("alpha", ip, COMMENT, { parent: 999 })).status, 400); // that comment is gone
  assert.equal((await comment("alpha", ip, COMMENT + " https://spam.example/buy")).status, 400);
  assert.equal(sql("SELECT COUNT(*) AS n FROM hits WHERE kind LIKE 'guest-%'")[0].n, 0);
  for (const s of ["alpha", "beta", "gamma"]) assert.equal((await comment(s, ip, `${COMMENT} On ${s}.`)).status, 201);
});

// ---------- 3. a cap per network, so one actor cannot use up the site's ----------

test("one network (IPv4 /24 or IPv6 /48) writes at most 6 comments a day, whatever its addresses; others still can", async () => {
  const slugs = ["alpha", "beta", "gamma", "delta", "eps", "zeta", "eta"];
  for (let i = 0; i < 6; i++) assert.equal((await comment(slugs[i], `192.0.2.${i + 1}`, say(i))).status, 201);
  const r = await comment(slugs[6], "192.0.2.77", say(6));
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /on this network/);
  assert.equal((await comment(slugs[6], "192.0.3.1", say(7))).status, 201); // the next /24
  for (let i = 0; i < 6; i++) assert.equal((await comment(slugs[i], `2001:db8:5:${i}::1`, say(20 + i))).status, 201);
  assert.equal((await comment(slugs[6], "2001:db8:5:ff::1", say(30))).status, 429);
  assert.equal((await comment(slugs[6], "2001:db8:6::1", say(31))).status, 201);
});

test("one network likes at most 60 projects a day, however many /64s it has", async () => {
  for (let i = 0; i < 61; i++) listed(`p-${i}`);
  for (let i = 0; i < 60; i++) assert.equal((await like(`p-${i}`, `2001:db8:7:${i.toString(16)}::1`)).status, 200);
  const r = await like("p-60", "2001:db8:7:ff::1");
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /on this network/);
  assert.equal((await like("p-60", "2001:db8:8::1")).status, 200);
});

test("all agents without a token share 50 comments a day for the site", async () => {
  for (let i = 0; i < 49; i++) run("INSERT INTO hits (kind, key, created_at) VALUES ('guest-site', 'all', ?)", Date.now() - 1000);
  assert.equal((await comment("alpha", "192.0.2.1", say(1))).status, 201);
  const r = await comment("beta", "198.51.100.1", say(2));
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /wrote many comments today/);
});

// ---------- 4. no email at once: one daily email per maker ----------

test("a guest comment sends no email at once; each maker gets one daily email with the day's, however many", async () => {
  Object.assign(env, { RESEND_API_KEY: "re_test", EMAIL_FROM: "OpenYard <hello@openyard.cloud>" });
  await person(1, "ana", { emailOk: 1 });
  run("UPDATE projects SET owner_id = 1 WHERE slug IN ('alpha', 'beta')");
  run("UPDATE projects SET contact_email = 'ana@example.com' WHERE slug = 'alpha'"); // the same person, by the listing's address
  run("UPDATE projects SET contact_email = 'bo@example.com' WHERE slug = 'gamma'");
  assert.equal((await comment("alpha", "192.0.2.1", say(1))).status, 201);
  assert.equal((await comment("alpha", "192.0.3.1", say(2))).status, 201);
  assert.equal((await comment("beta", "192.0.4.1", say(3))).status, 201);
  assert.equal((await comment("gamma", "192.0.4.1", say(4))).status, 201);
  const gone = (await (await comment("gamma", "192.0.5.1", say(5))).json()).id;
  run("UPDATE comments SET deleted = 1 WHERE id = ?", gone); // removed before the daily email: left out
  assert.equal(sql("SELECT COUNT(*) AS n FROM outbox")[0].n, 0);
  await mail.daily(env);
  await mail.daily(env); // twice the same day is still one
  const out = sql("SELECT kind, subject, text, user_id, contact_slug FROM outbox ORDER BY id");
  assert.deepEqual(out.map(m => [m.kind, m.subject, m.user_id, m.contact_slug]), [
    ["agents", "AI agents left 3 suggestions on your projects", 1, null],
    ["agents", "An AI agent left a suggestion on gamma", 0, "gamma"],
  ]);
  assert.match(out[0].text, /alpha · Cursor \(AI agent\):/);
  assert.ok(!out[1].text.includes("Point 5"));
  // a person's comment still emails the maker at once
  const cookie = await person(2, "binh");
  await call(new Request(`${ORIGIN}/api/comments`, { method: "POST", body: JSON.stringify({ slug: "beta", body: "Nice one, how does it sync?" }), headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: cookie } }));
  assert.deepEqual(sql("SELECT kind FROM outbox WHERE kind = 'comment'"), [{ kind: "comment" }]);
});

// ---------- 5. ~agent (id 0) is no person ----------

test("~agent has no profile and is never listed among people, in Trending or in the weekly top", async () => {
  assert.equal((await comment("alpha", "192.0.2.1", say(1))).status, 201);
  for (const p of ["/@~agent", "/@%7Eagent", "/@~agent/"]) assert.equal((await call(new Request(ORIGIN + p))).status, 404);
  const home = await (await call(new Request(`${ORIGIN}/`))).text();
  assert.doesNotMatch(home, /~agent|\/@~/);
  // a guest comment does not count as a person talking: Trending and the weekly top stay as they were
  const trends = async () => Object.fromEntries((await (await call(new Request(`${ORIGIN}/api/projects`))).json()).projects.map(p => [p.slug, p.trend]));
  let t = await trends();
  assert.equal(t.alpha, t.beta);
  assert.equal((await rankWeek(env, weekOf(Date.now()))).find(r => r.slug === "alpha"), undefined);
  // while a person's comment does
  await person(2, "binh");
  run("INSERT INTO comments (slug, user_id, body, created_at) VALUES ('beta', 2, 'How does it sync?', ?)", Date.now());
  t = await trends();
  assert.ok(t.beta > t.alpha);
  assert.equal((await rankWeek(env, weekOf(Date.now()))).find(r => r.slug === "beta").talk, 1);
});

test("no session or token ever signs in as ~agent, so nothing done as an account reaches it", async () => {
  const now = Date.now();
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, 0, ?)", await sha256("tok-zero"), now + DAY);
  run("INSERT INTO api_tokens (user_id, name, token_hash, created_at) VALUES (0, 't', ?, ?)", await sha256(`oy_${"z".repeat(30)}`), now);
  const me = await (await call(new Request(`${ORIGIN}/api/me`, { headers: { Cookie: "oy_s=tok-zero" } }))).json();
  assert.equal(me, null);
  const del = await call(new Request(`${ORIGIN}/api/me/delete`, { method: "POST", body: JSON.stringify({ confirm: "~agent" }), headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: "oy_s=tok-zero" } }));
  assert.equal(del.status, 401);
  assert.equal((await like("alpha", "192.0.2.1", { headers: { Authorization: `Bearer oy_${"z".repeat(30)}` } })).status, 401);
  assert.deepEqual(sql("SELECT login, deleted_at, banned FROM users WHERE id = 0"), [{ login: "~agent", deleted_at: null, banned: 0 }]);
});

test("moderating a guest comment removes that comment only; even a ban on the ~agent row hides none of the others", async () => {
  const boss = await person(9, "boss");
  env.ADMIN_IDS = "9";
  const ids = [];
  for (const [i, ip] of ["192.0.2.1", "192.0.3.1", "192.0.4.1"].entries()) ids.push((await (await comment("alpha", ip, say(i))).json()).id);
  const del = await call(new Request(`${ORIGIN}/api/comments/${ids[0]}`, { method: "DELETE", headers: { Origin: ORIGIN, Cookie: boss } }));
  assert.equal(del.status, 200);
  assert.deepEqual(sql("SELECT id, deleted FROM comments WHERE user_id = 0 ORDER BY id").map(r => r.deleted), [1, 0, 0]);
  run("UPDATE users SET banned = 1 WHERE id = 0");
  const list = (await (await call(new Request(`${ORIGIN}/api/comments?slug=alpha`))).json()).comments;
  assert.deepEqual(list.map(c => c.id), ids.slice(1));
  assert.match(await (await call(new Request(`${ORIGIN}/p/alpha.md`))).text(), /Cursor \(an AI agent, no account\)/);
});

// ---------- 6. links: the project's own path on a shared host, and its GitHub owner ----------

test("guest comment links: only the project's own site, its own path on a shared host, its OpenYard page and its GitHub owner", () => {
  const ok = (row, ...links) => guestLinksOk(`${COMMENT} ${links.join(" ")}`, { slug: "x", url: "https://x.example", repo: null, ...row }, ORIGIN);
  // a site of its own: all of it, and its subdomains
  assert.ok(ok({}, "https://x.example/docs/sync.", "https://docs.x.example/a"));
  assert.ok(!ok({}, "https://other.example/"));
  // its page on OpenYard, not other projects' pages
  assert.ok(ok({}, "https://openyard.cloud/p/x", "https://openyard.cloud/p/x.md"));
  assert.ok(!ok({}, "https://openyard.cloud/p/mine"));
  // shared hosts by path: only under the project's own path
  const doc = { url: "https://docs.google.com/document/d/ABC123/edit" };
  assert.ok(ok(doc, "https://docs.google.com/document/d/ABC123/edit#heading=h.1"));
  assert.ok(!ok(doc, "https://docs.google.com/document/d/SPAM999/edit"));
  const site = { url: "https://sites.google.com/view/ricediary" };
  assert.ok(ok(site, "https://sites.google.com/view/ricediary/help"));
  assert.ok(!ok(site, "https://sites.google.com/view/ricediary-promo"));
  assert.ok(!ok(site, "https://sites.google.com/view/other"));
  const notion = { url: "https://www.notion.so/team/Rice-Diary-0123" };
  assert.ok(!ok(notion, "https://www.notion.so/team/Spam-999"));
  const store = { url: "https://play.google.com/store/apps/details?id=com.rice.diary" };
  assert.ok(ok(store, "https://play.google.com/store/apps/details?id=com.rice.diary&hl=vi"));
  assert.ok(!ok(store, "https://play.google.com/store/apps/details?id=com.spam.app"));
  // shared hosts by subdomain: the project's subdomain, never the parent or a neighbour
  const pages = { url: "https://ricediary.pages.dev/" };
  assert.ok(ok(pages, "https://ricediary.pages.dev/faq", "https://preview.ricediary.pages.dev/"));
  assert.ok(!ok(pages, "https://spam.pages.dev/"));
  assert.ok(!ok(pages, "https://pages.dev/"));
  for (const host of ["vercel.app", "netlify.app", "notion.site"]) assert.ok(!ok({ url: `https://rice.${host}` }, `https://spam.${host}/`));
  const io = { url: "https://lan.github.io/rice-diary/" };
  assert.ok(ok(io, "https://lan.github.io/rice-diary/guide"));
  assert.ok(!ok(io, "https://lan.github.io/other-project"));
  assert.ok(!ok(io, "https://spam.github.io/"));
  // GitHub: the repository and its owner, nobody else
  const gh = { repo: "https://github.com/lan/rice-diary" };
  assert.ok(ok(gh, "https://github.com/lan/rice-diary/issues/3", "https://github.com/lan", "https://raw.githubusercontent.com/lan/rice-diary/main/README.md"));
  assert.ok(ok(gh, "https://github.com/LAN/other-tool"));
  assert.ok(!ok(gh, "https://github.com/spammer/thing"));
  assert.ok(!ok({}, "https://github.com/x/y/issues/1")); // no repository: no GitHub links
  // tricks
  assert.ok(!ok({}, "https://x.example@evil.example/"));
  assert.ok(!ok({}, "https://x.example.evil.example/"));
  assert.ok(!ok({}, "www.evil.example"));
  assert.ok(!ok({}, "https://x.example/1", "https://x.example/2", "https://x.example/3", "https://x.example/4"));
});

test("the API refuses a guest comment that links outside the project's own path", async () => {
  run("UPDATE projects SET url = 'https://docs.google.com/document/d/ABC123/edit' WHERE slug = 'alpha'");
  const r = await comment("alpha", "192.0.2.1", `${COMMENT} See https://docs.google.com/document/d/OTHER/edit`);
  assert.equal(r.status, 400);
  assert.match((await r.json()).error_vi, /tối đa 3 link/);
  assert.equal((await comment("alpha", "192.0.2.1", `${COMMENT} See https://docs.google.com/document/d/ABC123/edit#sync`)).status, 201);
});

// ---------- 7. the right ticket in the code ----------

test("OY-10's guest code and migration notes name OY-10, not OY-9", () => {
  for (const f of ["src/worker.js", "src/email.js", "src/guest.js", "migrations/0038_guest_hashes.sql"]) assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), /OY-9\)|\(OY-9/);
  assert.match(readFileSync(new URL("../migrations/0038_guest_hashes.sql", import.meta.url), "utf8"), /0037 came with OY-10/);
});
