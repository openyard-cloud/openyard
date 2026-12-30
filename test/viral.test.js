// Helping makers share (OY-3): ISO weeks and the frozen weekly top (src/top.js), the two badges and
// the embed card, the share kit and its owns() gate, ?ref= counting, and milestone emails (src/email.js)
// sent once, with consent, behind the important mail. Runs the real worker against SQLite: npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { d1 } from "./d1.js";
import worker from "../src/worker.js";
import { isoWeek, parseWeek, weeksIn, prevWeek, nextWeek, weekOf, weekLabel, rankWeek, freeze, frozen } from "../src/top.js";
import { post, fullPost, shareLinks, snippets, kitHtml, listedBadge, topBadge, emailShare, embedPage, REFS } from "../src/share.js";
import * as mail from "../src/email.js";

const ORIGIN = "https://openyard.cloud", DAY = 86400000;
globalThis.fetch = async () => new Response("", { status: 404 }); // Resend, GitHub, IndexNow: nothing leaves the test

let env, pending;
const ctx = { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) };
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const sql = (q, ...a) => env.DB.sqlite.prepare(q).all(...a).map(r => ({ ...r }));
const run = (q, ...a) => env.DB.sqlite.prepare(q).run(...a);
async function call(req) {
  const res = await worker.fetch(req, env, ctx);
  await Promise.all(pending.splice(0));
  return res;
}
const get = (path, cookie) => call(new Request(ORIGIN + path, { headers: { "User-Agent": "Mozilla/5.0", ...(cookie ? { Cookie: cookie } : {}) } }));
const postJson = (path, body, cookie, ip = "198.51.100.7") => call(new Request(ORIGIN + path, { method: "POST", body: JSON.stringify(body),
  headers: { Origin: ORIGIN, "Content-Type": "application/json", "User-Agent": "Mozilla/5.0", "CF-Connecting-IP": ip, ...(cookie ? { Cookie: cookie } : {}) } }));
async function user(id, login, { emailOk = 0, provider = "github", lang = "en" } = {}) {
  const now = Date.now();
  run("INSERT INTO users (id, login, email, provider, created_at, seen_at, email_ok, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, login, `${login}@example.com`, provider, now, now, emailOk, lang);
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", await sha256(`tok-${login}`), id, now + DAY);
  return `oy_s=tok-${login}`;
}
const project = (slug, o = {}) => {
  const cols = { slug, name: o.name || slug, type: "app", kinds: '["people"]', status: o.status || "live", tagline: JSON.stringify(o.tagline || { en: "Makes pictures from words" }), description: '{"en":"x"}',
    url: `https://${slug}.example`, added: o.added || "2026-01-05", created_at: Date.now() - 30 * DAY, updated_at: Date.now(), owner_id: o.owner ?? null, maintainers: JSON.stringify(o.maintainers || []),
    contact_email: o.contact ?? null, contact_ok: o.contactOk ?? 1, contact_lang: o.lang || "en", hidden: o.hidden || 0 };
  run(`INSERT INTO projects (${Object.keys(cols).join(", ")}) VALUES (${Object.keys(cols).map(() => "?").join(", ")})`, ...Object.values(cols));
};
const like = (slug, uid, at) => run("INSERT INTO likes (slug, user_id, created_at) VALUES (?, ?, ?)", slug, uid, at);
const views = (slug, day, n) => run("INSERT INTO views (slug, day, n) VALUES (?, ?, ?)", slug, day, n);
const outbox = () => sql("SELECT kind, subject, html, text, low, contact_slug, user_id FROM outbox ORDER BY id");

beforeEach(() => {
  env = { DB: d1(), ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) }, RESEND_API_KEY: "re_test", EMAIL_FROM: "OpenYard <hello@openyard.cloud>" };
  pending = [];
});

// ---------- ISO weeks ----------

test("ISO weeks: the week a moment falls in, across the year end", () => {
  const at = s => isoWeek(Date.parse(s)).key;
  assert.equal(at("2026-12-16T12:00:00Z"), "2026-W51");
  assert.equal(at("2026-12-14T00:00:00Z"), "2026-W51"); // Monday 00:00 UTC starts the week
  assert.equal(at("2026-12-13T23:59:59Z"), "2026-W50"); // Sunday night is still the week before
  assert.equal(at("2026-12-31T12:00:00Z"), "2026-W53"); // 2026 starts on a Thursday: it has 53 weeks
  assert.equal(at("2027-01-01T12:00:00Z"), "2026-W53"); // the first days of 2027 belong to 2026's last week
  assert.equal(at("2027-01-03T23:59:59Z"), "2026-W53");
  assert.equal(at("2027-01-04T00:00:00Z"), "2027-W01");
  assert.equal(at("2024-12-30T08:00:00Z"), "2025-W01"); // and the last days of 2024 belong to 2025's first
  assert.equal(at("2021-01-03T08:00:00Z"), "2020-W53");
  assert.equal(weeksIn(2026), 53);
  assert.equal(weeksIn(2025), 52);
  assert.equal(weeksIn(2020), 53);
});

