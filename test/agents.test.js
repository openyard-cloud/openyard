// AI agents list projects (src/agents.js, the API in worker.js): a draft that a signed-in person
// claims and publishes, personal tokens that publish at once, updates by the owner's token, the same
// checks and limits as the form, /agents.md and the small MCP endpoint.
// Runs the real worker against SQLite with every migration applied: npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { d1 } from "./d1.js";
import worker from "../src/worker.js";

const ORIGIN = "https://openyard.cloud";
globalThis.fetch = async () => new Response("", { status: 404 }); // GitHub, IndexNow and the like: nothing leaves the test

let env, pending;
const ctx = { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) };
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const sql = (q, ...a) => env.DB.sqlite.prepare(q).all(...a);

async function call(req) {
  const res = await worker.fetch(req, env, ctx);
  await Promise.all(pending.splice(0));
  return res;
}
async function signIn(id, login, extra = {}) {
  const now = Date.now();
  env.DB.sqlite.prepare("INSERT INTO users (id, login, email, provider, created_at, seen_at, banned) VALUES (?, ?, ?, 'github', ?, ?, ?)").run(id, login, `${login}@example.com`, now, now, extra.banned ? 1 : 0);
  env.DB.sqlite.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(await sha256(`tok-${login}`), id, now + 86400000);
  return `oy_s=tok-${login}`;
}
const project = (o = {}) => ({ name: "Rice Diary", url: "https://ricediary.app", tagline: "A field notebook for rice farmers", description: "Log planting and harvest for each field, offline.",
  kinds: ["people"], tags: ["farming", "offline"], free: true, agent: "Claude Code", ...o });
const agentPost = (body, { token, ip = "203.0.113.9", path = "/api/agent/projects", method = "POST" } = {}) => call(new Request(ORIGIN + path, {
  method, body: typeof body === "string" ? body : JSON.stringify(body),
  headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) } }));
