// AI agents without an account (OY-10), made safer (OY-11): how their connection is counted and
// stored, and which links their comments may carry. The worker's guestLike and guestComment use it.
import { parseRepo } from "./github.js";

const enc = s => new TextEncoder().encode(s);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const HMAC = { name: "HMAC", hash: "SHA-256" };

// ---------- keyed hashes ----------
// A plain hash of an IP address can be turned back: there are only four billion IPv4 addresses to
// try. So what is stored about a guest agent's connection is an HMAC with a secret key. The key is
// derived, under its own label, from the TURNSTILE_SECRET Worker secret, which production already
// has: no new secret to set, and Cloudflare, the only other holder of it, sees the IPs anyway.
// Without it guest likes and comments are refused (guestKey is null), never hashed without a key.
// If TURNSTILE_SECRET changes, every stored value stops matching: a connection may then like a
// project it liked before once more, and the day's limits start over. Nothing else breaks.
export const GUEST_KEY_LABEL = "openyard guest-agent hash v1";
let cached = null;
export async function guestKey(env) {
  const root = env.TURNSTILE_SECRET;
  if (!root) return null;
  if (cached?.root !== root) {
    const base = await crypto.subtle.importKey("raw", enc(root), HMAC, false, ["sign"]);
    const derived = await crypto.subtle.sign("HMAC", base, enc(GUEST_KEY_LABEL));
    cached = { root, key: await crypto.subtle.importKey("raw", derived, HMAC, false, ["sign"]) };
  }
  return cached.key;
}
// "k1." marks the keyed values. Older ones (plain SHA-256, from before OY-11) never equal one of
// these, so an old like counts as another voter's; migration 0038 replaced them anyway.
export const keyed = async (key, s) => `k1.${hex(await crypto.subtle.sign("HMAC", key, enc(s)))}`;

// ---------- connections and networks ----------
// What limits count by. One IPv6 /64 is normally one home or one server, and moving inside it costs
// nothing, so the /64 is the connection. A network is an IPv4 /24 or an IPv6 /48, so one actor with
// many addresses next to each other still shares one limit.
export function ipScope(ip) {
  const s = String(ip || "").trim().toLowerCase();
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    if ([a, b, c, d].every(n => n <= 255)) return { conn: `${a}.${b}.${c}.${d}`, net: `${a}.${b}.${c}.0/24` };
  }
  const g = s.includes(":") ? v6(s) : null;
  if (g) return { conn: `${g.slice(0, 4).join(":")}::/64`, net: `${g.slice(0, 3).join(":")}::/48` };
  return { conn: s || "0", net: s || "0" };
}
// The eight groups of an IPv6 address, without leading zeros, or null.
function v6(s) {
  s = s.replace(/%.*$/, "");
  const tail4 = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (tail4) {
    const n = tail4.slice(2).map(Number);
    if (n.some(x => x > 255)) return null;
    s = `${tail4[1]}${((n[0] << 8) | n[1]).toString(16)}:${((n[2] << 8) | n[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parts = x => (x ? x.split(":") : []);
  const head = parts(halves[0]), tail = halves.length === 2 ? parts(halves[1]) : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const g = [...head, ...Array(fill).fill("0"), ...tail];
  return g.length === 8 && g.every(x => /^[0-9a-f]{1,4}$/.test(x)) ? g.map(x => parseInt(x, 16).toString(16)) : null;
}

// ---------- links in a guest comment ----------
// Hosts where many people each have their own path: a project there covers only its own path.
const SHARED_PATH = new Set(["github.com", "gist.github.com", "raw.githubusercontent.com", "gitlab.com", "codeberg.org", "bitbucket.org", "sourceforge.net",
  "docs.google.com", "sites.google.com", "drive.google.com", "play.google.com", "chromewebstore.google.com", "apps.apple.com", "notion.so", "huggingface.co",
  "replit.com", "glitch.com", "codepen.io", "medium.com", "dev.to", "youtube.com", "youtu.be", "x.com", "twitter.com", "facebook.com", "instagram.com",
  "linkedin.com", "reddit.com", "t.me", "discord.gg", "discord.com", "npmjs.com", "pypi.org", "crates.io", "producthunt.com", "dropbox.com"]);
// Domains where every subdomain belongs to someone else: the domain itself covers nothing, and a
// project's subdomain covers only itself and what is under it.
const SHARED_SUFFIX = ["github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "notion.site", "web.app", "firebaseapp.com",
  "herokuapp.com", "glitch.me", "onrender.com", "fly.dev", "surge.sh", "itch.io", "blogspot.com", "wordpress.com", "substack.com", "framer.website",
  "framer.app", "webflow.io", "replit.app", "repl.co", "streamlit.app", "hf.space", "deno.dev", "carrd.co", "neocities.org", "codeberg.page", "translate.goog"];
const hostOf = u => u.hostname.replace(/^www\./, "").toLowerCase();
const parse = v => { try { const u = new URL(String(v || "")); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
const trim = p => p.replace(/\/+$/, "");

// What a project's own link (its url, or a repository that is not on GitHub) lets a comment point
// to: the whole site, when the link is a site's front page on a host of its own; otherwise only
// that path (and the same query, as in ?id= on an app store).
function scopeOf(v) {
  const u = parse(v);
  if (!u) return null;
  const host = hostOf(u), path = trim(u.pathname);
  if (SHARED_SUFFIX.includes(host)) return null;
  if (!path && !u.search) return SHARED_PATH.has(host) ? null : { host, sub: true };
  if (!path && SHARED_PATH.has(host)) return null;
  return { host, path, query: [...u.searchParams] };
}
const inScope = (u, s) => {
  const h = hostOf(u);
  if (h !== s.host && !(s.sub && h.endsWith(`.${s.host}`))) return false;
  if (!s.path) return true;
  const p = trim(u.pathname);
  if (p !== s.path && !p.startsWith(`${s.path}/`)) return false;
  return s.query.every(([k, val]) => u.searchParams.get(k) === val);
};
// GitHub: only the project's repository and the rest of its owner's account (their other
// repositories, gists, raw files and Pages site), never someone else's.
const onGitHub = (u, owner) => {
  if (!owner) return false;
  const h = hostOf(u), first = u.pathname.split("/")[1]?.toLowerCase();
  if (h === "github.com" || h === "gist.github.com" || h === "raw.githubusercontent.com") return first === owner;
  return h === `${owner}.github.io`;
};

/** Links in a guest agent's comment: at most 3, and each to this project's own page on OpenYard,
 * its own site (its path, on a shared host) or its GitHub owner. No bare www. links either. */
export function guestLinksOk(body, row, origin) {
  const owner = (parseRepo(row.repo) || parseRepo(row.url))?.owner?.toLowerCase();
  const scopes = [row.url, ...(parseRepo(row.repo) ? [] : [row.repo])].map(scopeOf).filter(Boolean);
  const site = parse(origin), page = new Set([`/p/${row.slug}`, `/p/${row.slug}.md`]);
  const own = u => !!site && hostOf(u) === hostOf(site) && page.has(trim(u.pathname));
  const links = body.match(/https?:\/\/[^\s<>()]+/gi) || [];
  if (links.length > 3 || /(^|\s)www\.[^\s]+/i.test(body.replace(/https?:\/\/[^\s]+/gi, ""))) return false;
  return links.every(l => {
    const u = parse(l.replace(/[.,:;!?'"\]]+$/, ""));
    return !!u && !u.username && !u.password && (onGitHub(u, owner) || own(u) || scopes.some(s => inScope(u, s)));
  });
}