test("ISO weeks: keys read back to their Monday-to-Monday range, bad ones are refused", () => {
  const w = parseWeek("2026-W53");
  assert.equal(new Date(w.start).toISOString(), "2026-12-28T00:00:00.000Z");
  assert.equal(new Date(w.end).toISOString(), "2027-01-04T00:00:00.000Z");
  assert.equal(w.first, "2026-12-28");
  assert.equal(w.last, "2027-01-03");
  assert.equal(parseWeek("2025-W01").first, "2024-12-30");
  for (const bad of ["2025-W53", "2026-W00", "2026-W54", "2026-W5", "2026W51", "x", "", null]) assert.equal(parseWeek(bad), null, String(bad));
  assert.equal(nextWeek(w).key, "2027-W01");
  assert.equal(prevWeek(parseWeek("2027-W01")).key, "2026-W53");
  assert.equal(prevWeek(parseWeek("2025-W01")).key, "2024-W52");
  assert.equal(weekOf(Date.parse("2027-01-02T10:00:00Z")).key, "2026-W53");
  assert.deepEqual(weekLabel(parseWeek("2026-W51")), ["Dec 14 – 20, 2026", "14–20/12/2026"]);
  assert.deepEqual(weekLabel(w), ["Dec 28, 2026 – Jan 3, 2027", "28/12/2026 – 3/1/2027"]);
});

// ---------- ranking and freezing ----------

test("a week is ranked by its own activity with Trending's weights, frozen once, and never changes after", async () => {
  const w = parseWeek("2026-W50"), mid = w.start + 2 * DAY, after = w.end + DAY;
  for (const s of ["alpha", "beta", "gamma", "quiet"]) project(s);
  for (let i = 1; i <= 5; i++) await user(100 + i, `fan${i}`);
  like("alpha", 101, mid); like("alpha", 102, mid); // 4
  views("beta", "2026-12-08", 30); // capped at 6
  like("gamma", 103, mid); views("gamma", "2026-12-09", 2); // 2 + 1
  like("quiet", 104, w.start - 1); views("quiet", "2026-12-14", 9); // all outside the week
  run("INSERT INTO comments (slug, user_id, body, created_at) VALUES ('alpha', 105, 'nice', ?)", mid); // +2
  const ranks = await rankWeek(env, w);
  assert.deepEqual(ranks.map(r => [r.rank, r.slug, r.score]), [[1, "alpha", 6], [2, "beta", 6], [3, "gamma", 3]]); // tie: more likes first
  assert.equal(await freeze(env, parseWeek("2026-W51"), Date.parse("2026-12-16T00:00:00Z")), null); // a running week never freezes

  const got = await freeze(env, w, after);
  assert.equal(got.length, 3);
  assert.equal(await freeze(env, w, after + DAY), null); // once
  // activity after the week, or a late like dated inside it, does not move the frozen ranks
  like("gamma", 101, mid); like("gamma", 102, mid); like("gamma", 104, mid);
  const f = await frozen(env, "2026-W50");
  assert.equal(f.row.entries, 3);
  assert.deepEqual(f.ranks.map(r => [r.rank, r.slug, r.score, r.likes]), [[1, "alpha", 6, 2], [2, "beta", 6, 0], [3, "gamma", 3, 1]]);
  assert.equal((await rankWeek(env, w))[0].slug, "gamma"); // live numbers changed, the frozen week did not
});