const page = (path, cookie) => call(new Request(ORIGIN + path, { headers: cookie ? { Cookie: cookie } : {} }));
const sitePost = (path, cookie, body = {}, extra = {}) => call(new Request(ORIGIN + path, { method: "POST", body: JSON.stringify(body),
  headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.7", ...(cookie ? { Cookie: cookie } : {}), ...extra } }));
const tokenOf = url => url.split("/claim/")[1];
async function draft(o) { const r = await agentPost(project(o)); assert.equal(r.status, 201); return (await r.json()).claim_url; }
async function makeToken(cookie, name = "laptop") { const r = await sitePost("/api/tokens", cookie, { name }); assert.equal(r.status, 201); return r.json(); }
const listing = slug => env.DB.sqlite.prepare("SELECT slug, owner_id, via, contact_email, hidden, tagline, status, url FROM projects WHERE slug = ?").get(slug);

beforeEach(() => { env = { DB: d1(), ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } }; pending = []; });

// ---------- draft, claim, publish ----------

test("an agent's draft is private until a signed-in person publishes it from the claim page", async () => {
  const r = await agentPost(project());
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.match(d.claim_url, /^https:\/\/openyard\.cloud\/claim\/d_[A-Za-z0-9_-]{32}$/);
  assert.ok(Date.parse(d.expires_at) - Date.now() > 6.9 * 86400000);
  assert.equal(d.preview.name, "Rice Diary");
  assert.deepEqual(d.preview.kinds, ["people"]);
  // nothing public, and only the hash of the token is kept
  assert.equal(listing("rice-diary"), undefined);
  const [row] = sql("SELECT token_hash, agent FROM drafts");
  assert.equal(row.token_hash, await sha256(tokenOf(d.claim_url)));
  assert.equal(row.agent, "Claude Code");

  // signed out: the card and a way to sign in that comes back here
  const out = await page(new URL(d.claim_url).pathname);
  assert.equal(out.status, 200);
  assert.equal(out.headers.get("Cache-Control"), "private, no-store");
  assert.equal(out.headers.get("Referrer-Policy"), "no-referrer");
  const outHtml = await out.text();
  assert.match(outHtml, /Rice Diary/);
  assert.match(outHtml, /Claude Code drafted this listing/);
  assert.ok(outHtml.includes(`/signin?return=${encodeURIComponent(new URL(d.claim_url).pathname)}`));
  assert.doesNotMatch(outHtml, /data-act="publish"/);

  const ana = await signIn(1, "ana");
  assert.match(await (await page(new URL(d.claim_url).pathname, ana)).text(), /data-act="publish"/);
  const pub = await sitePost(`/api/drafts/${tokenOf(d.claim_url)}/publish`, ana);
  assert.equal(pub.status, 201);
  const p = await pub.json();
  assert.equal(p.slug, "rice-diary");
  assert.equal(p.page, "/p/rice-diary");
  assert.match(p.edit, /^\/submit\?edit=rice-diary#/);
  assert.equal(p.owner, "ana");
  const l = listing("rice-diary");
  assert.equal(l.owner_id, 1);
  assert.equal(l.via, "agent-claim");
  assert.equal(l.contact_email, "ana@example.com"); // no email in the draft: the account's
  assert.equal(sql("SELECT * FROM drafts").length, 0); // used up
  // the edit link works like one from the form
  const edit = await call(new Request(`${ORIGIN}/api/edit/rice-diary`, { headers: { "X-Edit-Token": p.edit.split("#")[1] } }));
  assert.equal(edit.status, 200);
  // and the claim page now says the draft is gone
  assert.equal((await page(new URL(d.claim_url).pathname, ana)).status, 410);
});

test("an expired claim token and a wrong one are refused", async () => {
  const ana = await signIn(1, "ana");
  const url = await draft();
  env.DB.sqlite.prepare("UPDATE drafts SET expires_at = ?").run(Date.now() - 1000);
  assert.equal((await page(new URL(url).pathname, ana)).status, 410);
  assert.equal((await sitePost(`/api/drafts/${tokenOf(url)}/publish`, ana)).status, 410);
  const wrong = `d_${"A".repeat(32)}`;
  assert.equal((await page(`/claim/${wrong}`, ana)).status, 410);
  assert.equal((await sitePost(`/api/drafts/${wrong}/publish`, ana)).status, 410);
  assert.equal((await sitePost("/api/drafts/not-a-token/publish", ana)).status, 410);
  assert.equal(sql("SELECT * FROM projects WHERE owner_id = 1").length, 0);
  // the cron deletes expired drafts
  await worker.scheduled({ scheduledTime: Date.now() }, env, ctx);
  await Promise.all(pending.splice(0));
  assert.equal(sql("SELECT * FROM drafts").length, 0);
});

test("publishing a draft needs a signed-in account and the same-origin check; the link alone can discard it", async () => {
  const url = await draft(), tok = tokenOf(url);
  assert.equal((await sitePost(`/api/drafts/${tok}/publish`, null)).status, 401);
  const ana = await signIn(1, "ana");
  assert.equal((await sitePost(`/api/drafts/${tok}/publish`, ana, {}, { Origin: "https://evil.example" })).status, 403);
  const ban = await signIn(2, "bad", { banned: true });
  assert.equal((await sitePost(`/api/drafts/${tok}/publish`, ban)).status, 403);
  assert.equal((await sitePost(`/api/drafts/${tok}/discard`, null)).status, 200);
  assert.equal((await sitePost(`/api/drafts/${tok}/publish`, ana)).status, 410);
  assert.equal(sql("SELECT * FROM projects WHERE owner_id IS NOT NULL").length, 0);
});

test("a draft that fails on publish stays, so it can be published later", async () => {
  const ana = await signIn(1, "ana");
  const url = await draft();
  // five listings today already: the limit
  env.DB.sqlite.prepare("INSERT INTO submits (ip_hash, created_at) VALUES (?, ?)").run("x", Date.now());
  for (let i = 0; i < 5; i++) env.DB.sqlite.prepare("INSERT INTO projects (slug, name, type, kinds, status, tagline, description, url, added, created_at, updated_at, owner_id, maintainers, tags) VALUES (?, ?, 'app', '[\"people\"]', 'live', '{\"en\":\"x\"}', '{\"en\":\"x\"}', ?, '2026-12-16', ?, ?, 1, '[]', '[]')").run(`p${i}`, `P${i}`, `https://p${i}.example`, Date.now(), Date.now());
  const r = await sitePost(`/api/drafts/${tokenOf(url)}/publish`, ana);
  assert.equal(r.status, 429);
  assert.equal(sql("SELECT busy_until FROM drafts")[0].busy_until, null);
});

// ---------- personal tokens ----------

test("a personal token publishes at once as its account, and records when it was used", async () => {
  const ana = await signIn(1, "ana");
  const k = await makeToken(ana);
  assert.match(k.token, /^oy_[A-Za-z0-9_-]{40}$/);
  const [stored] = sql("SELECT token_hash, last_used_at FROM api_tokens");
  assert.equal(stored.token_hash, await sha256(k.token));
  assert.equal(stored.last_used_at, null);
  const r = await agentPost(project({ email: "lan@example.com" }), { token: k.token });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.equal(d.page, `${ORIGIN}/p/rice-diary`);
  assert.match(d.edit_url, /^https:\/\/openyard\.cloud\/submit\?edit=rice-diary#/);
  assert.equal(d.owner, "ana");
  const l = listing("rice-diary");
  assert.equal(l.owner_id, 1);
  assert.equal(l.via, "agent-token");
  assert.equal(l.contact_email, "lan@example.com");
  assert.ok(sql("SELECT last_used_at FROM api_tokens")[0].last_used_at > 0);
  assert.equal(sql("SELECT * FROM drafts").length, 0);
  // the token is listed in Settings by name, never shown again
  const html = await (await page("/settings", ana)).text();
  assert.match(html, /Tokens for AI agents/);
  assert.match(html, /laptop/);
  assert.ok(!html.includes(k.token));
});

test("a revoked token, a made-up token and a banned account's token publish nothing", async () => {
  const ana = await signIn(1, "ana");
  const k = await makeToken(ana);
  assert.equal((await call(new Request(`${ORIGIN}/api/tokens/${k.id}`, { method: "DELETE", headers: { Origin: ORIGIN, Cookie: ana } }))).status, 200);
  const revoked = await agentPost(project(), { token: k.token });
  assert.equal(revoked.status, 401);
  assert.equal((await revoked.json()).error, "That token does not work. Make a new one in Settings.");
  // a token that is not one, or not ours, does not fall back to a draft
  assert.equal((await agentPost(project(), { token: "oy_" + "x".repeat(40) })).status, 401);
  assert.equal((await agentPost(project(), { token: "nope" })).status, 401);
  const bad = await signIn(2, "bad");
  const kb = await makeToken(bad);
  env.DB.sqlite.prepare("UPDATE users SET banned = 1 WHERE id = 2").run();
  assert.equal((await agentPost(project(), { token: kb.token })).status, 403);
  assert.equal(sql("SELECT * FROM projects WHERE owner_id IS NOT NULL").length, 0);
  assert.equal(sql("SELECT * FROM drafts").length, 0);
});

test("tokens are made and revoked only from our own pages, with the session, by their owner", async () => {
  const ana = await signIn(1, "ana"), bao = await signIn(2, "bao");
  assert.equal((await sitePost("/api/tokens", ana, { name: "x" }, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await sitePost("/api/tokens", null, { name: "x" })).status, 401);
  assert.equal((await sitePost("/api/tokens", ana, { name: "" })).status, 400);
  const k = await makeToken(ana);
  // a token cannot make tokens
  assert.equal((await call(new Request(`${ORIGIN}/api/tokens`, { method: "POST", body: "{\"name\":\"x\"}", headers: { Origin: ORIGIN, "Content-Type": "application/json", Authorization: `Bearer ${k.token}` } }))).status, 401);
  // someone else cannot revoke it
  assert.equal((await call(new Request(`${ORIGIN}/api/tokens/${k.id}`, { method: "DELETE", headers: { Origin: ORIGIN, Cookie: bao } }))).status, 404);
  // deleting the account deletes its tokens
  await sitePost("/api/me/delete", ana, { confirm: "ana" });
  assert.equal(sql("SELECT * FROM api_tokens").length, 0);
});

// ---------- the same checks as the form ----------

test("already listed: 409 with the listing's link, on both paths and when a draft is claimed late", async () => {
  const ana = await signIn(1, "ana"), bao = await signIn(2, "bao");
  const late = await draft({ url: "https://ricediary.app/" }); // drafted before anyone listed it
  const k = await makeToken(ana);
  assert.equal((await agentPost(project(), { token: k.token })).status, 201);
  const asDraft = await agentPost(project({ url: "https://www.ricediary.app", name: "Rice Diary 2" }));
  assert.equal(asDraft.status, 409);
  const d = await asDraft.json();
  assert.equal(d.error, "Already on OpenYard.");
  assert.deepEqual(d.listed, { slug: "rice-diary", name: "Rice Diary", page: `${ORIGIN}/p/rice-diary`, mine: false, edit: null });
  const kb = await makeToken(bao);
  const asToken = await agentPost(project({ name: "Rice Diary 2" }), { token: kb.token });
  assert.equal(asToken.status, 409);
  assert.equal((await asToken.json()).listed.slug, "rice-diary");
  // the claim page says so instead of offering Publish, and Publish is refused
  const html = await (await page(new URL(late).pathname, bao)).text();
  assert.match(html, /already on OpenYard/);
  assert.doesNotMatch(html, /data-act="publish"/);
  assert.equal((await sitePost(`/api/drafts/${tokenOf(late)}/publish`, bao)).status, 409);
  assert.equal(sql("SELECT * FROM projects WHERE owner_id IS NOT NULL").length, 1);
});

test("validation errors come back as the form's messages; nothing is stored", async () => {
  const cases = [
    [{ tagline: "" }, "Add a one-line tagline of at most 80 characters."],
    [{ tagline: "x".repeat(81) }, "Add a one-line tagline of at most 80 characters."],
    [{ url: "http://ricediary.app" }, "The link must start with https://"],
    [{ kinds: ["nope"] }, "Pick at least one kind."],
    [{ free: false }, "OpenYard lists free projects only."],
    [{ name: "x".repeat(41) }, "Add a name of at most 40 characters."],
    [{ email: "not-an-email" }, "That email address looks wrong."],
  ];
  for (const [o, msg] of cases) {
    const r = await agentPost(project(o));
    assert.equal(r.status, 400, msg);
    const d = await r.json();
    assert.equal(d.error, msg);
    assert.ok(d.error_vi, msg);
  }
  // kinds and tags may also be "a, b"; free may be "yes"
  assert.equal((await agentPost(project({ kinds: "dev, wild", tags: "cli, ai", free: "yes" }))).status, 201);
  assert.equal(sql("SELECT * FROM drafts").length, 1);
  assert.equal((await agentPost("not json")).status, 400);
  assert.equal((await agentPost("[1,2]")).status, 400);
  assert.equal((await agentPost(JSON.stringify(project({ description: "x".repeat(20000) })))).status, 413);
});

test("limits: ten drafts a day per connection, five listings a day per account", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await agentPost(project({ name: `Tool ${i}`, url: `https://tool${i}.example` }), { ip: "203.0.113.50" })).status, 201);
  const r = await agentPost(project({ name: "Tool 10", url: "https://tool10.example" }), { ip: "203.0.113.50" });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, "That is ten drafts from this connection today. Try again tomorrow.");
  assert.equal((await agentPost(project({ name: "Other", url: "https://other.example" }), { ip: "203.0.113.51" })).status, 201); // another connection
  const ana = await signIn(1, "ana"), k = await makeToken(ana);
  for (let i = 0; i < 5; i++) assert.equal((await agentPost(project({ name: `Mine ${i}`, url: `https://mine${i}.example` }), { token: k.token, ip: `203.0.113.${60 + i}` })).status, 201);
  const sixth = await agentPost(project({ name: "Mine 5", url: "https://mine5.example" }), { token: k.token, ip: "203.0.113.70" });
  assert.equal(sixth.status, 429);
  assert.equal((await sixth.json()).error, "That is five projects today. Try again tomorrow.");
});

test("the same project sent twice with a token answers with the first listing", async () => {
  const ana = await signIn(1, "ana"), k = await makeToken(ana);
  await agentPost(project(), { token: k.token });
  const again = await agentPost(project(), { token: k.token });
  assert.equal(again.status, 200);
  const d = await again.json();
  assert.equal(d.again, true);
  assert.equal(d.page, `${ORIGIN}/p/rice-diary`);
});

// ---------- updates ----------

test("PUT: the owner's token changes only what it sends; anyone else is refused", async () => {
  const ana = await signIn(1, "ana"), bao = await signIn(2, "bao");
  const ka = await makeToken(ana), kb = await makeToken(bao);
  await agentPost(project(), { token: ka.token });
  const path = "/api/agent/projects/rice-diary";
  const other = await agentPost({ status: "beta" }, { token: kb.token, method: "PUT", path });
  assert.equal(other.status, 403);
  assert.equal((await other.json()).error, "Only the project's owner can change it.");
  assert.equal((await agentPost({ status: "beta" }, { method: "PUT", path })).status, 401);
  assert.equal((await agentPost({ status: "beta" }, { token: ka.token, method: "PUT", path: "/api/agent/projects/nope" })).status, 404);
  assert.equal(listing("rice-diary").status, "live");
  const ok = await agentPost({ status: "beta", tagline: "A field notebook, now with weather" }, { token: ka.token, method: "PUT", path });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { slug: "rice-diary", page: `${ORIGIN}/p/rice-diary` });
  const l = listing("rice-diary");
  assert.equal(l.status, "beta");
  assert.equal(JSON.parse(l.tagline).en, "A field notebook, now with weather");
  assert.equal(l.url, "https://ricediary.app");
  // the same rules as the edit form
  assert.equal((await agentPost({ tagline: "" }, { token: ka.token, method: "PUT", path })).status, 400);
  await agentPost(project({ name: "Other", url: "https://other.example" }), { token: kb.token });
  assert.equal((await agentPost({ url: "https://ricediary.app" }, { token: kb.token, method: "PUT", path: "/api/agent/projects/other" })).status, 409);
});

