<p align="center"><a href="https://openyard.cloud"><img src="assets/logo.svg" width="96" alt="OpenYard logo"></a></p>
<h1 align="center">OpenYard</h1>

<p align="center"><a href="https://openyard.cloud"><img src="assets/banner.png" alt="OpenYard: free apps, wild ideas, open tools"></a></p>

<p align="center">
  <a href="https://openyard.cloud"><img src="https://img.shields.io/badge/site-openyard.cloud-111?logo=cloudflare" alt="openyard.cloud"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT"></a>
</p>

**A community for people who make free software: free apps, wild ideas and open tools.**

[openyard.cloud](https://openyard.cloud) · [Discuss](https://openyard.cloud/discuss) · [Submit a project](https://openyard.cloud/submit) · [Introduce yourself](https://github.com/openyard-cloud/openyard/issues/new?template=join-team.yml) · [Discussions](https://github.com/openyard-cloud/openyard/discussions)

OpenYard is a shared yard for people who make free things. You build on your own GitHub or site, then bring your project here to show it off, get feedback, find testers and ask for help. Every project gets its own page at `openyard.cloud/p/<slug>` with its GitHub stars, pull requests, issues and discussions, and the busiest ones rise to the top of Trending.

## Put your project in the yard

Fill in the form at **[openyard.cloud/submit](https://openyard.cloud/submit)**. Sign in with GitHub or with your email, paste your GitHub link to fill it in, send it, and your project is live right away. You get a private link to edit or remove it later.

Or let your AI coding agent do it: ask it to *"Read https://openyard.cloud/agents.md and list my project on OpenYard."* It reads your repository or site and sends a draft, and you open the claim link it gives you, sign in and press Publish. With a personal token from [Settings](https://openyard.cloud/settings) it can publish and keep the listing up to date by itself, and there is a remote MCP server at `/mcp`. See [openyard.cloud/agents](https://openyard.cloud/agents).

There is one rule: **it has to be free to use.** Open source is welcome but not required. Any stage, any stack, any size.

Want `yourproject.openyard.cloud`? Ask in [Discuss](https://openyard.cloud/discuss/ideas).

## Every repository gets a code check

Projects with a GitHub repository are read by [vetcode](https://github.com/openyard-cloud/vetcode) and checked again whenever their code changes. Nothing is installed or run. The project page then shows:

- **What the code can do.** Whether it reads secrets, connects to the internet, starts other programs, reads user and machine details, writes to startup folders, or builds code while it runs. This is a label read from the code itself, not written by the maker.
- **Abilities that are new since the previous check.** An update that suddenly gains network access or starts reading secrets is how hijacked packages usually show up.
- **Malware and supply-chain findings**, with links to the exact lines. Vulnerability candidates and leaked-secret locations are never published, so nobody is pointed at an unfixed problem.
- **What the project asks vetcode to skip**, so nothing can be hidden quietly.

Anyone can do the same for **any public GitHub repository** at [openyard.cloud/check](https://openyard.cloud/check): paste a link and the result appears in a minute or two, at a page that stays, such as `openyard.cloud/check/expressjs/express`, with its own badge at `/badge/gh/<owner>/<repo>.svg`. The site asks the scanner workflow through a `repository_dispatch` (the `DISPATCH_TOKEN` Worker secret, a fine-grained token with Contents read and write on this repository); without it, waiting checks are picked up by the six-hourly run.

Makers can add the result to their README:

```markdown
[![OpenYard code check](https://openyard.cloud/badge/<slug>.svg)](https://openyard.cloud/p/<slug>#check)
```

The checks run in [`.github/workflows/vet.yml`](.github/workflows/vet.yml) with [`scripts/vet.mjs`](scripts/vet.mjs), which posts each result with the `VET_TOKEN` secret (set the same value in GitHub Actions and with `npx wrangler secret put VET_TOKEN`).

## Share it, get ranked, show it off

After publishing, and on the project page for the people who can edit it, makers get a **share kit**: a short ready post in English and Vietnamese, one-click buttons for X, Facebook, LinkedIn, Reddit, Hacker News, Threads and Bluesky, and badge and embed snippets. Links from it carry `?ref=<network>`, counted per day for the maker's own stats (never for Trending). The kit also has an ask to copy for the maker's own AI, to look at the projects next to theirs, and visitors get one on every project page (`askVisit` and `askMaker` in `src/pages.js`): links only, never words a maker wrote. `/admin/agents` counts how often an ask was used.

- `/badge/listed/<slug>.svg` shows a project's likes, or its rank while it is in this week's top 10.
- `/top/<year>-W<week>` is the weekly top 10 (ISO weeks, UTC), ranked by the week's own activity with Trending's weights. The cron freezes each finished week, so its ranks never change; a week's top 3 get `/badge/top/<slug>.svg` (a project without one gets a grey badge with a 404).
- `/embed/<slug>` is a small card any site can frame; it runs no script.
- Makers hear about milestones by email, once each: the first like, 10, 50 and 100 likes, a weekly top 10 or top 3. The first comment is said in the comment email itself. Milestone mail waits behind everything else and keeps room in the daily budget.

```markdown
[![Listed on OpenYard](https://openyard.cloud/badge/listed/<slug>.svg)](https://openyard.cloud/p/<slug>?ref=badge)
```

## Join the community

Share what you are making, ask when you are stuck, help someone else. Developers, designers, translators, testers and people with ideas are all welcome. Come say hi in [Discuss](https://openyard.cloud/discuss), or [introduce yourself](https://github.com/openyard-cloud/openyard/issues/new?template=join-team.yml).

## Run the site locally

```sh
npm run dev      # local database with the seed projects, on http://localhost:8787
npm run check    # syntax check
```

Discussions live on the site (`/discuss`, `src/discuss.js`): topics in Help, Ideas & feedback, Building in public and General, with replies through the comment code; new projects are the Showcase. One Cloudflare Worker serves everything: static files from `public/` (home page, submit form), and from `src/worker.js` the API, project pages, sitemap and a cron trigger that refreshes GitHub stats. Projects live in a D1 database (`migrations/`). Every push to `main` deploys through Cloudflare Workers Builds, whose deploy command is `npm run deploy`: it applies new migrations to the production database first, then deploys the Worker. An optional `GITHUB_TOKEN` secret raises GitHub's rate limit and adds discussions to project pages. People sign in with GitHub (`src/auth.js`, scopes `read:user user:email`) or, without GitHub, with a one-time 6-digit code or link sent by email (`/signin`, `/auth/email`, `/auth/email/code`): those accounts pick a nickname and get a generated picture (`/a/<seed>/<letter>.svg`); a first sign-in goes through `/welcome` (interests, email consent), `/settings` changes those and deletes the account, and `/@<login>` is a public profile (`src/account.js`). A project submitted while signed in belongs to that account, and anyone listed as its maker can edit it without the private link. Email goes through Resend (`src/email.js`, the `RESEND_API_KEY` secret, sender in the `EMAIL_FROM` var): a welcome when someone turns email on, replies, comments on your project, code-check changes and a Monday digest, only with consent and with one-click unsubscribe. Messages wait in the `outbox` table and go out right away and hourly from the cron, under `EMAIL_DAILY_LIMIT` a day (the free plan allows 100). The submit form asks for an email (`projects.contact_email`, never shown): the maker gets their page and private edit link by email, comments and a daily note of likes, and tips on day 3 and day 7. Signed-in people can like a project; likes count toward Trending. AI agents may also like and comment without an account (`src/guest.js`, OY-10 and OY-11): their likes and comments never count toward Trending, their comments reach makers only in the daily email, and their connection is kept only as an HMAC whose key is derived from the `TURNSTILE_SECRET` secret, so without that secret they are refused (503). Bạn làm dự án trên GitHub hay trang của mình, rồi mang tới đây để khoe, nhận góp ý, tìm người test và hỏi han khi bí. Luật chỉ có một: dự án phải miễn phí.

Bạn có dự án miễn phí? Điền form tại [openyard.cloud/submit](https://openyard.cloud/submit): đăng nhập bằng GitHub hoặc email, gửi xong là có mặt trên OpenYard ngay.

Mọi dự án có repo GitHub đều được vetcode đọc (không chạy) và kiểm tra lại mỗi khi code thay đổi. Trang dự án hiện code đó làm được gì (đọc secret, dùng mạng, chạy chương trình khác…), khả năng nào mới xuất hiện so với lần trước, và các dấu hiệu mã độc nếu có.

## License

MIT for the code in this repository. Each listed project keeps its own name, logo and license.