test("the cron freezes the week that just ended, tells its top 10 once, and the page shows it as final", async () => {
  const w = parseWeek("2026-W50");
  await user(1, "ana", { emailOk: 1 });
  project("alpha", { owner: 1 });
  project("beta", { contact: "bo@example.com" });
  await user(2, "fan");
  like("alpha", 2, w.start + DAY); views("beta", "2026-12-09", 4);
  const monday = Date.parse("2026-12-14T00:17:00Z");
  await worker.scheduled({ scheduledTime: monday }, env, ctx); await Promise.all(pending.splice(0));
  assert.deepEqual(sql("SELECT week, rank, slug FROM top_ranks").map(r => [r.week, r.rank, r.slug]), [["2026-W50", 1, "alpha"], ["2026-W50", 2, "beta"]]);
  assert.deepEqual(sql("SELECT slug, kind FROM milestones WHERE kind LIKE 'top%' ORDER BY slug, kind").map(r => `${r.slug}:${r.kind}`), ["alpha:top10", "alpha:top3", "beta:top10", "beta:top3"]);
  const sent = outbox().filter(m => m.subject.includes("of the week"));
  assert.deepEqual(sent.map(m => m.subject).sort(), ["alpha is #1 of the week", "beta is #2 of the week"]);
  assert.ok(sent.every(m => m.low === 1));
  assert.match(sent[0].html, /badge\/top\//); // the award badge snippet
  // the next hourly run changes nothing and sends nothing
  await worker.scheduled({ scheduledTime: monday + 3600000 }, env, ctx); await Promise.all(pending.splice(0));
  assert.equal(outbox().filter(m => m.subject.includes("of the week")).length, 2);

  sql("UPDATE top_ranks SET stars = 3 WHERE slug = 'alpha'"); // 3 new that week
  sql("INSERT INTO stats (slug, stars, updated_at) VALUES ('alpha', 1234, 1)"); // 1,234 in all
  const r = await get("/top/2026-W50");
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Final: these ranks never change/);
  // the star count is the repository's total, as GitHub shows it; a project without one shows none
  assert.match(html, /title="GitHub stars"[^>]*>.*?<b>1\.2k<\/b>/);
  assert.equal((html.match(/title="GitHub stars"/g) || []).length, 1);
  assert.match(html, /Likes, comments and visits count that week only/);
  assert.match(html, /href="\/p\/alpha\?ref=top"/);
  assert.match(r.headers.get("Cache-Control"), /public/);
});

test("/top goes to this week once three projects are active, else to the last finished week; weeks out of range go back", async () => {
  const now = Date.now(), cur = weekOf(now);
  for (const s of ["a1", "a2", "a3"]) project(s);
  let r = await get("/top");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("Location"), `${ORIGIN}/top/${prevWeek(cur).key}`);
  for (const s of ["a1", "a2", "a3"]) views(s, new Date(now).toISOString().slice(0, 10), 1);
  env = { ...env, DB: d1() }; // the live ranking is kept five minutes per database: use a fresh one
  for (const s of ["a1", "a2", "a3"]) { project(s); views(s, new Date(now).toISOString().slice(0, 10), 1); }
  r = await get("/top");
  assert.equal(r.headers.get("Location"), `${ORIGIN}/top/${cur.key}`);
  const live = await get(`/top/${cur.key}`);
  assert.equal(live.status, 200);
  assert.match(await live.text(), /Live: ranks freeze/);
  assert.equal((await get(`/top/${nextWeek(cur).key}`)).status, 302); // the future
  assert.equal((await get("/top/1999-W01")).status, 302); // before the first listing
});

// ---------- badges ----------

