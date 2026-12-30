// Things makers share: a ready post with one-click buttons for the big networks (the share kit),
// the "Listed on OpenYard" and weekly award badges, and a small card other sites can embed.
//
// The share kit shows on the "You're in the yard" screen after publishing (GET /api/kit/<slug>),
// on the project page for the people who can edit it, and in the live and milestone emails. Every
// link it hands out carries ?ref=<where> (REFS), which the project page counts per day (the refs
// table) for the maker to see. It is never part of Trending, and nothing personal goes in a ref.
import { ORIGIN, esc, en, vi, t, ic, I, ARROW, initials, logoClass, askMaker, ASK_LABEL, ASK_SEE } from "./pages.js";
import { AI_NAME } from "./ai.js";

// ---------- links ----------
export const NETWORKS = [
  ["x", "X", "X", "#000000"], ["facebook", "Facebook", "f", "#1877f2"], ["linkedin", "LinkedIn", "in", "#0a66c2"], ["reddit", "Reddit", "r", "#ff4500"],
  ["hn", "Hacker News", "Y", "#ff6600"], ["threads", "Threads", "@", "#000000"], ["bluesky", "Bluesky", "b", "#1185fe"],
];
/** Every ref the site counts: a network, the copied post, the badges, the embed card, an email, the weekly top. */
export const REFS = new Set([...NETWORKS.map(n => n[0]), "post", "badge", "embed", "email", "top"]);
export const pageUrl = (slug, ref) => `${ORIGIN}/p/${slug}${ref ? `?ref=${ref}` : ""}`;

const line = s => String(s || "").replace(/\s+/g, " ").trim().replace(/[.!。…]+$/, "");
const cut = (s, n) => s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s;
const tagOf = (p, lang) => line(lang === "vi" ? vi(p.tagline) : en(p.tagline));

/** The ready post, without the link: short, says what it is, asks for one thing. */
export function post(p, lang) {
  const name = line(p.name), tl = cut(tagOf(p, lang), 100);
  return lang === "vi"
    ? `Mình vừa đưa ${name} lên OpenYard: ${tl}. Miễn phí, mọi người dùng thử rồi góp ý giúp mình nhé.`
    : `I just put ${name} on OpenYard: ${tl}. It's free. Try it and tell me what you think.`;
}
/** The post with its link, as it is copied. */
export const fullPost = (p, lang, ref = "post") => `${post(p, lang)}\n${pageUrl(p.slug, ref)}`;

/** One prefilled share link per network, in `lang`: [{ id, label, mark, color, href, linkOnly }].
 * Facebook and LinkedIn only take a link, so the kit copies the post for them first. Hacker News
 * is English only and wants "Show HN: " titles of at most 80 characters. */
export function shareLinks(p, lang) {
  const q = encodeURIComponent, u = ref => pageUrl(p.slug, ref), text = post(p, lang);
  const title = cut(`${line(p.name)}: ${tagOf(p, lang)}`, 300);
  const hn = cut(`Show HN: ${line(p.name)} – ${tagOf(p, "en")}`, 80);
  const href = {
    x: `https://x.com/intent/post?text=${q(text)}&url=${q(u("x"))}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${q(u("facebook"))}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${q(u("linkedin"))}`,
    // Show HN and most subreddits want the project itself, not a directory page: point them at its own site
    reddit: `https://www.reddit.com/submit?url=${q(p.url || u("reddit"))}&title=${q(title)}`,
    hn: `https://news.ycombinator.com/submitlink?u=${q(p.url || u("hn"))}&t=${q(hn)}`,
    threads: `https://www.threads.net/intent/post?text=${q(`${text}\n${u("threads")}`)}`,
    bluesky: `https://bsky.app/intent/compose?text=${q(`${text}\n${u("bluesky")}`)}`,
  };
  return NETWORKS.map(([id, label, mark, color]) => ({ id, label, mark, color, href: href[id], linkOnly: id === "facebook" || id === "linkedin" }));
}

