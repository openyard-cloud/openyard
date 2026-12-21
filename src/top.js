// The weekly top: /top/<year>-W<week> (ISO weeks, Monday 00:00 UTC to the next Monday, the same
// days as the views and clicks tables), and /top, which goes to this week once three projects have
// some activity, else to the last finished week.
//
// A week is ranked by buzz(), the part of Trending that is the week's own activity (likes and
// people commenting count most, then clicks to the project and page views, capped, plus new GitHub
// stars, capped), without Trending's boost for new listings. A finished week is frozen once into
// top_weeks and top_ranks (the hourly cron, or the first visit to that week's page), and its ranks
// never change afterwards. The week that is still running is ranked live.
//
// Badges read the same data (worker.js): /badge/listed/<slug>.svg shows "#3 this week" while a
// project is in the running week's top 10, and /badge/top/<slug>.svg the best frozen rank in a top 3.
import { ORIGIN, esc, en, vi, t, ic, I, ARROW, abs } from "./pages.js";
import { page, hero, logoTag, crumbs } from "./hub.js";

const DAY = 86400000, WEEK = 7 * DAY;
export const TOP_N = 10;

// ---------- the score ----------
/** The week's activity alone, the same weights as Trending (worker.js trend() adds the new-listing
 * boost on top): a page view weighs as much as a click-through, views are capped at 6 (12 views,
 * as much as 3 likes) since they are the easiest to inflate, and new stars at 6. */
export const buzz = (s, clicks, talk, likes, views = 0) => likes * 2 + talk * 2 + clicks * 0.5 + Math.min(views * 0.5, 6) + (s ? Math.min(s.stars_7d * 2, 6) : 0);

// ---------- ISO weeks ----------
const day = ms => new Date(ms).toISOString().slice(0, 10);
/** The ISO week a moment falls in, in UTC: { year, week, key: "2026-W51" }. */
export function isoWeek(ms) {
  const d = new Date(ms), dow = (d.getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  const thursday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow + 3); // a week belongs to the year of its Thursday
  const year = new Date(thursday).getUTCFullYear();
  const week = 1 + Math.round((thursday - firstThursday(year)) / WEEK);
  return { year, week, key: weekKey(year, week) };
}
const firstThursday = year => { const j4 = Date.UTC(year, 0, 4); return j4 + (3 - (new Date(j4).getUTCDay() + 6) % 7) * DAY; }; // 4 January is always in week 1
export const weekKey = (year, week) => `${year}-W${String(week).padStart(2, "0")}`;
export const weeksIn = year => isoWeek(Date.UTC(year, 11, 28)).week; // 28 December is always in the last week
/** A week key read back: { key, year, week, start, end (the next Monday), first, last (YYYY-MM-DD) }, or null. */
export function parseWeek(key) {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(key || ""));
  if (!m) return null;
  const year = +m[1], week = +m[2];
  if (year < 2000 || year > 2999 || week < 1 || week > weeksIn(year)) return null;
  const start = firstThursday(year) - 3 * DAY + (week - 1) * WEEK;
  return { key: weekKey(year, week), year, week, start, end: start + WEEK, first: day(start), last: day(start + WEEK - DAY) };
}
export const weekOf = ms => parseWeek(isoWeek(ms).key);
export const prevWeek = w => weekOf(w.start - DAY);
export const nextWeek = w => weekOf(w.end);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 14 – 20, 2026" and "14–20/12/2026", or across months and years. */
export function weekLabel(w) {
  const a = new Date(w.start), b = new Date(w.end - DAY);
  const [am, ad, ay, bm, bd, by] = [a.getUTCMonth(), a.getUTCDate(), a.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), b.getUTCFullYear()];
  const enL = ay !== by ? `${MON[am]} ${ad}, ${ay} – ${MON[bm]} ${bd}, ${by}` : am !== bm ? `${MON[am]} ${ad} – ${MON[bm]} ${bd}, ${by}` : `${MON[am]} ${ad} – ${bd}, ${by}`;
  const viL = ay !== by ? `${ad}/${am + 1}/${ay} – ${bd}/${bm + 1}/${by}` : am !== bm ? `${ad}/${am + 1} – ${bd}/${bm + 1}/${by}` : `${ad}–${bd}/${bm + 1}/${by}`;
  return [enL, viL];
}

