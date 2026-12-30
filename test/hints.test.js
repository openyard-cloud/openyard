// Agents and the pages written for them (OY-8): who reads /agents.md, /agents, /llms.txt and calls
// /mcp (per day, page and reader, with no IP kept, shown on /admin/agents), and the ready-to-paste
// prompt on Settings, the submit form and /agents that lets a person's AI agent list for them.
// Runs the real worker against SQLite with every migration applied: npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { d1 } from "./d1.js";
import worker from "../src/worker.js";

const ORIGIN = "https://openyard.cloud";
const PROMPT = "List this project on OpenYard: read https://openyard.cloud/agents.md";
globalThis.fetch = async () => new Response("", { status: 404 });

let env, pending;
const ctx = { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) };
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const sql = (q, ...a) => env.DB.sqlite.prepare(q).all(...a).map(r => ({ ...r }));
async function call(req) { const res = await worker.fetch(req, env, ctx); await Promise.all(pending.splice(0)); return res; }
const as = (path, ua, ip = "203.0.113.5", init = {}) => call(new Request(ORIGIN + path, { ...init, headers: { ...(ua ? { "User-Agent": ua } : {}), "CF-Connecting-IP": ip, ...(init.headers || {}) } }));
async function signIn(id, login) {
  const now = Date.now();
  env.DB.sqlite.prepare("INSERT INTO users (id, login, email, provider, created_at, seen_at) VALUES (?, ?, ?, 'github', ?, ?)").run(id, login, `${login}@example.com`, now, now);
  env.DB.sqlite.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(await sha256(`tok-${login}`), id, now + 86400000);
  return `oy_s=tok-${login}`;
}

// the submit form is a static file: serve it the way Workers assets would
const SUBMIT = readFileSync(new URL("../public/submit.html", import.meta.url), "utf8");
beforeEach(() => {
  env = { DB: d1(), ASSETS: { fetch: async req => new URL(req.url).pathname === "/submit" ? new Response(SUBMIT, { headers: { "Content-Type": "text/html" } }) : new Response("Not found", { status: 404 }) } };
  pending = [];
});

const CLAUDE_USER = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)";
const CLAUDEBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)";
const GPTBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const rpc = { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }), headers: { "Content-Type": "application/json" } };

// ---------- who reads the pages written for agents ----------

test("reads of /agents.md, /agents, /llms.txt and /mcp are counted per day, page and reader, once per connection, with no IP kept", async () => {
  // a person asked Claude twice from one place, once from another: two reads
  assert.equal((await as("/agents.md", CLAUDE_USER)).status, 200);
  await as("/agents.md", CLAUDE_USER); await as("/agents.md", CLAUDE_USER, "203.0.113.6");
  // a coding agent with curl, and a client that sends no User-Agent: "other"
  await as("/agents.md", "curl/8.7.1", "203.0.113.7"); await as("/agents.md", null, "203.0.113.8");
  // crawlers count once a day wherever they come from
  await as("/llms.txt", CLAUDEBOT, "203.0.113.9"); await as("/llms.txt", CLAUDEBOT, "203.0.113.10"); await as("/llms.txt", GPTBOT);
  // people in a browser, on /agents and /agents/; a search engine and a HEAD are not counted
  await as("/agents", CHROME); await as("/agents/", CHROME); await as("/agents", CHROME, "203.0.113.11");
  await as("/agents", GOOGLEBOT); await as("/agents.md", CLAUDE_USER, "203.0.113.12", { method: "HEAD" });
  // MCP calls from Claude Code, whose client does not name itself as an AI: once per connection and day; a GET is refused and not counted
  assert.equal((await as("/mcp", "claude-code/2.0.14", "203.0.113.13", rpc)).status, 200);
  await as("/mcp", "claude-code/2.0.14", "203.0.113.13", rpc);
  assert.equal((await as("/mcp", "claude-code/2.0.14", "203.0.113.14")).status, 405);

  const day = new Date().toISOString().slice(0, 10);
  assert.deepEqual(sql("SELECT page, who, n FROM agent_page_reads WHERE day = ? ORDER BY page, who", day), [
    { page: "/agents", who: "person", n: 2 },
    { page: "/agents.md", who: "claude", n: 2 }, { page: "/agents.md", who: "other", n: 2 },
    { page: "/llms.txt", who: "chatgpt", n: 1 }, { page: "/llms.txt", who: "claude", n: 1 },
    { page: "/mcp", who: "other", n: 1 },
  ]);
  // nothing that could tell people apart: the table has no such column, and the seen-hashes are one-way
  assert.deepEqual(sql("SELECT name FROM pragma_table_info('agent_page_reads')").map(c => c.name), ["page", "day", "who", "n"]);
  assert.ok(sql("SELECT hash FROM view_seen").every(r => /^[0-9a-f]{64}$/.test(r.hash) && !r.hash.includes("203.0.113")));
  // these are not reads of a project
  assert.equal(sql("SELECT COUNT(*) AS n FROM ai_reads")[0].n, 0);
});