/** Badge and embed snippets to copy. `top` is the project's best frozen top-3 rank ({ rank, week }) or null. */
export function snippets(p, top = null) {
  const link = pageUrl(p.slug, "badge"), name = line(p.name);
  const img = kind => `${ORIGIN}/badge/${kind}/${p.slug}.svg`;
  const pair = (kind, alt) => ({ img: img(kind), md: `[![${alt}](${img(kind)})](${link})`, html: `<a href="${esc(link)}"><img src="${esc(img(kind))}" alt="${esc(alt)}" height="20"></a>` });
  return {
    listed: pair("listed", "Listed on OpenYard"),
    top: top ? pair("top", `#${top.rank} of the week on OpenYard`) : null,
    embed: `<iframe src="${ORIGIN}/embed/${p.slug}" title="${esc(name)} on OpenYard" width="360" height="96" style="border:0;border-radius:16px;max-width:100%" loading="lazy" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`,
  };
}

// ---------- badges ----------
// The same flat shields look as the code-check badge (pages.js badge()): a dark "openyard" half and
// a coloured half. Text widths are estimated at 7px a character, as there.
const xml = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
export function shield(left, right, color) {
  const lw = 10 + left.length * 7 - (left === "openyard" ? 2 : 0), rw = 10 + right.length * 7, w = lw + rw, L = xml(left), R = xml(right);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${L}: ${R}"><title>${L}: ${R}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#14141a"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/><rect width="${w}" height="20" fill="url(#s)"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14">${L}</text><text x="${lw + rw / 2}" y="14">${R}</text></g></svg>`;
}
/** "Listed on OpenYard": the rank while the project is in the running week's top 10, else its likes. */
export const listedBadge = (likes, rank = null) => rank
  ? shield("openyard", `#${rank} this week`, "#d97706")
  : shield("openyard", !likes ? "listed" : `${likes} like${likes === 1 ? "" : "s"}`, "#8b5cf6");
/** The weekly award: the best frozen rank in a top 3, with its week. Null rank: the neutral badge served with a 404. */
const MEDAL = { 1: "#c99400", 2: "#7c8796", 3: "#b0683a" };
export const topBadge = (rank, week) => rank && MEDAL[rank]
  ? shield(`openyard ${week}`, `#${rank} of the week`, MEDAL[rank])
  : shield("openyard", "weekly top", "#8b949e");