// ---------- ranking ----------
/** Every visible project's activity in week `w`, ranked; the first TOP_N with any activity. */
export async function rankWeek(env, w) {
  const { results } = await env.DB.prepare(`SELECT p.slug, p.name, p.status,
      (SELECT COALESCE(SUM(n), 0) FROM views v WHERE v.slug = p.slug AND v.day >= ?1 AND v.day <= ?2) AS views,
      (SELECT COALESCE(SUM(n), 0) FROM clicks c WHERE c.slug = p.slug AND c.day >= ?1 AND c.day <= ?2) AS clicks,
      (SELECT COUNT(*) FROM likes k WHERE k.slug = p.slug AND k.created_at >= ?3 AND k.created_at < ?4) AS likes,
      (SELECT COUNT(DISTINCT m.user_id) FROM comments m WHERE m.slug = p.slug AND m.deleted = 0 AND m.user_id != 0 AND m.created_at >= ?3 AND m.created_at < ?4) AS talk, -- people only, never id 0 (OY-11)
      (SELECT stars FROM star_history h WHERE h.slug = p.slug AND h.day <= ?2 ORDER BY h.day DESC LIMIT 1) AS s_end,
      (SELECT stars FROM star_history h WHERE h.slug = p.slug AND h.day < ?1 ORDER BY h.day DESC LIMIT 1) AS s_before,
      (SELECT stars FROM star_history h WHERE h.slug = p.slug AND h.day >= ?1 AND h.day <= ?2 ORDER BY h.day LIMIT 1) AS s_first
    FROM projects p WHERE p.hidden = 0`).bind(w.first, w.last, w.start, w.end).all();
  return results.map(r => {
    // new stars over the week, like stats.stars_7d: the count at its end less the count before it began
    const stars = r.s_end == null ? 0 : Math.max(0, r.s_end - (r.s_before ?? r.s_first ?? r.s_end));
    const score = Math.round(buzz({ stars_7d: stars }, r.clicks, r.talk, r.likes, r.views) * 10) / 10;
    return { slug: r.slug, name: r.name, soon: r.status === "soon", score, likes: r.likes, talk: r.talk, views: r.views, clicks: r.clicks, stars };
  }).filter(r => r.score > 0)
    // Trending's order: "coming soon" last, then the score; ties go to more likes, more people talking, then the name
    .sort((a, b) => a.soon - b.soon || b.score - a.score || b.likes - a.likes || b.talk - a.talk || a.name.localeCompare(b.name))
    .slice(0, TOP_N).map(({ soon, ...r }, i) => ({ ...r, rank: i + 1 }));
}

// The running week, ranked at most every five minutes per database (badges are asked for a lot).
const live = new WeakMap();
export async function liveRanks(env, now = Date.now()) {
  const w = weekOf(now), kept = live.get(env.DB);
  if (kept && kept.key === w.key && now - kept.at < 5 * 60000) return kept.ranks;
  const ranks = await rankWeek(env, w);
  live.set(env.DB, { key: w.key, at: now, ranks });
  return ranks;
}

/** A frozen week: { week row, ranks } or null. */
export async function frozen(env, key) {
  const row = await env.DB.prepare("SELECT * FROM top_weeks WHERE week = ?1").bind(key).first();
  if (!row) return null;
  const { results } = await env.DB.prepare("SELECT * FROM top_ranks WHERE week = ?1 ORDER BY rank").bind(key).all();
  return { row, ranks: results };
}

/** Freezes a finished week once. Returns its ranks if this call froze it, else null (not over yet,
 * or already frozen, maybe by another run at the same moment). */
export async function freeze(env, w, now = Date.now()) {
  if (!w || w.end > now) return null;
  if (await env.DB.prepare("SELECT 1 FROM top_weeks WHERE week = ?1").bind(w.key).first()) return null;
  const ranks = await rankWeek(env, w);
  const [first] = await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO top_weeks (week, starts_at, frozen_at, entries) VALUES (?1, ?2, ?3, ?4)").bind(w.key, w.start, now, ranks.length),
    ...ranks.map(r => env.DB.prepare("INSERT OR IGNORE INTO top_ranks (week, rank, slug, name, score, likes, talk, views, clicks, stars) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
      .bind(w.key, r.rank, r.slug, r.name, r.score, r.likes, r.talk, r.views, r.clicks, r.stars)),
  ]);
  return first.meta.changes ? ranks : null;
}