// ---------- the form, the pages, MCP ----------

test("a listing from the form is marked as such", async () => {
  const ana = await signIn(1, "ana");
  const fd = new FormData();
  for (const [k, v] of Object.entries({ name: "Form One", url: "https://form.example", tagline: "t", description: "d", kinds: "dev", free: "yes" })) fd.append(k, v);
  const r = await call(new Request(`${ORIGIN}/api/submit`, { method: "POST", body: fd, headers: { Origin: ORIGIN, Cookie: ana, "CF-Connecting-IP": "198.51.100.8" } }));
  assert.equal(r.status, 201);
  assert.equal(listing("form-one").via, "form");
});

test("agents.md, /agents and llms.txt tell agents how to list a project", async () => {
  const md = await page("/agents.md");
  assert.equal(md.status, 200);
  assert.match(md.headers.get("Content-Type"), /text\/markdown/);
  const text = await md.text();
  for (const s of ["claim_url", "Authorization: Bearer", "/api/agent/projects", "Do not invent details", "free projects only", "409", "logo_url", "claude mcp add --transport http openyard"]) assert.ok(text.includes(s), s);
  const html = await (await page("/agents")).text();
  assert.match(html, /Let your AI agent list your project/);
  assert.match(html, /data-vi="Để AI agent đưa dự án của bạn lên"/);
  assert.match(await (await page("/llms.txt")).text(), /For AI agents: list a project[^]*agents\.md/);
});