test("badge SVGs: likes or this week's rank, and the weekly award", () => {
  assert.match(listedBadge(0), /aria-label="openyard: listed"/);
  assert.match(listedBadge(1), />1 like</);
  assert.match(listedBadge(12), />12 likes</);
  assert.match(listedBadge(12, 3), />#3 this week</);
  const top = topBadge(1, "2026-W51");
  assert.match(top, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="20" role="img"/);
  assert.match(top, /<title>openyard 2026-W51: #1 of the week<\/title>/);
  assert.match(top, /fill="#c99400"/);
  assert.match(topBadge(3, "2026-W51"), /#3 of the week/);
  assert.match(topBadge(null), /openyard: weekly top/);
  assert.match(topBadge(5, "2026-W51"), /weekly top/); // only a top 3 is an award
  for (const s of [listedBadge(12, 3), top]) assert.doesNotMatch(s, /<script|on\w+=/);
});

test("badge routes: the like count, this week's rank, the award after a frozen top 3, and a grey 404 without one", async () => {
  project("alpha"); project("beta");
  await user(2, "fan"); await user(3, "fan2");
  like("alpha", 2, Date.now() - 30 * DAY); like("alpha", 3, Date.now() - 30 * DAY);
  let r = await get("/badge/listed/alpha.svg");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Content-Type"), "image/svg+xml");
  assert.equal(r.headers.get("Cache-Control"), "public, max-age=3600");
  assert.equal(r.headers.get("Content-Security-Policy"), "default-src 'none'");
  assert.match(await r.text(), /2 likes/);
  assert.equal((await get("/badge/listed/nope.svg")).status, 404);

  r = await get("/badge/top/alpha.svg");
  assert.equal(r.status, 404);
  assert.match(await r.text(), /weekly top/);
  const w = parseWeek("2026-W40");
  views("alpha", w.first, 3);
  await freeze(env, w, w.end + 1);
  r = await get("/badge/top/alpha.svg");
  assert.equal(r.status, 200);
  assert.match(await r.text(), /openyard 2026-W40: #1 of the week/);

  // in this week's top 10 the listed badge shows the rank instead of the likes
  env = { ...env, DB: d1() }; project("beta");
  views("beta", new Date().toISOString().slice(0, 10), 2);
  assert.match(await (await get("/badge/listed/beta.svg")).text(), /#1 this week/);
});

// ---------- share links ----------

test("share links and snippets: names with quotes, & and Vietnamese letters are encoded and escaped", () => {
  const p = { slug: "tom-jerry", name: `Tom & "Jerry's" Bếp`, tagline: { en: "Cook <fast> & cheap.", vi: "Nấu ăn nhanh & rẻ." } };
  assert.equal(post(p, "en"), `I just put Tom & "Jerry's" Bếp on OpenYard: Cook <fast> & cheap. It's free. Try it and tell me what you think.`);
  assert.equal(post(p, "vi"), `Mình vừa đưa Tom & "Jerry's" Bếp lên OpenYard: Nấu ăn nhanh & rẻ. Miễn phí, mọi người dùng thử rồi góp ý giúp mình nhé.`);
  assert.equal(fullPost(p, "en").split("\n")[1], `${ORIGIN}/p/tom-jerry?ref=post`);
  const links = Object.fromEntries(shareLinks(p, "vi").map(l => [l.id, new URL(l.href)]));
  assert.deepEqual(Object.keys(links), ["x", "facebook", "linkedin", "reddit", "hn", "threads", "bluesky"]);
  assert.equal(links.x.searchParams.get("text"), post(p, "vi"));
  assert.equal(links.x.searchParams.get("url"), `${ORIGIN}/p/tom-jerry?ref=x`);
  assert.equal(links.facebook.searchParams.get("u"), `${ORIGIN}/p/tom-jerry?ref=facebook`);
  assert.equal(links.linkedin.searchParams.get("url"), `${ORIGIN}/p/tom-jerry?ref=linkedin`);
  assert.equal(links.reddit.searchParams.get("title"), `Tom & "Jerry's" Bếp: Nấu ăn nhanh & rẻ`);
  assert.equal(links.hn.searchParams.get("t"), `Show HN: Tom & "Jerry's" Bếp – Cook <fast> & cheap`); // English only
  assert.equal(links.hn.searchParams.get("u"), `${ORIGIN}/p/tom-jerry?ref=hn`); // no site of its own: its OpenYard page
  const own = Object.fromEntries(shareLinks({ ...p, url: "https://tomjerry.example/?a=1&b=2" }, "en").map(l => [l.id, new URL(l.href)]));
  assert.equal(own.hn.searchParams.get("u"), "https://tomjerry.example/?a=1&b=2"); // Show HN wants the project itself
  assert.equal(own.reddit.searchParams.get("url"), "https://tomjerry.example/?a=1&b=2");
  assert.equal(own.x.searchParams.get("url"), `${ORIGIN}/p/tom-jerry?ref=x`);
  assert.equal(links.threads.searchParams.get("text"), `${post(p, "vi")}\n${ORIGIN}/p/tom-jerry?ref=threads`);
  assert.equal(links.bluesky.searchParams.get("text"), `${post(p, "vi")}\n${ORIGIN}/p/tom-jerry?ref=bluesky`);
  for (const l of shareLinks(p, "en")) { assert.doesNotMatch(l.href, /[ "<>&]{2}|[ "<>]/); assert.ok(REFS.has(l.id)); }
  assert.ok(shareLinks({ ...p, name: "N".repeat(40), tagline: { en: "T".repeat(80) } }, "en").find(l => l.id === "hn").href.length < 400);

  const sn = snippets(p, { rank: 2, week: "2026-W51" });
  assert.equal(sn.listed.md, `[![Listed on OpenYard](${ORIGIN}/badge/listed/tom-jerry.svg)](${ORIGIN}/p/tom-jerry?ref=badge)`);
  assert.match(sn.top.html, /alt="#2 of the week on OpenYard"/);
  assert.match(sn.embed, /title="Tom &amp; &quot;Jerry&#39;s&quot; Bếp on OpenYard"/);
  assert.match(sn.embed, /sandbox="allow-popups allow-popups-to-escape-sandbox"/);

  // in the kit's HTML nothing breaks out of an attribute or a tag
  const html = kitHtml(p, { top: { rank: 2, week: "2026-W51" }, refs: [{ ref: "x", n: 3 }] });
  assert.doesNotMatch(html, /<fast>|Jerry's"/);
  assert.match(html, /Cook &lt;fast&gt; &amp; cheap/);
  assert.ok(html.includes(`href="https://x.com/intent/post?text=`), "X link");
  assert.ok(!/href="[^"]*"[^ >]/.test(html.replace(/href="[^"]*"( |>)/g, "")), "every href attribute closes cleanly");
  const em = emailShare({ lang: "vi" }, p);
  assert.match(em.html, /Nấu ăn nhanh &amp; rẻ/);
  assert.match(em.text, /\?ref=email/);
});

// ---------- the share kit is for the people who can edit ----------

test("the share kit shows on the project page only for its owner or a listed GitHub maker, and that copy is never cached for others", async () => {
  const ana = await user(1, "ana"), bo = await user(2, "bo"), cy = await user(3, "cy", { provider: "email" });
  project("alpha", { owner: 1, maintainers: ["bo"] });
  project("other", { owner: 3, maintainers: ["cy"] });
  const visitor = await get("/p/alpha");
  assert.doesNotMatch(await visitor.text(), /id="share-kit"|\/kit\.js/);
  assert.equal(visitor.headers.get("Cache-Control"), "public, max-age=120");
  for (const who of [ana, bo]) {
    const r = await get("/p/alpha", who);
    const html = await r.text();
    assert.match(html, /id="share-kit"/);
    assert.match(html, /<script src="\/kit\.js" defer>/);
    assert.equal(r.headers.get("Cache-Control"), "private, no-store");
  }
  assert.doesNotMatch(await (await get("/p/alpha", cy)).text(), /id="share-kit"/); // signed in, not a maker
  // an email account named like a GitHub maker is not that maker
  assert.match(await (await get("/p/other", cy)).text(), /id="share-kit"/); // owns it
  assert.doesNotMatch(await (await get("/p/other", bo)).text(), /id="share-kit"/);

  assert.equal((await get("/api/kit/alpha")).status, 403);
  assert.equal((await get("/api/kit/alpha", cy)).status, 403);
  const k = await get("/api/kit/alpha", ana);
  assert.equal(k.status, 200);
  assert.equal(k.headers.get("Cache-Control"), "private, no-store");
  const kit = (await k.json()).html;
  assert.match(kit, /Share kit.*Tell people it/s);
  // the maker's ask for their AI (OY-13) is in the kit, in both languages, and replaces the visitors' one
  assert.match(kit, /data-copy-vi="Tôi có dự án https:\/\/openyard\.cloud\/p\/alpha [^"]*related\?slug=alpha&amp;ask=maker[^"]*" data-copy="I listed https:\/\/openyard\.cloud\/p\/alpha /);
  assert.doesNotMatch(await (await get("/p/alpha", ana)).text(), /class="box askai/);
  const js = await get("/kit.js");
  assert.match(js.headers.get("Content-Type"), /javascript/);
});

// ---------- where visits came from ----------

test("?ref= is counted per project, day and ref for the maker's stats, once per visitor, never for makers or unknown refs, never in Trending", async () => {
  const ana = await user(1, "ana");
  project("alpha", { owner: 1 });
  const view = (body, cookie, ip) => postJson("/api/view", body, cookie, ip);
  await view({ slug: "alpha", ref: "x" });
  await view({ slug: "alpha", ref: "x" }); // the same visitor again today
  await view({ slug: "alpha", ref: "x" }, null, "198.51.100.8");
  await view({ slug: "alpha", ref: "reddit" });
  await view({ slug: "alpha", ref: "ana@example.com" }, null, "198.51.100.9"); // not a ref we hand out
  await view({ slug: "alpha", ref: "x" }, ana, "198.51.100.10"); // its maker
  const day = new Date().toISOString().slice(0, 10);
  assert.deepEqual(sql("SELECT ref, day, n FROM refs ORDER BY ref"), [{ ref: "reddit", day, n: 1 }, { ref: "x", day, n: 2 }]);
  assert.equal(sql("SELECT SUM(n) AS n FROM views")[0].n, 3); // views count as before: once per visitor and day
  const { projects } = await (await get("/api/projects")).json();
  const a = projects.find(p => p.slug === "alpha");
  assert.equal(a.views_7d, 3);
  // the maker sees them in the kit
  assert.match((await (await get("/api/kit/alpha", ana)).json()).html, /Visits from shared links.*X<b>2<\/b>.*Reddit<b>1<\/b>/s);
});

// ---------- AI reads (OY-5) ----------

test("AI reads: assistants that read a page, its .md twin or MCP search are counted apart for the maker, never as views, clicks or Trending", async () => {
  const ana = await user(1, "ana");
  project("alpha", { owner: 1 });
  project("beta", { tagline: { en: "Makes pictures from words too" } });
  const as = (path, ua, ip = "203.0.113.5", init = {}) => call(new Request(ORIGIN + path, { ...init, headers: { "User-Agent": ua, "CF-Connecting-IP": ip, ...(init.headers || {}) } }));
  const CLAUDE = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)";
  const PPLX = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)";
  const GPTBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";
  // a person asked Claude twice from one place, once from another: two reads
  await as("/p/alpha", CLAUDE); await as("/p/alpha", CLAUDE); await as("/p/alpha.md", CLAUDE, "203.0.113.6");
  // a crawler counts once a day wherever it comes from
  await as("/p/alpha", GPTBOT, "203.0.113.7"); await as("/p/alpha", GPTBOT, "203.0.113.8");
  // a coding agent fetching the .md with curl is "other"; Googlebot on the .md and a browser on the page are not AI reads
  await as("/p/alpha.md", "curl/8.7.1"); await as("/p/alpha.md", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"); await as("/p/alpha", "Mozilla/5.0 (Macintosh)");
  // Perplexity-User says no "bot": its click on Open and its view are still not counted
  const go = await as("/go/alpha", PPLX);
  assert.equal(go.status, 302);
  await call(new Request(`${ORIGIN}/api/view`, { method: "POST", body: JSON.stringify({ slug: "alpha" }), headers: { Origin: ORIGIN, "Content-Type": "application/json", "User-Agent": PPLX, "CF-Connecting-IP": "203.0.113.9" } }));
  assert.equal(sql("SELECT COUNT(*) AS n FROM clicks")[0].n, 0);
  assert.equal(sql("SELECT COUNT(*) AS n FROM views")[0].n, 0);
  // search_projects over MCP: every project it returns was seen by an agent, once per connection and day
  const rpc = () => as("/mcp", "node", "203.0.113.10", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_projects", arguments: { query: "pictures" } } }), headers: { "Content-Type": "application/json", Accept: "application/json" } });
  assert.equal((await (await rpc()).json()).result.structuredContent.total, 2);
  await rpc();
  const day = new Date().toISOString().slice(0, 10);
  assert.deepEqual(sql("SELECT slug, who, n FROM ai_reads WHERE day = ? ORDER BY slug, who", day),
    [{ slug: "alpha", who: "chatgpt", n: 1 }, { slug: "alpha", who: "claude", n: 2 }, { slug: "alpha", who: "mcp", n: 1 }, { slug: "alpha", who: "other", n: 1 }, { slug: "beta", who: "mcp", n: 1 }]);
  const a = (await (await get("/api/projects")).json()).projects.find(p => p.slug === "alpha");
  assert.equal(a.views_7d, 0);
  assert.equal(a.buzz, 0);
  // the maker sees them in the kit, the most first, with the total
  const html = (await (await get("/api/kit/alpha", ana)).json()).html;
  assert.match(html, /AI assistants that read it.*Read 5 times by AI assistants.*Claude<b>2<\/b>/s);
  assert.match(html, /AI agents \(MCP\)<\/span><b>1<\/b>/);
  assert.match(html, /data-vi="AI đã đọc 5 lần/);
  // a listing nobody's AI has read shows no empty block
  const bo = await user(2, "bo"); project("gamma", { owner: 2 });
  assert.doesNotMatch((await (await get("/api/kit/gamma", bo)).json()).html, /AI assistants that read it/);
});

test("aiReader names the assistant and tells a person's question from a crawler", async () => {
  const { aiReader } = await import("../src/ai.js");
  assert.deepEqual(aiReader("Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)"), { who: "chatgpt", asked: true });
  assert.deepEqual(aiReader("Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"), { who: "claude", asked: false });
  assert.deepEqual(aiReader("meta-externalfetcher/1.1"), { who: "meta", asked: true });
  assert.equal(aiReader("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), null);
  assert.equal(aiReader("python-httpx/0.27"), null); // only on a .md twin is an unnamed client an AI tool
  assert.deepEqual(aiReader("python-httpx/0.27", true), { who: "other", asked: true });
  assert.equal(aiReader("Slackbot-LinkExpanding 1.0", true), null);
  assert.equal(aiReader("", true), null);
});

// ---------- the embed card ----------

test("the embed card can be framed anywhere and runs no script", async () => {
  project("alpha", { name: `A "quoted" <name>` });
  const r = await get("/embed/alpha");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("X-Frame-Options"), null);
  const csp = r.headers.get("Content-Security-Policy");
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /frame-ancestors/);
  assert.doesNotMatch(csp, /script-src/);
  const html = await r.text();
  assert.doesNotMatch(html, /<script|\son\w+=/i);
  assert.match(html, /A &quot;quoted&quot; &lt;name&gt;/);
  assert.match(html, /href="https:\/\/openyard\.cloud\/p\/alpha\?ref=embed" target="_blank" rel="noopener"/);
  assert.match(embedPage({ slug: "a", name: "a", tagline: { en: "x" } }, 0, "dark"), /--bg:#141417/);
  assert.equal((await get("/embed/nope")).status, 404);
});

// ---------- milestones ----------

test("like milestones: the first like and 10 likes, once per project, from people other than its makers, as low-priority mail", async () => {
  const ana = await user(1, "ana", { emailOk: 1 });
  project("alpha", { owner: 1, maintainers: ["ana"], contact: "ana@example.com" });
  const fans = [];
  for (let i = 0; i < 11; i++) fans.push(await user(100 + i, `fan${i}`));
  await postJson("/api/likes", { slug: "alpha" }, ana); // its own maker: not a milestone
  assert.equal(sql("SELECT COUNT(*) AS n FROM milestones WHERE slug = 'alpha'")[0].n, 0);
  await postJson("/api/likes", { slug: "alpha" }, fans[0]);
  let m = outbox().filter(x => x.kind === "milestone");
  assert.equal(m.length, 1); // one address: the account and the contact are the same person
  assert.equal(m[0].subject, "alpha got its first like, from @fan0");
  assert.equal(m[0].low, 1);
  assert.match(m[0].html, /x\.com\/intent\/post/);
  assert.match(m[0].html, /badge\/listed\/alpha\.svg/);
  // unlike and like again: no second email
  await postJson("/api/likes", { slug: "alpha" }, fans[0]);
  await postJson("/api/likes", { slug: "alpha" }, fans[0]);
  assert.equal(outbox().filter(x => x.kind === "milestone").length, 1);
  for (let i = 1; i < 10; i++) await postJson("/api/likes", { slug: "alpha" }, fans[i]);
  m = outbox().filter(x => x.kind === "milestone");
  assert.deepEqual(m.map(x => x.subject), ["alpha got its first like, from @fan0", "alpha reached 10 likes"]);
  await postJson("/api/likes", { slug: "alpha" }, fans[10]);
  assert.equal(outbox().filter(x => x.kind === "milestone").length, 2);
  // a project that passes several steps at once hears about the highest only
  project("beta", { contact: "bo@example.com" });
  for (let i = 0; i < 10; i++) like("beta", 100 + i, Date.now());
  assert.equal(await mail.likeMilestone(env, "beta"), 10);
  assert.deepEqual(outbox().filter(x => x.contact_slug === "beta").map(x => x.subject), ["beta reached 10 likes"]);
  assert.deepEqual(sql("SELECT kind FROM milestones WHERE slug = 'beta' ORDER BY kind").map(r => r.kind), ["like1", "like10"]);
});

test("milestones follow consent and language: recorded once, mailed only to who still wants email, in their language", async () => {
  project("quiet", { contact: "q@example.com", contactOk: 0 });
  project("viet", { contact: "v@example.com", lang: "vi", tagline: { vi: "Nhật ký ruộng lúa" } });
  await user(5, "fan");
  like("quiet", 5, Date.now()); like("viet", 5, Date.now());
  assert.equal(await mail.likeMilestone(env, "quiet"), 1);
  assert.equal(await mail.likeMilestone(env, "viet"), 1);
  assert.equal(outbox().filter(x => x.contact_slug === "quiet").length, 0); // no consent: nothing queued
  assert.equal(sql("SELECT COUNT(*) AS n FROM milestones WHERE slug = 'quiet'")[0].n, 1); // but it happened
  const [v] = outbox().filter(x => x.contact_slug === "viet");
  assert.equal(v.subject, "viet có lượt thích đầu tiên, từ @fan");
  assert.match(v.html, /Mình vừa đưa viet lên OpenYard: Nhật ký ruộng lúa/);
  assert.match(v.html, /Huỷ nhận email/);
  // consent withdrawn after queueing: drain drops it
  run("UPDATE projects SET contact_ok = 0 WHERE slug = 'viet'");
  globalThis.fetch = async () => new Response("{}", { status: 200 });
  try { await mail.drain(env, 10); } finally { globalThis.fetch = async () => new Response("", { status: 404 }); }
  assert.deepEqual(sql("SELECT error, sent_at FROM outbox WHERE contact_slug = 'viet'"), [{ error: "no consent", sent_at: null }]);
});

test("milestones passed before this shipped count as sent, so launch day sends no old news", async () => {
  env = { ...env, DB: d1({ "0032_viral.sql": db => {
    for (let i = 0; i < 12; i++) db.prepare("INSERT INTO likes (slug, user_id, created_at) VALUES ('old', ?, 1)").run(200 + i);
    db.prepare("INSERT INTO comments (slug, user_id, body, created_at) VALUES ('old', 200, 'hi', 1)").run();
    db.prepare("INSERT INTO comments (slug, user_id, body, created_at) VALUES ('t-4', 200, 'hi', 1)").run();
  } }) };
  assert.deepEqual(sql("SELECT slug, kind, at FROM milestones ORDER BY kind"), [{ slug: "old", kind: "comment1", at: 0 }, { slug: "old", kind: "like1", at: 0 }, { slug: "old", kind: "like10", at: 0 }]);
  project("old", { contact: "o@example.com" });
  for (let i = 0; i < 12; i++) await user(200 + i, `early${i}`);
  assert.equal(await mail.likeMilestone(env, "old"), null); // 12 likes: 1 and 10 already passed
  assert.equal(outbox().length, 0);
});

test("the first comment is said in the comment email itself, never as a second email", async () => {
  const ana = await user(1, "ana", { emailOk: 1 }), bo = await user(2, "bo"), cy = await user(3, "cy");
  project("alpha", { owner: 1 });
  await postJson("/api/comments", { slug: "alpha", body: "I made this, ask me anything" }, ana); // its maker first
  assert.equal(outbox().length, 0);
  await postJson("/api/comments", { slug: "alpha", body: "Love it" }, bo);
  await postJson("/api/comments", { slug: "alpha", body: "Me too" }, cy);
  const m = outbox();
  assert.deepEqual(m.map(x => [x.kind, x.subject]), [["comment", "First comment on alpha, from bo"], ["comment", "cy commented on alpha"]]);
  assert.match(m[0].html, /x\.com\/intent\/post/);
  assert.doesNotMatch(m[1].html, /x\.com\/intent\/post/);
  assert.deepEqual(sql("SELECT kind FROM milestones WHERE slug = 'alpha'").map(r => r.kind), ["comment1"]);
});

test("milestone mail waits behind important mail and keeps room in the day's budget", async () => {
  await user(1, "ana", { emailOk: 1 });
  project("alpha", { owner: 1 });
  await user(2, "fan");
  like("alpha", 2, Date.now());
  await mail.likeMilestone(env, "alpha"); // low, queued first
  run("INSERT INTO outbox (dedupe, user_id, kind, subject, html, text, created_at) VALUES ('c1', 1, 'comment', 'A comment', '', '', ?)", Date.now());
  const sent = [];
  globalThis.fetch = async (u, o) => { sent.push(JSON.parse(o.body).subject); return new Response("{}", { status: 200 }); };
  try {
    await mail.drain({ ...env, EMAIL_DAILY_LIMIT: "100" }, 1);
    assert.deepEqual(sent, ["A comment"]); // the comment goes first though it was queued later
    // the day's budget nearly used up: 100, less 25 for sign-ins, less 20 kept for important mail
    for (let i = 0; i < 56; i++) run("INSERT INTO outbox (dedupe, user_id, kind, subject, html, text, created_at, sent_at) VALUES (?, 1, 'comment', 's', '', '', ?, ?)", `old${i}`, Date.now(), Date.now());
    assert.equal(await mail.drain({ ...env, EMAIL_DAILY_LIMIT: "100" }, 5), 0); // 57 sent: 18 left, not more than 20
    run("DELETE FROM outbox WHERE dedupe LIKE 'old%' AND dedupe > 'old53'");
    assert.equal(await mail.drain({ ...env, EMAIL_DAILY_LIMIT: "100" }, 5), 1); // 54 sent: 21 left, the milestone goes
    assert.deepEqual(sent, ["A comment", "alpha got its first like, from @fan"]);
  } finally { globalThis.fetch = async () => new Response("", { status: 404 }); }
});

test("the daily likes note skips a project whose like milestone email went out that day", async () => {
  await user(1, "ana", { emailOk: 1 });
  project("alpha", { owner: 1 }); project("beta", { owner: 1 });
  await user(2, "fan");
  like("alpha", 2, Date.now() - 3600000); like("beta", 2, Date.now() - 3600000);
  await mail.likeMilestone(env, "alpha");
  run("INSERT OR IGNORE INTO milestones (slug, kind, at) VALUES ('beta', 'like1', 0)"); // beta's was long ago
  await mail.daily(env);
  assert.deepEqual(outbox().filter(x => x.kind === "likes").map(x => x.subject), ["fan liked beta"]);
});

test("the live email after publishing carries the share kit", async () => {
  await user(1, "ana", { emailOk: 1 });
  project("alpha", { owner: 1, contact: "ana@example.com" });
  await mail.live(env, "alpha", "/submit?edit=alpha#tok");
  const [m] = outbox();
  assert.equal(m.kind, "live");
  assert.match(m.html, /Tell people it is live/);
  assert.match(m.html, /bsky\.app\/intent\/compose/);
  assert.match(m.text, /news\.ycombinator\.com\/submitlink/);
});

test("sitemap and llms.txt list the weekly top", async () => {
  project("alpha");
  const w = parseWeek("2026-W40");
  views("alpha", w.first, 3);
  await freeze(env, w, w.end + 1);
  const sm = await (await get("/sitemap.xml")).text();
  assert.match(sm, /<loc>https:\/\/openyard\.cloud\/top\/2026-W40<\/loc>/);
  assert.match(sm, /<loc>https:\/\/openyard\.cloud\/vi\/top\/2026-W40<\/loc>/);
  assert.ok(sm.includes(`/top/${weekOf(Date.now()).key}</loc>`));
  const llms = await (await get("/llms.txt")).text();
  assert.match(llms, /\[Top of the week\]\(https:\/\/openyard\.cloud\/top\)/);
  assert.match(llms, /## Top of 2026-W40\n- #1 \[alpha\]/);
  const home = await (await get("/")).text();
  assert.match(home, /Top of 2026-W40/);
  assert.match(home, /href="\/top"/);
});