/** The first week worth a page: the week the oldest listing joined. */
export async function firstWeek(env) {
  const r = await env.DB.prepare("SELECT MIN(added) AS a FROM projects WHERE hidden = 0").first();
  return r?.a ? weekOf(Date.parse(r.a)) : null;
}

/** A project's best frozen rank in a week's top 3: { rank, week } or null (the best rank, then the latest week). */
export const bestTop3 = (env, slug) => env.DB.prepare("SELECT rank, week FROM top_ranks WHERE slug = ?1 AND rank <= 3 ORDER BY rank, week DESC LIMIT 1").bind(slug).first();

// ---------- the page ----------
const TOP_CSS = `
.wk{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:24px}
.wk>a,.wk>span{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--line2);font-size:14px;font-weight:500;color:var(--muted);transition:color .2s,background .2s}
.wk>a:hover{color:var(--ink);background:var(--bg2)}.wk .ar{width:14px;height:14px}.wk .prev .ar{transform:rotate(-135deg)}.wk .next .ar{transform:rotate(45deg)}
.wk .state{color:var(--ink);border-color:transparent;background:var(--bg2)}.wk .state i{width:8px;height:8px;border-radius:50%;background:#94a3b8}.wk .state.live i{background:#34d399;animation:ping 2.4s infinite}
.pod{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:end;margin:8px 0 14px}
.pod a{position:relative;display:flex;flex-direction:column;gap:10px;padding:22px;border-radius:24px;border:1px solid var(--line2);background:var(--solid);overflow:hidden;isolation:isolate;transition:transform .7s var(--ease),border-color .3s,box-shadow .5s}
.pod a::before{content:"";position:absolute;inset:-40% -30% auto auto;width:240px;height:240px;border-radius:50%;background:var(--m);opacity:.18;filter:blur(40px);z-index:-1;transition:opacity .5s}
.pod a:hover{transform:translateY(-5px);border-color:color-mix(in srgb,var(--m) 55%,var(--line2));box-shadow:0 30px 70px -36px var(--m)}.pod a:hover::before{opacity:.34}
.pod .r1{order:2;padding-top:30px;padding-bottom:30px}.pod .r2{order:1}.pod .r3{order:3}
.pod .r1{--m:#f5b301}.pod .r2{--m:#94a3b8}.pod .r3{--m:#cd7f4a}
.medal{position:absolute;top:16px;right:16px;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;font:700 17px Inter,sans-serif;color:#fff;background:radial-gradient(circle at 30% 25%,color-mix(in srgb,var(--m) 55%,#fff),var(--m) 60%);box-shadow:0 8px 20px -8px var(--m),inset 0 -2px 0 rgba(0,0,0,.12)}
.pod .r1 .medal{width:52px;height:52px;font-size:20px}
.pod .lg img,.pod .lg .ini{display:grid;place-items:center;width:60px;height:60px;border-radius:16px;object-fit:contain;background:#fff;padding:6px;box-shadow:0 0 0 1px var(--line),0 14px 34px -16px var(--c)}
.pod .lg img.full{object-fit:cover;padding:0}.pod .lg .ini{padding:0;background:var(--c);color:#fff;font-weight:700;font-size:20px}
.pod .r1 .lg img,.pod .r1 .lg .ini{width:76px;height:76px;border-radius:20px}
.pod h3{font-size:21px;letter-spacing:-.025em;padding-right:44px;overflow-wrap:anywhere}.pod .r1 h3{font-size:25px}
.pod p{margin:0;color:var(--muted);font-size:14.5px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.why{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:auto;padding-top:6px;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
.why span{display:inline-flex;align-items:center;gap:5px}.why .ic{width:14px;height:14px}.why b{color:var(--ink);font-weight:600}
.why .scr{margin-left:auto;font:600 12.5px "JetBrains Mono",ui-monospace,monospace;color:var(--ink);padding:2px 9px;border-radius:999px;background:var(--bg2)}
@media (max-width:760px){.pod{grid-template-columns:1fr}.pod .r1,.pod .r2,.pod .r3{order:0}.pod .r1{padding:24px 22px}}
.rk10{list-style:none;margin:0;padding:0;border:1px solid var(--line2);border-radius:20px;background:var(--solid);overflow:hidden}
.rk10 li+li{border-top:1px solid var(--line)}
.rk10 a{display:grid;grid-template-columns:32px 44px minmax(0,1fr) auto;gap:14px;align-items:center;padding:14px 18px;transition:background .2s}.rk10 a:hover{background:var(--bg2)}
.rk10 .n{font:600 15px Inter,sans-serif;color:var(--muted);text-align:center;font-variant-numeric:tabular-nums}
.rk10 .lg img,.rk10 .lg .ini{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;object-fit:contain;background:#fff;padding:4px;box-shadow:0 0 0 1px var(--line)}.rk10 .lg img.full{object-fit:cover;padding:0}.rk10 .lg .ini{padding:0;background:var(--c);color:#fff;font-weight:700;font-size:15px}
.rk10 b{font-size:15.5px;font-weight:600;letter-spacing:-.01em}.rk10 .tl3{margin:2px 0 0;color:var(--muted);font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rk10 .why{margin:0;padding:0;justify-content:flex-end}
@media (max-width:640px){.rk10 a{grid-template-columns:24px 40px minmax(0,1fr);gap:12px;padding:12px 14px}.rk10 .why{grid-column:3;justify-content:flex-start}.rk10 .why .scr{margin-left:0}}
.gone{opacity:.6}
.tsec{margin-top:56px}.tsec>h2{font-size:clamp(24px,2.8vw,32px);margin-bottom:8px}.tsec>.sub{color:var(--muted);margin:0 0 20px;max-width:44em}
.empty3{padding:44px 20px;text-align:center;border:1.5px dashed var(--line2);border-radius:24px;color:var(--muted)}.empty3 b{display:block;color:var(--ink);font-size:18px;margin-bottom:6px}
.how3{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}@media (max-width:860px){.how3{grid-template-columns:repeat(2,minmax(0,1fr))}}
.how3 div{padding:18px;border-radius:18px;border:1px solid var(--line2);background:var(--solid)}.how3 b{display:block;font-size:22px;letter-spacing:-.03em;font-variant-numeric:tabular-nums}.how3 span{display:block;font-size:13.5px;color:var(--muted);margin-top:4px;line-height:1.4}
.arch{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:10px}
.arch a{display:flex;flex-direction:column;gap:2px;padding:14px 16px;border-radius:16px;border:1px solid var(--line2);background:var(--solid);transition:border-color .2s,transform .5s var(--ease)}.arch a:hover{border-color:#f5b301;transform:translateY(-2px)}
.arch small{font:600 12px "JetBrains Mono",ui-monospace,monospace;color:var(--muted)}.arch b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.arch span{font-size:12.5px;color:var(--muted)}
.awd{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.awd img{height:20px}
`;