export const BADGE_HEADERS = { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600", "Content-Security-Policy": "default-src 'none'" };

// ---------- the share kit (pages) ----------
const KIT_CSS = `.kit{position:relative;padding:22px;border-radius:22px;border:1px solid var(--line2);background:var(--solid);overflow:hidden;isolation:isolate;text-align:left}
.kit::before{content:"";position:absolute;inset:-60% -20% auto auto;width:380px;height:380px;border-radius:50%;background:radial-gradient(circle,#b67cff40,#ff7eb026 45%,transparent 70%);filter:blur(20px);z-index:-1;pointer-events:none}
.kit [hidden]{display:none!important}
.k-eye{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--muted)}.k-eye svg{width:14px;height:14px}
.kit h2.k-h{margin:6px 0 4px;font-size:clamp(22px,2.6vw,28px);letter-spacing:-.03em;line-height:1.15}
.k-sub{margin:0;color:var(--muted);font-size:14.5px;line-height:1.5}
.k-rank{display:flex;align-items:center;gap:10px;margin-top:14px;padding:10px 14px;border-radius:14px;background:color-mix(in srgb,#f5b301 14%,transparent);font-size:14px}.k-rank b{font-weight:600}.k-rank a{margin-left:auto;font-weight:500;white-space:nowrap;text-decoration:underline;text-underline-offset:3px}
.k-post{margin-top:16px;border-radius:16px;border:1px solid var(--line2);background:var(--bg2)}
.k-bar{display:flex;align-items:center;gap:8px;padding:8px 8px 0 12px}
.k-seg{display:inline-flex;padding:3px;border-radius:999px;border:1px solid var(--line2);background:var(--solid)}
.k-seg button{height:28px;padding:0 12px;border:0;border-radius:999px;background:none;color:var(--muted);font:500 12.5px Inter,system-ui,sans-serif;cursor:pointer}.k-seg button[aria-pressed="true"]{background:var(--ink);color:var(--bg)}
.k-text{margin:0;padding:12px 14px 14px;font-size:15px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
.k-text span{color:var(--muted)}
.kit[data-post="en"] [data-for="vi"],.kit[data-post="vi"] [data-for="en"]{display:none}
.k-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;padding:0 14px;border-radius:999px;border:1px solid var(--line2);background:var(--solid);color:var(--ink);font:500 13px Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap;transition:background .2s,border-color .2s,color .2s,transform .4s var(--ease,ease)}
.k-btn:hover{background:var(--bg)}.k-btn:active{transform:scale(.97)}.k-btn svg{width:15px;height:15px}.k-btn.ok{color:#10b981;border-color:#10b981}
.k-btn.dk{background:var(--ink);color:var(--bg);border-color:var(--ink)}.k-btn.dk:hover{opacity:.9}
.k-bar>span[data-for]{margin-left:auto}
.kit .ic{width:16px;height:16px;flex:none}
.k-nets{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.k-net{display:flex;align-items:center;gap:9px;height:42px;padding:0 14px 0 6px;white-space:nowrap;border-radius:12px;border:1px solid var(--line2);background:var(--solid);font-size:14px;font-weight:500;color:var(--ink);text-decoration:none;transition:transform .5s var(--ease,ease),border-color .2s,box-shadow .4s}
.k-net:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--nc) 60%,var(--line2));box-shadow:0 12px 26px -16px var(--nc)}
.k-net i{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--nc);color:#fff;font:700 13px Inter,system-ui,sans-serif;font-style:normal;flex:none}
.k-tip{margin:8px 0 0;font-size:12.5px;color:var(--muted)}
.k-ask{margin-top:16px;padding:14px 16px;border:1px solid var(--line);border-radius:14px}.k-ask b{display:flex;gap:8px;align-items:center;font-size:15px;font-weight:600}.k-ask b svg{width:18px;height:18px;flex:none}.k-ask .k-tip{margin:4px 0 12px}
.k-ask summary{cursor:pointer;margin-top:10px;font-size:12.5px;color:var(--muted)}.k-ask details p{margin:8px 0 0;padding:10px 12px;border-radius:10px;background:var(--bg2);font-size:12.5px;line-height:1.5;overflow-wrap:anywhere}
.k-more{margin-top:16px;border-top:1px solid var(--line);padding-top:6px}
.k-more summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;padding:10px 0;font-weight:600;font-size:15px}.k-more summary::-webkit-details-marker{display:none}
.k-more summary::after{content:"+";margin-left:auto;color:var(--muted);font-weight:400;font-size:18px}.k-more[open] summary::after{content:"–"}
.k-snip{margin:0 0 12px}.k-snip>div{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;font-size:13.5px;color:var(--muted)}.k-snip>div img{height:20px}
.k-code{display:flex;gap:8px;align-items:center;margin-top:6px}.k-code code{flex:1;min-width:0;padding:9px 12px;border-radius:10px;background:var(--bg2);border:1px solid var(--line);font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.k-embed{margin:4px 0 10px;max-width:100%;overflow:hidden}.k-embed iframe{display:block}
.k-refs{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.k-refs span{font-size:12.5px;padding:3px 10px;border-radius:999px;background:var(--bg2);color:var(--muted)}.k-refs b{color:var(--ink);font-weight:600;margin-left:4px;font-variant-numeric:tabular-nums}
@media (max-width:520px){.kit{padding:18px}.k-nets{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.k-bar{flex-wrap:wrap;padding-right:12px}}`;

const REF_NAME = { x: "X", facebook: "Facebook", linkedin: "LinkedIn", reddit: "Reddit", hn: "Hacker News", threads: "Threads", bluesky: "Bluesky", post: ["Copied post", "Bài đã chép"], badge: ["Badge", "Huy hiệu"], embed: ["Embed card", "Thẻ nhúng"], email: "Email", top: ["Weekly top", "Top tuần"] };
const copyBtn = (text, label = ["Copy", "Chép"], cls = "") => `<button class="k-btn${cls}" type="button" data-copy="${esc(text)}">${ic(I.copy)}${t(...label)}</button>`;

/** The share kit as HTML with its own styles: works on site pages and on the static submit page.
 * `top` best frozen top-3 rank, `live` this week's live rank (or null), `refs` [{ ref, n }] and `ai` [{ who, n }]
 * (AI reads, src/ai.js) of the last 30 days. */
export function kitHtml(p, { top = null, live = null, refs = [], ai = [], lang = "en", where = "page" } = {}) {
  const ask = askMaker(p.slug), askBtn = copyBtn(ask[0], ASK_LABEL).replace(" data-copy=", ` data-copy-vi="${esc(ask[1])}" data-copy=`);
  const aiTotal = ai.reduce((a, r) => a + +r.n, 0);
  const sn = snippets(p, top), nets = l => shareLinks(p, l).map(n => `<a class="k-net" style="--nc:${n.color}" href="${esc(n.href)}" target="_blank" rel="noopener"${n.linkOnly ? " data-copyfirst" : ""}><i aria-hidden="true">${esc(n.mark)}</i>${esc(n.label)}</a>`).join("");
  const text = l => `<p class="k-text" data-for="${l}">${esc(post(p, l))}\n<span>${esc(pageUrl(p.slug, "post"))}</span></p>`;
  const snip = (label, s) => `<div class="k-snip"><div><img src="${esc(s.img.slice(ORIGIN.length))}" alt="" height="20">${t(...label)}</div>
    <div class="k-code"><code>${esc(s.md)}</code>${copyBtn(s.md, ["Markdown", "Markdown"])}</div><div class="k-code"><code>${esc(s.html)}</code>${copyBtn(s.html, ["HTML", "HTML"])}</div></div>`;
  const rank = top ? `<div class="k-rank">${ic(I.star)}<span><b>#${+top.rank}</b> ${t(`of the week ${top.week}. Your award badge is below.`, `của tuần ${top.week}. Huy hiệu giải thưởng ở bên dưới.`)}</span><a href="/top/${esc(top.week)}">${t("See the week", "Xem tuần")}</a></div>`
    : live ? `<div class="k-rank">${ic(I.star)}<span><b>#${+live}</b> ${t("this week so far. Ranks freeze on Monday.", "tuần này cho tới giờ. Thứ hạng chốt vào thứ Hai.")}</span><a href="/top">${t("See the top 10", "Xem top 10")}</a></div>` : "";
  return `<style>${KIT_CSS}</style><section class="kit" id="share-kit" data-post="${lang === "vi" ? "vi" : "en"}" aria-labelledby="kit-h">
  <span class="k-eye">${ic(I.lock)}${where === "page" ? t("Only you see this, because you can edit this project", "Chỉ bạn thấy phần này, vì bạn sửa được dự án") : t("Share kit", "Bộ chia sẻ")}</span>
  <h2 class="k-h" id="kit-h">${t("Tell people it's here", "Khoe dự án với mọi người")}</h2>
  <p class="k-sub">${t("A ready post and one-click sharing. People who come from these links can like it, and likes lift it in Trending.", "Bài viết soạn sẵn và chia sẻ bằng một chạm. Người ghé từ các link này có thể bấm thích, và lượt thích đẩy dự án lên mục Đang lên.")}</p>
  ${rank}
  <div class="k-post"><div class="k-bar"><div class="k-seg" role="group" aria-label="Post language"><button type="button" data-post="en" aria-pressed="${lang !== "vi"}">English</button><button type="button" data-post="vi" aria-pressed="${lang === "vi"}">Tiếng Việt</button></div>
    <span data-for="en">${copyBtn(fullPost(p, "en"), ["Copy post", "Chép bài"], " dk")}</span><span data-for="vi">${copyBtn(fullPost(p, "vi"), ["Copy post", "Chép bài"], " dk")}</span></div>
    ${text("en")}${text("vi")}</div>
  <div class="k-nets" data-for="en">${nets("en")}</div><div class="k-nets" data-for="vi">${nets("vi")}</div>
  <p class="k-tip">${t("Facebook and LinkedIn only take the link: the post is copied for you, so paste it there.", "Facebook và LinkedIn chỉ nhận link: bài viết được chép sẵn, bạn chỉ cần dán vào.")}</p>
  <div class="k-ask"><b>${ic(I.robot)}${t("Let your AI meet the neighbors", "Để AI của bạn ghé thăm hàng xóm")}</b>
    <p class="k-tip">${t("Paste this into your AI. It reads projects like yours, and with your OK likes the ones you would use and leaves a suggestion. Makers often look back at who did.", "Dán vào AI của bạn. AI sẽ đọc những dự án gần giống, rồi khi bạn đồng ý thì thích dự án bạn sẽ dùng và để lại góp ý. Người làm thường ghé lại xem ai đã góp ý cho mình.")}</p>
    ${askBtn}
    <details><summary>${t(...ASK_SEE)}</summary><p>${t(...ask)}</p></details></div>
  <details class="k-more"><summary>${ic(I.shield)}${t("Badge and embed for your README or site", "Huy hiệu và thẻ nhúng cho README hay trang web")}</summary>
    ${sn.top ? snip(["Your weekly award", "Giải thưởng tuần của bạn"], sn.top) : ""}${snip(["Listed on OpenYard: shows your likes, or your rank while you are in this week's top 10", "Có mặt trên OpenYard: hiện số lượt thích, hoặc thứ hạng khi đang ở top 10 tuần"], sn.listed)}
    <div class="k-snip"><div>${t("A small card for your website. It runs no script on your page.", "Một thẻ nhỏ cho trang web của bạn. Không chạy script nào trên trang của bạn.")}</div>
      <div class="k-embed">${sn.embed.replace(`src="${ORIGIN}/embed/`, `src="/embed/`)}</div><div class="k-code"><code>${esc(sn.embed)}</code>${copyBtn(sn.embed, ["HTML", "HTML"])}</div></div>
  </details>
  ${ai.length ? `<div class="k-more" style="padding-top:12px"><span class="k-eye">${t("AI assistants that read it, last 30 days", "AI đã đọc dự án, 30 ngày qua")}</span>
    <p class="k-tip" style="margin:6px 0 0">${t(`Read ${aiTotal} ${aiTotal === 1 ? "time" : "times"} by AI assistants, often because someone asked one about projects like yours. Not counted in views or Trending.`, `AI đã đọc ${aiTotal} lần, thường vì có người hỏi nó về những dự án giống của bạn. Không tính vào lượt xem hay mục Đang lên.`)}</p>
    <div class="k-refs">${ai.map(r => { const nm = AI_NAME[r.who] || r.who; return `<span>${Array.isArray(nm) ? t(...nm) : esc(nm)}<b>${+r.n}</b></span>`; }).join("")}</div></div>` : ""}
  ${refs.length ? `<div class="k-more" style="padding-top:12px"><span class="k-eye">${t("Visits from shared links, last 30 days", "Lượt ghé từ link chia sẻ, 30 ngày qua")}</span><div class="k-refs">${refs.map(r => { const nm = REF_NAME[r.ref] || r.ref; return `<span>${Array.isArray(nm) ? t(...nm) : esc(nm)}<b>${+r.n}</b></span>`; }).join("")}</div></div>` : ""}
</section>`;
}

// Wires every share kit on the page: post language, copy buttons, and copying the post before
// Facebook or LinkedIn opens. Served at /kit.js; it also translates kits added after the page loaded.
export const KIT_JS = `(() => {
  if (window.OY_KIT) return; window.OY_KIT = 1;
  const lang = () => document.documentElement.lang === "vi" ? "vi" : "en";
  const swap = () => document.querySelectorAll(".kit").forEach(k => {
    if (!k.dataset.picked) { k.dataset.post = lang(); k.querySelectorAll(".k-seg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.post === k.dataset.post)); }
    k.querySelectorAll("[data-vi]").forEach(e => { if (e.dataset.en === undefined) e.dataset.en = e.textContent; e.textContent = lang() === "vi" ? e.dataset.vi : e.dataset.en; });
  });
  const said = (b, en, vi) => {
    const s = b.lastElementChild; if (!s || b.dataset.busy) return; b.dataset.busy = 1;
    const was = s.textContent; b.classList.add("ok"); s.textContent = lang() === "vi" ? vi : en;
    setTimeout(() => { s.textContent = was; b.classList.remove("ok"); delete b.dataset.busy; }, 1600);
  };
  const copy = async text => { try { await navigator.clipboard.writeText(text); return true; } catch (e) { return false; } };
  document.addEventListener("click", async e => {
    const k = e.target.closest(".kit"); if (!k) return;
    const seg = e.target.closest(".k-seg button");
    if (seg) { k.dataset.post = seg.dataset.post; k.dataset.picked = 1; k.querySelectorAll(".k-seg button").forEach(b => b.setAttribute("aria-pressed", b === seg)); return; }
    const b = e.target.closest("[data-copy]");
    if (b) { if (await copy(lang() === "vi" && b.dataset.copyVi || b.dataset.copy)) said(b, "Copied", "Đã chép"); return; }
    const net = e.target.closest("[data-copyfirst]");
    if (net) { const c = k.querySelector('.k-bar [data-for="' + k.dataset.post + '"] [data-copy]'); if (c && await copy(c.dataset.copy)) said(c, "Copied, paste it", "Đã chép, dán vào nhé"); }
  });
  new MutationObserver(swap).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  new MutationObserver(m => { if (m.some(x => [...x.addedNodes].some(n => n.querySelector && (n.matches(".kit") || n.querySelector(".kit"))))) swap(); }).observe(document.body, { childList: true, subtree: true });
  swap();
})();`;

// ---------- the share block in emails ----------
/** Share buttons, the ready post and a badge snippet for an email to a maker, in their language
 * (u.lang). `badge` is "listed" or "top" (with `top` = { rank, week }). */
export function emailShare(u, p, { badge = "listed", top = null, intro = null } = {}) {
  const lang = u.lang === "vi" ? "vi" : "en", L = (e, v) => lang === "vi" ? v : e, sn = snippets(p, top);
  const b = badge === "top" && sn.top ? sn.top : sn.listed;
  const links = shareLinks(p, lang);
  const html = `<div style="margin:20px 0 0;padding:16px 18px;border:1px solid #ececf0;border-radius:16px">
<p style="margin:0 0 10px;font-weight:600;color:#0d0d0f">${esc(intro || L("Share it", "Chia sẻ"))}</p>
<p style="margin:0 0 12px;padding:10px 12px;background:#f6f6f7;border-radius:10px;color:#33333a;font-size:14.5px;white-space:pre-wrap">${esc(fullPost(p, lang, "email"))}</p>
<p style="margin:0;line-height:2.4">${links.map(n => `<a href="${esc(n.href)}" style="display:inline-block;margin:0 6px 0 0;padding:6px 12px;border-radius:999px;background:${n.color};color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;line-height:1.3">${esc(n.label)}</a>`).join("")}</p>
<p style="margin:12px 0 4px;font-size:13.5px;color:#6b6b73">${badge === "top" && sn.top ? L("Your award badge, for your README:", "Huy hiệu giải thưởng cho README của bạn:") : L("A badge for your README:", "Huy hiệu cho README của bạn:")}</p>
<pre style="margin:0;padding:10px 12px;background:#f6f6f7;border-radius:10px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-all;color:#0d0d0f">${esc(b.md)}</pre>
<p style="margin:10px 0 0;font-size:13.5px"><a href="${ORIGIN}/p/${esc(p.slug)}#share-kit" style="color:#8b5cf6">${L("More in your share kit: HTML, an embed card for your site", "Thêm trong bộ chia sẻ: HTML, thẻ nhúng cho trang web")}</a></p></div>`;
  const text = `${intro || L("Share it", "Chia sẻ")}:\n${fullPost(p, lang, "email")}\n\n${links.map(n => `${n.label}: ${n.href}`).join("\n")}\n\n${L("Badge", "Huy hiệu")}: ${b.md}`;
  return { html, text };
}

// ---------- the embed card ----------
/** GET /embed/<slug>: a small card for other sites, in an iframe. Plain HTML and CSS, no script;
 * the worker sends it with a CSP that allows no script at all and lets any site frame it. */
export function embedPage(p, likes, theme = "auto") {
  const dark = ":root{--bg:#141417;--ink:#f4f4f5;--muted:#9a9aa3;--line:rgba(255,255,255,.12)}";
  const logo = p.logo ? `<img class="${logoClass(p)}" src="${esc(p.logo)}" alt="" width="48" height="48">` : `<span class="ini" style="background:${esc(p.color || "#6d5bd0")}">${initials(p.name)}</span>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(p.name)} on OpenYard</title>
<style>:root{--bg:#fff;--ink:#0d0d0f;--muted:#6b6b73;--line:rgba(13,13,15,.12)}${theme === "dark" ? dark : theme === "light" ? "" : `@media (prefers-color-scheme:dark){${dark}}`}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent}
a{display:flex;align-items:center;gap:12px;height:100%;min-height:80px;padding:12px 14px;border:1px solid var(--line);border-radius:16px;background:var(--bg);color:var(--ink);text-decoration:none;font:14px/1.35 Inter,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;transition:border-color .2s}
a:hover{border-color:#8b5cf6}
img,.ini{flex:none;width:48px;height:48px;border-radius:12px;object-fit:contain;background:#fff;padding:5px;box-shadow:0 0 0 1px var(--line)}img.full{padding:0;object-fit:cover}.ini{display:grid;place-items:center;padding:0;color:#fff;font-weight:700;font-size:17px}
.m{flex:1;min-width:0}b{display:block;font-size:15px;font-weight:600;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl{display:block;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oy{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:12px;color:var(--muted)}.oy i{font-style:normal;font-weight:600;background:linear-gradient(100deg,#7c9cff,#b67cff 35%,#ff7eb0 70%,#ffc56b);-webkit-background-clip:text;background-clip:text;color:transparent}
.lk{flex:none;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 10px;border-radius:12px;border:1px solid var(--line);font-weight:600;font-variant-numeric:tabular-nums}.lk svg{width:16px;height:16px;color:#f43f5e}</style></head>
<body><a href="${esc(pageUrl(p.slug, "embed"))}" target="_blank" rel="noopener">${logo}<span class="m"><b>${esc(p.name)}</b><span class="tl">${esc(en(p.tagline))}</span><span class="oy">Listed on <i>OpenYard</i></span></span>
<span class="lk"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/></svg>${+likes || 0}</span></a></body></html>`;
}
export const EMBED_HEADERS = {
  "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=600", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff",
  // no script of any kind, and any site may frame it: no X-Frame-Options and no frame-ancestors (whose * would leave out http: pages)
  "Content-Security-Policy": "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};