test("a failing count never breaks the page", async () => {
  env.DB.sqlite.exec("DROP TABLE agent_page_reads");
  const logged = [], was = console.error;
  console.error = (...a) => logged.push(a.join(" "));
  try {
    const md = await as("/agents.md", CLAUDE_USER);
    assert.equal(md.status, 200);
    assert.match(await md.text(), /## Give back/);
    assert.equal((await as("/agents", CHROME)).status, 200);
    assert.equal((await as("/llms.txt", GPTBOT)).status, 200);
    const init = await (await as("/mcp", "claude-code/2.0.14", "203.0.113.5", rpc)).json();
    assert.equal(init.result.serverInfo.name, "openyard");
  } finally { console.error = was; }
  assert.equal(logged.length, 4);
  assert.ok(logged.every(l => l.startsWith("page read")));
});

test("a slow count never holds up the page: it runs after the answer, in waitUntil", async () => {
  const prepare = env.DB.prepare;
  env.DB.prepare = sql => /view_seen/.test(sql) ? { bind: () => ({ run: () => new Promise(() => {}) }) } : prepare(sql); // never finishes
  const res = await worker.fetch(new Request(`${ORIGIN}/agents.md`, { headers: { "User-Agent": CLAUDE_USER } }), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(pending.length, 1); // the count, still waiting
  pending = [];
});

test("/admin/agents shows the last 14 days of reads, per reader and page and per day; admins only", async () => {
  env.ADMIN_IDS = "9";
  const boss = await signIn(9, "boss");
  const d = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const add = env.DB.sqlite.prepare("INSERT INTO agent_page_reads (page, day, who, n) VALUES (?, ?, ?, ?)");
  add.run("ask-visit", d(0), "claude", 6); add.run("/agents.md", d(0), "claude", 2); add.run("/agents.md", d(3), "claude", 1); add.run("/agents.md", d(0), "other", 4);
  add.run("/agents", d(1), "person", 5); add.run("/mcp", d(13), "chatgpt", 1);
  add.run("/llms.txt", d(20), "claude", 4242); // older than 14 days: left out
  assert.equal((await call(new Request(`${ORIGIN}/admin/agents`))).status, 404);
  const html = await (await call(new Request(`${ORIGIN}/admin/agents`, { headers: { Cookie: boss } }))).text();
  assert.match(html, /Ai đọc trang cho agent\? \(14 ngày qua\)/);
  const z = '<span class="z">·</span>';
  // per reader: /agents.md, /agents, /mcp, /llms.txt, then the total; the most first
  assert.ok(html.includes(`<tr><th>Không xưng tên (curl, script, agent lập trình)</th><td>4</td><td>${z}</td><td>${z}</td><td>${z}</td><td><b>4</b></td></tr>`), "other");
  assert.ok(html.includes(`<tr><th>Người (trình duyệt)</th><td>${z}</td><td>5</td><td>${z}</td><td>${z}</td><td><b>5</b></td></tr>`), "person");
  assert.ok(html.includes(`<tr><th>Claude</th><td>3</td><td>${z}</td><td>${z}</td><td>${z}</td><td><b>3</b></td></tr>`), "claude");
  assert.ok(html.indexOf("Người (trình duyệt)") < html.indexOf("<tr><th>Claude"));
  assert.ok(html.includes(`<tr class="sum"><th>Tổng</th><td>7</td><td>5</td><td>1</td><td>0</td><td>13</td></tr>`), "totals");
  // per day, newest first, with who read it on hover
  assert.ok(html.includes(`<td title="Không xưng tên (curl, script, agent lập trình): 4, Claude: 2">6</td>`), "today on hover");
  assert.equal((html.match(/<tr><th>\d\d\/\d\d<\/th>/g) || []).length, 14);
  // copied asks (OY-13) have their own line and stay out of the totals
  assert.match(html, /xem giúp một dự án <b>6<\/b>, xem dự án gần giống sau khi đăng <b>0<\/b>/);
  assert.doesNotMatch(html, /4242/);
});

test("/admin/agents says so when nobody read them", async () => {
  env.ADMIN_IDS = "9";
  const html = await (await call(new Request(`${ORIGIN}/admin/agents`, { headers: { Cookie: await signIn(9, "boss") } }))).text();
  assert.match(html, /Chưa ai đọc trong 14 ngày qua\./);
});

// ---------- telling people their agent can list for them ----------

test("Settings says what a token is for, in both languages, with the prompt to paste and a copy button", async () => {
  const html = await (await call(new Request(`${ORIGIN}/settings`, { headers: { Cookie: await signIn(1, "ana") } }))).text();
  assert.match(html, /A token lets your AI agent list and update your projects as you, without this browser\. It can also like other projects and leave suggestions, up to 20 likes and 5 comments a day, always with its name shown\./);
  assert.match(html, /data-vi="Token cho phép AI agent đăng và cập nhật dự án thay bạn, không cần trình duyệt này\. Agent cũng có thể thích dự án khác và để lại góp ý, tối đa 20 lượt thích và 5 bình luận mỗi ngày, luôn có ghi tên agent\."/);
  assert.match(html, /Open your project&#39;s folder in Claude Code, Codex or Cursor and paste this:/);
  assert.match(html, /data-vi="Mở thư mục dự án trong Claude Code, Codex hay Cursor rồi dán câu này:"/);
  assert.ok(html.includes(`<code>${PROMPT}</code><button class="btn sm line" type="button" data-copy="${PROMPT}">`));
  // the page's script copies it
  assert.match(html, /box\.querySelectorAll\("\[data-copy\]"\)/);
});

test("the submit form offers the same prompt, and one line under the button to let an agent list it", async () => {
  const res = await call(new Request(`${ORIGIN}/submit`));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes(`<code id="ai-prompt">${PROMPT}</code>`));
  assert.ok(html.includes('<p class="hint" id="ai-or"><span data-vi="Hoặc để AI agent đăng giúp bạn:">Or let your AI agent list it:</span> <a href="/agents">openyard.cloud/agents</a></p>'));
  // the line sits under the send button, and editing a listing hides it with the agent box
  assert.ok(html.indexOf('id="ai-or"') > html.indexOf('id="send"') && html.indexOf('id="ai-or"') < html.indexOf("</form>"));
  assert.match(html, /\$\("ai"\)\.hidden = \$\("ai-or"\)\.hidden = true/);
});

test("/agents shows the same ready-to-paste prompt", async () => {
  const html = await (await as("/agents", CHROME)).text();
  assert.ok(html.includes(`<code>${PROMPT}</code>`));
  assert.match(html, /Open your project&#39;s folder in Claude Code, Codex, Cursor or any coding agent, and paste the prompt above\./);
});

test("agentPageReader tells a named AI, a person's browser and an unnamed client apart, and skips search engines", async () => {
  const { agentPageReader } = await import("../src/ai.js");
  assert.deepEqual(agentPageReader(CLAUDE_USER), { who: "claude", asked: true });
  assert.deepEqual(agentPageReader(GPTBOT), { who: "chatgpt", asked: false });
  assert.deepEqual(agentPageReader(CHROME), { who: "person", asked: true });
  assert.deepEqual(agentPageReader("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"), { who: "person", asked: true });
  assert.deepEqual(agentPageReader("python-requests/2.32"), { who: "other", asked: true });
  assert.deepEqual(agentPageReader(""), { who: "other", asked: true });
  assert.equal(agentPageReader(GOOGLEBOT), null);
  assert.equal(agentPageReader("Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"), null);
  assert.equal(agentPageReader("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36"), null);
});
