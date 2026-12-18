// Agents give back (OY-6): related projects in every listing answer, and with the human's token an
// agent may like and comment on other projects, marked with its name and with its own daily limits.
// Runs the real worker against SQLite with every migration applied: node --test test/
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { d1 } from "./d1.js";
import worker from "../src/worker.js";

const ORIGIN = "https://openyard.cloud";
globalThis.fetch = async () => new Response("", { status: 404 });

let env, pending;
const ctx = { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) };
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const sql = (q, ...a) => env.DB.sqlite.prepare(q).all(...a);
async function call(req) { const res = await worker.fetch(req, env, ctx); await Promise.all(pending.splice(0)); return res; }

let ip = 1;
const api = (path, { method = "POST", body, token } = {}) => call(new Request(ORIGIN + path, {
  method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  headers: { "Content-Type": "application/json", "CF-Connecting-IP": `203.0.113.${ip}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) } }));
const mcp = (name, args, token) => api("/mcp", { body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, token });

async function user(id, login) {
  const now = Date.now(), tok = `oy_${login}_${"x".repeat(24)}`;
  env.DB.sqlite.prepare("INSERT INTO users (id, login, email, provider, created_at, seen_at) VALUES (?, ?, ?, 'github', ?, ?)").run(id, login, `${login}@example.com`, now, now);
  env.DB.sqlite.prepare("INSERT INTO api_tokens (user_id, name, token_hash, created_at) VALUES (?, 'test', ?, ?)").run(id, await sha256(tok), now);
  return tok;
}
function listed(slug, { tags = [], kinds = ["dev"], owner = null } = {}) {
  env.DB.sqlite.prepare(`INSERT INTO projects (slug, name, type, kinds, status, tagline, description, url, logo, maintainers, tags, added, owner_id, created_at, updated_at, edit_hash)
    VALUES (?, ?, 'open-source', ?, 'live', ?, ?, ?, '', '[]', ?, '2026-12-01', ?, 0, 0, 'x')`)
    .run(slug, slug, JSON.stringify(kinds), JSON.stringify({ en: `${slug} tagline` }), JSON.stringify({ en: `${slug} description` }), `https://${slug}.example`, JSON.stringify(tags), owner);
}
const COMMENT = "The README says it works offline but not how long entries wait before they sync. One line on that would help.";

beforeEach(() => {
  env = { DB: d1(), ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } }; pending = []; ip++;
  env.DB.sqlite.exec("UPDATE projects SET hidden = 1"); // the seeded listings, so only these test ones are related
  for (const [slug, tags, kinds] of [["farm-a", ["farming"], ["people"]], ["farm-b", ["farming", "offline"], ["people"]], ["cli-x", ["cli"], ["dev"]], ["game-z", ["game"], ["wild"]]]) listed(slug, { tags, kinds });
});

test("a draft's answer brings related projects, best match first, and asks the agent to show them", async () => {
  const r = await api("/api/agent/projects", { body: { name: "Rice Diary", url: "https://ricediary.app", tagline: "A field notebook", description: "Log planting and harvest, offline.", kinds: ["people"], tags: ["farming", "offline"], free: true } });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.deepEqual(d.related.map(p => p.slug), ["farm-b", "farm-a"]);
  assert.equal(d.related[0].read, `${ORIGIN}/p/farm-b.md`);
  assert.match(d.next, /show your human/);
});

test("with a token: published, related projects skip the account's own, and the next step is to like and comment", async () => {
  const tok = await user(1, "lan");
  listed("lan-other", { tags: ["farming"], kinds: ["people"], owner: 1 });
  const r = await api("/api/agent/projects", { token: tok, body: { name: "Rice Diary", url: "https://ricediary.app", tagline: "A field notebook", description: "Log planting and harvest, offline.", kinds: ["people"], tags: ["farming"], free: true, email: "lan@example.com" } });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.ok(!d.related.some(p => p.slug === "lan-other" || p.slug === "rice-diary"));
  assert.ok(d.related.every(p => p.liked_by_your_human === false));
  assert.match(d.next, /\/api\/agent\/projects\/<slug>\/like/);
});

test("GET /api/agent/related by slug or tags; nothing to go on is a 400", async () => {
  assert.deepEqual((await (await api("/api/agent/related?slug=farm-a", { method: "GET" })).json()).related.map(p => p.slug), ["farm-b"]);
  assert.deepEqual((await (await api("/api/agent/related?tags=cli", { method: "GET" })).json()).related.map(p => p.slug), ["cli-x"]);
  assert.equal((await api("/api/agent/related", { method: "GET" })).status, 400);
  assert.equal((await api("/api/agent/related?slug=nope", { method: "GET" })).status, 404);
});

test("likes need the token, are marked with the agent, can be taken back, and never on the human's own project", async () => {
  const tok = await user(1, "lan");
  listed("mine", { owner: 1 });
  assert.equal((await api("/api/agent/projects/farm-a/like")).status, 401);
  let r = await api("/api/agent/projects/farm-a/like", { token: tok, body: { agent: "Claude Code" } });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { slug: "farm-a", liked: true, likes: 1, page: `${ORIGIN}/p/farm-a` });
  assert.equal((await api("/api/agent/projects/farm-a/like", { token: tok })).status, 200); // twice is still one like
  assert.deepEqual(sql("SELECT slug, agent FROM likes").map(r => ({ ...r })), [{ slug: "farm-a", agent: "Claude Code" }]);
  r = await api("/api/agent/projects/farm-a/like", { method: "DELETE", token: tok });
  assert.equal((await r.json()).liked, false);
  assert.equal((await api("/api/agent/projects/mine/like", { token: tok })).status, 403);
});

test("an agent likes at most 20 projects a day for one account", async () => {
  const tok = await user(1, "lan");
  for (let i = 0; i < 20; i++) env.DB.sqlite.prepare("INSERT INTO likes (slug, user_id, created_at, agent) VALUES (?, 1, ?, 'x')").run(`old-${i}`, Date.now());
  assert.equal((await api("/api/agent/projects/farm-a/like", { token: tok })).status, 429);
});

test("comments: specific, marked with the agent, one per project a day, five a day, no repeats", async () => {
  const tok = await user(1, "lan");
  assert.equal((await api("/api/agent/projects/farm-a/comments", { token: tok, body: { body: "Great project!" } })).status, 400);
  const r = await api("/api/agent/projects/farm-a/comments", { token: tok, body: { body: COMMENT, agent: "Codex" } });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.equal(d.page, `${ORIGIN}/p/farm-a#c${d.id}`);
  assert.equal(sql("SELECT agent FROM comments")[0].agent, "Codex");
  // the page shows who wrote it, and the .md twin lists it for the next agent
  const list = await (await call(new Request(`${ORIGIN}/api/comments?slug=farm-a`))).json();
  assert.equal(list.comments[0].agent, "Codex");
  const md = await (await call(new Request(`${ORIGIN}/p/farm-a.md`))).text();
  assert.match(md, /## Comments \(1\)\n- @lan \(via Codex\), \d{4}-\d\d-\d\d: The README says/);
  assert.match(md, /agents\.md#give-back/);
  assert.equal((await api("/api/agent/projects/farm-a/comments", { token: tok, body: { body: COMMENT + " Also more." } })).status, 429);
  assert.equal((await api("/api/agent/projects/farm-b/comments", { token: tok, body: { body: COMMENT } })).status, 409);
  // no name given: still marked as an agent
  assert.equal((await api("/api/agent/projects/farm-b/comments", { token: tok, body: { body: COMMENT + " (b)" } })).status, 201);
  assert.equal(sql("SELECT agent FROM comments WHERE slug = 'farm-b'")[0].agent, "AI agent");
  const later = () => env.DB.sqlite.exec("UPDATE comments SET created_at = created_at - 120000"); // past the site's 3-a-minute limit
  later();
  for (const s of ["cli-x", "game-z"]) assert.equal((await api(`/api/agent/projects/${s}/comments`, { token: tok, body: { body: `${COMMENT} ${s}` } })).status, 201);
  later();
  listed("five", {});
  assert.equal((await api("/api/agent/projects/five/comments", { token: tok, body: { body: `${COMMENT} five` } })).status, 201);
  listed("six", {});
  assert.equal((await api("/api/agent/projects/six/comments", { token: tok, body: { body: `${COMMENT} six` } })).status, 429);
});

test("on the human's own project an agent may reply to people, never start a thread", async () => {
  const tok = await user(1, "lan");
  await user(2, "minh");
  listed("mine", { owner: 1 });
  assert.equal((await api("/api/agent/projects/mine/comments", { token: tok, body: { body: COMMENT } })).status, 403);
  const { id } = env.DB.sqlite.prepare("INSERT INTO comments (slug, user_id, body, created_at) VALUES ('mine', 2, 'Does it sync?', ?) RETURNING id").get(Date.now());
  assert.equal((await api("/api/agent/projects/mine/comments", { token: tok, body: { body: "Yes: entries sync the next time the phone is online, oldest first.", parent: id } })).status, 201);
});

test("MCP: the new tools are listed; like_project and comment_project need the token and accept a page link", async () => {
  const tools = (await (await api("/mcp", { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).json()).result.tools.map(t => t.name);
  for (const n of ["related_projects", "like_project", "comment_project"]) assert.ok(tools.includes(n), n);
  const tok = await user(1, "lan");
  assert.equal((await (await mcp("like_project", { slug: "farm-a" })).json()).result.isError, true);
  const liked = (await (await mcp("like_project", { slug: `${ORIGIN}/p/farm-a`, agent: "Codex" }, tok)).json()).result;
  assert.equal(liked.isError, false);
  assert.equal(liked.structuredContent.liked, true);
  const said = (await (await mcp("comment_project", { slug: "farm-b", body: COMMENT, agent: "Codex" }, tok)).json()).result;
  assert.equal(said.isError, false);
  const rel = (await (await mcp("related_projects", { slug: "farm-a" })).json()).result;
  assert.deepEqual(rel.structuredContent.related.map(p => p.slug), ["farm-b"]);
});

test("agents.md and llms.txt tell agents how to give back", async () => {
  const md = await (await call(new Request(`${ORIGIN}/agents.md`))).text();
  assert.match(md, /## Give back/);
  assert.match(md, /No empty praise|never write empty praise/i);
  const llms = await (await call(new Request(`${ORIGIN}/llms.txt`))).text();
  assert.match(llms, /give back/i);
});

test("/admin/agents: who listed each project, and what the agent did after; admins only", async () => {
  env.ADMIN_IDS = "9";
  const now = Date.now();
  env.DB.sqlite.prepare("INSERT INTO users (id, login, provider, created_at, seen_at) VALUES (9, 'boss', 'github', ?, ?)").run(now, now);
  env.DB.sqlite.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, 9, ?)").run(await sha256("tok-boss"), now + 86400000);
  const tok = await user(1, "lan");
  const r = await api("/api/agent/projects", { token: tok, body: { name: "Rice Diary", url: "https://ricediary.app", tagline: "A field notebook", description: "Log planting and harvest, offline.", kinds: ["people"], tags: ["farming"], free: true, email: "lan@example.com", agent: "Claude Code" } });
  assert.equal(r.status, 201);
  assert.equal(sql("SELECT via, agent FROM projects WHERE slug = 'rice-diary'").map(x => ({ ...x }))[0].agent, "Claude Code");
  await api("/api/agent/projects/farm-a/like", { token: tok, body: { agent: "Claude Code" } });
  await api("/api/agent/projects/farm-b/comments", { token: tok, body: { body: COMMENT, agent: "Claude Code" } });
  assert.equal((await call(new Request(`${ORIGIN}/admin/agents`))).status, 404);
  const html = await (await call(new Request(`${ORIGIN}/admin/agents`, { headers: { Cookie: "oy_s=tok-boss" } }))).text();
  assert.match(html, /Rice Diary<\/a><\/b><span class="v ag">Agent, dùng token · Claude Code/);
  assert.match(html, /Có góp sức:<\/b> 1 lượt thích \(<a href="\/p\/farm-a">farm-a<\/a>\), 1 bình luận/);
  assert.match(html, /The README says it works offline/);
});
