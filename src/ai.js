// Who is reading: AI assistants and AI crawlers that name themselves in their User-Agent (OY-5).
// Their visits never count as views or clicks (Trending, the weekly top); instead they are counted
// apart, per project, day and assistant, for the maker's share kit: "Claude read this 12 times".
//
// `asked` marks a fetch made because a person just asked an assistant something (ChatGPT-User,
// Claude-User, Perplexity-User…): the worker counts those once per connection, project and day.
// Crawlers that read for a search index or for training count once per project and day.

const KNOWN = [
  ["chatgpt", /ChatGPT-User|OAI-SearchBot|GPTBot/i],
  ["claude", /Claude-User|Claude-SearchBot|ClaudeBot|Claude-Web|anthropic-ai/i],
  ["perplexity", /Perplexity-User|PerplexityBot/i],
  ["meta", /meta-externalagent|meta-externalfetcher/i],
  ["mistral", /MistralAI-User/i],
  ["duckassist", /DuckAssistBot/i],
  ["you", /YouBot/i],
  ["amazon", /Amazonbot/i],
  ["bytedance", /Bytespider/i],
  ["cohere", /cohere-ai|cohere-training/i],
  ["commoncrawl", /CCBot/i],
];
/** Any AI assistant or crawler we know by name. */
export const AI_UA = new RegExp(KNOWN.map(([, r]) => r.source).join("|"), "i");
const ASKED = /-User\b|externalfetcher|DuckAssistBot/i;
// Search engines, link previews and monitors also fetch .md pages now and then: they are not AI reads
const NOT_AI = /googlebot|bingbot|yandex|baidu|duckduckbot|applebot|petalbot|seznam|ahrefs|semrush|mj12|dotbot|facebookexternalhit|twitterbot|slackbot|discordbot|telegrambot|linkedinbot|whatsapp|preview|monitor|uptime|lighthouse/i;

/** The AI reading this, or null. A `.md` twin is written for AI tools, so on one (`md`) an unnamed
 * client counts as "other": coding agents often fetch with curl or a library's default User-Agent. */
export function aiReader(ua, md = false) {
  ua = ua || "";
  for (const [who, re] of KNOWN) if (re.test(ua)) return { who, asked: ASKED.test(ua) };
  if (md && ua && !NOT_AI.test(ua)) return { who: "other", asked: true };
  return null;
}

// A real browser says Mozilla/5.0 (…) and names its engine; the rest (curl, node, python, Go…) do not
const BROWSER = /^Mozilla\/5\.0 \([^)]*\).*\b(Firefox|Chrome|Safari|Edg)\//;
const BOT = /bot\b|bot\/|crawl|spider|slurp|headless/i;

/** Who fetched a page written for agents (/agents.md, /agents, /llms.txt, /mcp; OY-8): an AI named
 * above, "person" for a browser, "other" for a client that gives no name (curl, a coding agent's
 * HTTP library), or null for search engines, link previews and monitors, which are not counted. */
export function agentPageReader(ua) {
  ua = ua || "";
  const ai = aiReader(ua);
  if (ai) return ai;
  if (NOT_AI.test(ua) || BOT.test(ua)) return null;
  return { who: BROWSER.test(ua) ? "person" : "other", asked: true };
}

/** Names for the share kit; [en, vi] where they need translating. */
export const AI_NAME = { chatgpt: "ChatGPT", claude: "Claude", perplexity: "Perplexity", meta: "Meta AI", mistral: "Mistral", duckassist: "DuckDuckGo AI", you: "You.com",
  amazon: "Amazon", bytedance: "ByteDance", cohere: "Cohere", commoncrawl: "Common Crawl", mcp: ["AI agents (MCP)", "Agent AI (MCP)"], other: ["Other AI tools", "Công cụ AI khác"] };