// a repository's total stars, as GitHub writes them: 717, 1.2k, 15k
const kilo = n => n < 1000 ? String(n) : n < 10000 ? `${(Math.floor(n / 100) / 10).toString()}k` : `${Math.floor(n / 1000)}k`;
const stat = (icon, n, label) => `<span title="${esc(label[0])}" data-vi-title="${esc(label[1])}">${ic(icon)}<b>${+n || 0}</b></span>`;
const why = r => `<span class="why">${stat(I.heart, r.likes, ["likes this week", "lượt thích tuần này"])}${stat(I.talk, r.talk, ["people commenting", "người bình luận"])}${stat(I.eye, (r.views || 0) + (r.clicks || 0), ["visits this week", "lượt ghé tuần này"])}${r.p?.stats?.stars != null ? `<span title="GitHub stars" data-vi-title="Sao GitHub">${ic(I.star)}<b>${kilo(r.p.stats.stars)}</b></span>` : ""}<span class="scr" title="Score" data-vi-title="Điểm">${r.score}</span></span>`;

/** The page for one week. `ranks` are rankWeek() or top_ranks rows; `bySlug` the visible projects
 * (toApi in worker.js) to show their logos and taglines; `isLive` while the week runs. */
export function topPage({ w, ranks, isLive, bySlug, site, now = Date.now(), prev = null, next = null, archive = [], og = null }) {
  const [enL, viL] = weekLabel(w), path = `/top/${w.key}`;
  const item = r => ({ ...r, p: bySlug.get(r.slug) || null });
  const rows = ranks.map(item), podium = rows.slice(0, 3), rest = rows.slice(3);
  const link = r => r.p ? `/p/${esc(r.slug)}?ref=top` : null;
  const title = isLive ? `Top projects this week (${w.key}) · OpenYard` : `Top projects of ${w.key} (${enL}) · OpenYard`;
  const desc = rows.length ? `${isLive ? "So far this week" : `The week of ${enL}`} on OpenYard: ${rows.slice(0, 3).map(r => `#${r.rank} ${r.name}`).join(", ")}. Ranked by likes, comments and visits that week.`
    : `The most liked and talked-about free projects on OpenYard in the week of ${enL}.`;
  const card = r => {
    const p = r.p, inner = `<span class="medal">${r.rank}</span><span class="lg">${p ? logoTag(p, 76) : ""}</span>
      <h3>${esc(p?.name || r.name)}</h3>${p ? `<p>${t(en(p.tagline), vi(p.tagline))}</p>` : ""}${why(r)}`;
    return p ? `<a class="r${r.rank} up" style="--d:${3 + r.rank};--c:${esc(p.color || "#6d5bd0")}" href="${link(r)}">${inner}</a>` : `<a class="r${r.rank} up gone" style="--d:${3 + r.rank}">${inner}</a>`;
  };
  const row = r => {
    const p = r.p, inner = `<span class="n">${r.rank}</span><span class="lg">${p ? logoTag(p, 44) : ""}</span><span><b>${esc(p?.name || r.name)}</b>${p ? `<p class="tl3">${t(en(p.tagline), vi(p.tagline))}</p>` : ""}</span>${why(r)}`;
    return `<li>${p ? `<a href="${link(r)}" style="--c:${esc(p.color || "#6d5bd0")}">${inner}</a>` : `<a class="gone">${inner}</a>`}</li>`;
  };
  const state = isLive
    ? `<span class="state live"><i></i>${t("Live: ranks freeze when the week ends, Monday 00:00 UTC", "Đang diễn ra: chốt hạng 7 giờ sáng thứ Hai")}</span>`
    : `<span class="state"><i></i>${t("Final: these ranks never change", "Đã chốt: thứ hạng này không đổi nữa")}</span>`;
  const nav = `<div class="wk up" style="--d:4">${prev ? `<a class="prev" href="/top/${prev.key}">${ARROW}${esc(prev.key)}</a>` : ""}${state}${next ? `<a class="next" href="/top/${next.key}">${esc(next.key)}${ARROW}</a>` : ""}</div>`;
  const body = `${hero(`${ic(I.star)} ${t("Top of the week", "Top tuần")} · ${esc(w.key)}`, t(isLive ? "This week's top 10" : "The week's top 10", isLive ? "Top 10 tuần này" : "Top 10 của tuần"),
    t(`${enL}. The free projects people liked, talked about and opened most, by the same signals as Trending. Likes, comments and visits count that week only.`, `${viL}. Những dự án miễn phí được thích, được bàn và được mở nhiều nhất, tính theo cùng cách với mục Đang lên. Lượt thích, bình luận và lượt ghé chỉ tính trong tuần đó.`), nav)}
<div class="wrap">
  ${rows.length ? `<div class="pod">${podium.map(card).join("")}</div>
  ${rest.length ? `<ol class="rk10 reveal" start="4">${rest.map(row).join("")}</ol>` : ""}`
    : `<div class="empty3 reveal"><b>${t(isLive ? "Nothing ranked yet this week" : "Nobody was ranked that week", isLive ? "Tuần này chưa có ai xếp hạng" : "Tuần đó không có ai xếp hạng")}</b>${t("Like a project, leave a comment or open one you want to try: that is what counts.", "Thích một dự án, để lại bình luận hay mở thử một dự án: đó là những gì được tính.")}</div>`}
  <section class="tsec"><h2 class="reveal">${t("How the week is ranked", "Cách xếp hạng tuần")}</h2>
    <p class="sub reveal">${t("Only that week counts: likes, comments and visits on OpenYard, and new GitHub stars. A project needs some activity to be ranked; the boost new listings get in Trending does not count here.", "Chỉ tính trong tuần đó: lượt thích, bình luận, lượt ghé trên OpenYard và sao GitHub mới. Dự án cần có hoạt động mới được xếp hạng; điểm cộng cho dự án mới ở mục Đang lên không tính ở đây.")}</p>
    <div class="how3">${[["2", ["points for each like", "điểm cho mỗi lượt thích"]], ["2", ["for each person who comments", "cho mỗi người bình luận"]], ["0.5", ["for each visit, page views at most 6", "cho mỗi lượt ghé, lượt xem tối đa 6"]], ["2", ["for each new GitHub star, at most 6", "cho mỗi sao GitHub mới, tối đa 6"]]].map(([n, l], i) => `<div class="reveal" style="--d:${i}"><b>${n}</b><span>${t(...l)}</span></div>`).join("")}</div></section>
  <section class="tsec"><h2 class="reveal">${t("Made it to a top 3?", "Lọt top 3?")}</h2>
    <p class="sub reveal">${t("Projects in a frozen week's top 3 get an award badge for their README or site, and their makers hear about it by email. Every project also has a badge with its likes.", "Dự án lọt top 3 của một tuần đã chốt được nhận huy hiệu để gắn vào README hay trang web, và người làm được báo qua email. Dự án nào cũng có huy hiệu hiện số lượt thích.")}</p>
    <div class="awd reveal"><img src="/badge/sample/top.svg" alt="openyard: #1 of the week" height="20"><img src="/badge/sample/listed.svg" alt="openyard: 12 likes" height="20"><a class="btn sm line" href="/submit">${t("Put your project in the yard", "Đưa dự án của bạn lên")} ${ARROW}</a></div></section>
  ${archive.length ? `<section class="tsec"><h2 class="reveal">${t("Past weeks", "Các tuần trước")}</h2><div class="arch">${archive.map((a, i) => `<a class="reveal" style="--d:${i % 6}" href="/top/${esc(a.week)}"><small>${esc(a.week)}</small><b>${a.name ? `#1 ${esc(a.name)}` : t("Nobody ranked", "Không ai xếp hạng")}</b><span>${t(...weekLabel(parseWeek(a.week)))}</span></a>`).join("")}</div></section>` : ""}
</div>`;
  const list = rows.filter(r => r.p);
  const jsonld = [{ "@context": "https://schema.org", "@type": "ItemList", name: `Top projects on OpenYard, ${w.key}`, url: ORIGIN + path, numberOfItems: list.length,
    itemListElement: list.map(r => ({ "@type": "ListItem", position: r.rank, url: `${ORIGIN}/p/${r.slug}`, name: r.p.name })) },
    crumbs([["OpenYard", ORIGIN], ["Top of the week", `${ORIGIN}/top`], [w.key, ORIGIN + path]])];
  return page({ title, desc, path, color: "#f5b301", site, current: "/top", body, css: TOP_CSS, jsonld, noindex: !rows.length && !isLive,
    image: og ? { url: abs(og), w: 1200, h: 630 } : { url: `${ORIGIN}/og/top.png`, w: 1200, h: 630 },
    vi: { title: isLive ? `Top dự án tuần này (${w.key}) · OpenYard` : `Top dự án tuần ${w.key} (${viL}) · OpenYard`,
      desc: rows.length ? `${isLive ? "Tuần này" : `Tuần ${viL}`} trên OpenYard: ${rows.slice(0, 3).map(r => `#${r.rank} ${r.name}`).join(", ")}. Xếp theo lượt thích, bình luận và lượt ghé trong tuần.` : `Những dự án miễn phí được thích và được bàn nhiều nhất trên OpenYard tuần ${viL}.` } });
}