test("MCP: initialize, list the tools, draft a project and search", async () => {
  const rpc = (body, token) => call(new Request(`${ORIGIN}/mcp`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "CF-Connecting-IP": "203.0.113.80", ...(token ? { Authorization: `Bearer ${token}` } : {}) } }));
  const init = await (await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } })).json();
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "openyard");
  assert.equal((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const tools = (await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json()).result.tools.map(x => x.name);
  assert.deepEqual(tools, ["list_project", "check_repo", "search_projects", "related_projects", "like_project", "comment_project"]);
  const listed = (await (await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_project", arguments: project() } })).json()).result;
  assert.equal(listed.isError, false);
  assert.match(listed.structuredContent.claim_url, /\/claim\/d_/);
  const bad = (await (await rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_project", arguments: project({ tagline: "" }) } })).json()).result;
  assert.equal(bad.isError, true);
  const ana = await signIn(1, "ana"), k = await makeToken(ana);
  const pub = (await (await rpc({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "list_project", arguments: project({ name: "Mcp Tool", url: "https://mcp.example" }) } }, k.token)).json()).result;
  assert.equal(pub.structuredContent.page, `${ORIGIN}/p/mcp-tool`);
  assert.equal(listing("mcp-tool").via, "agent-token");
  const found = (await (await rpc({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "search_projects", arguments: { query: "rice diary" } } })).json()).result.structuredContent;
  assert.equal(found.total, 0); // drafts are not public
  const found2 = (await (await rpc({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "search_projects", arguments: { query: "mcp" } } })).json()).result.structuredContent;
  assert.equal(found2.projects[0].page, `${ORIGIN}/p/mcp-tool`);
  const check = (await (await rpc({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "check_repo", arguments: { repo: "expressjs/express" } } })).json()).result.structuredContent;
  assert.equal(check.status, "none");
  assert.equal((await (await rpc({ jsonrpc: "2.0", id: 9, method: "nope" })).json()).error.code, -32601);
  assert.equal((await call(new Request(`${ORIGIN}/mcp`))).status, 405);
});
