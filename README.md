<div align="center">

<a href="https://star-radar.sinxu-xsy.workers.dev/en/"><img src="docs/images/banner.webp" alt="Star Radar: which AI repos are lighting up today?" width="100%"></a>

# Star Radar

**An hourly radar of the AI repositories on GitHub that are gaining stars fastest, with one plain sentence on what each one does and who it is for.**

[![Live preview](https://img.shields.io/badge/live%20preview-star--radar.workers.dev-3DFF72?style=for-the-badge&labelColor=0A0A09)](https://star-radar.sinxu-xsy.workers.dev/en/)
[![Domain](https://img.shields.io/badge/stars.incidental.site-coming%20soon-F1EEE6?style=for-the-badge&labelColor=0A0A09)](#status)
[![Updates](https://img.shields.io/badge/updates-hourly-3DFF72?style=for-the-badge&labelColor=0A0A09)](#how-it-stays-up-to-date)

[![collect](https://github.com/SiinXu/star-radar/actions/workflows/collect.yml/badge.svg)](https://github.com/SiinXu/star-radar/actions/workflows/collect.yml)
[![keepalive](https://github.com/SiinXu/star-radar/actions/workflows/keepalive.yml/badge.svg)](https://github.com/SiinXu/star-radar/actions/workflows/keepalive.yml)
![Runtime](https://img.shields.io/badge/runtime-Cloudflare%20Workers-F1EEE6?labelColor=0A0A09)
![No AI at runtime](https://img.shields.io/badge/AI%20at%20runtime-none-3DFF72?labelColor=0A0A09)
![Languages](https://img.shields.io/badge/UI%20languages-10-3DFF72?labelColor=0A0A09)
![Fonts](https://img.shields.io/badge/fonts-SIL%20OFL%201.1-F1EEE6?labelColor=0A0A09)

</div>

## Screenshots

<p align="center"><img src="docs/images/desktop-top-movers.webp" alt="Top movers: a featured #1 card, #2 and #3, and a close-behind list with neon bars" width="100%"></p>

<table>
<tr>
<td width="50%"><img src="docs/images/desktop-directions.webp" alt="Stats band and direction tiles (agents, LLMs, coding tools, RAG, voice and vision, infrastructure)"></td>
<td width="50%"><img src="docs/images/desktop-board.webp" alt="The full board: a bento masonry grid of large, medium and small cards with charts and colour blocks"></td>
</tr>
<tr>
<td align="center"><sub>Stats band and the six directions</sub></td>
<td align="center"><sub>The full board, filterable by period, direction, language and keyword</sub></td>
</tr>
</table>

<p align="center"><img src="docs/images/mobile.webp" alt="Mobile: hero, top movers, board cards and the repo detail sheet" width="100%"></p>
<p align="center"><sub>Mobile: hero, top movers, board, and the repo detail sheet</sub></p>

## Highlights

| | |
|---|---|
| **Real numbers only** | 24h and 7d gains are differences between our own hourly star snapshots. Until a repo has a full window, the site says *"since first tracked"* and shows GitHub Trending's own figure with the source labelled. Nothing is estimated. |
| **One sentence + who it's for** | Each repo gets a short description and an audience line, built from its own README, description and topics by deterministic keyword rules and templates. |
| **Designed, not listed** | Black-and-white collage art with neon-green data: a hero with a radar sweep, a top-movers feature area, a stats band, direction tiles, and a bento masonry board (image, colour-block, bar and ring-chart cards). Dark and light themes. |
| **10 languages** | Simplified Chinese (default), Traditional Chinese, English, Japanese, Korean, Malay, Vietnamese, French, Spanish, German. Every locale has its own pages, RSS feed and hreflang links. |
| **Repo detail sheet** | Clicking a card opens a detail sheet (deep-linkable with `?repo=`) with total stars, 24h / 7d / since-first gains, Trending figures and a star-history chart. Every repo also has its own page at `/{locale}/r/{owner}/{repo}/`. |
| **Daily X draft** | A copyable English post of 280 characters or fewer is generated each day as text (`/x-draft.txt`). It is never posted automatically. |
| **Machine-readable** | `/{locale}/feed.xml` (RSS), `/llms.txt`, `/sitemap.xml`, and a paginated same-origin JSON API (`/api/board.json?page=N`, 20 items per page). |
| **Polite to people, strict with scrapers** | Known AI-crawler user agents get `403`; `robots.txt` disallows them and the data paths; the API requires a same-origin request and is rate-limited per IP (60 requests / 60 s). |

## How it works

```
GitHub Trending (HTML)      GitHub Search API      GitHub GraphQL + REST
   daily/weekly/monthly       daily candidate pass     stars (40 repos/query), READMEs
            \                        |                        /
             +---------- collector/collect.mjs (GitHub Actions) ----------+
                          classify + summarise (collector/summ.mjs)
                          snapshot, diff, rank, write JSON
                                        |
                          commit to the `data` branch
                (board.json, snap.json, days.json, runs.json, x-draft.txt)
                                        |
                  Cloudflare Worker (src/worker.js) reads raw JSON,
                server-renders every locale, serves assets / API / feeds
```

- **Candidates.** 11 GitHub Trending pages every run (all languages for daily / weekly / monthly, plus daily Python, TypeScript, Jupyter Notebook, Rust, Go, JavaScript and weekly Python, TypeScript), plus a GitHub Search API pass about once a day for AI topics. Repos are kept only if they match AI keywords or AI topics.
- **Stars.** Every tracked repo's `stargazerCount` is fetched through the GraphQL API in batches of 40 and stored as a snapshot (at least 50 minutes apart). Snapshots are kept at full resolution for 10 days, then one per day for 120 days.
- **Ranking.** The "today" score is the 24h snapshot delta when a full window exists, otherwise GitHub Trending's daily figure, otherwise the gain since first tracked. The 7-day score works the same way.
- **Summaries.** `collector/summ.mjs` maps each README, description and topics to a direction (agents, LLMs, coding tools, RAG and knowledge, voice and vision, infrastructure), a kind and features, then fills 10-locale templates. There are no LLM calls.
- **Failure handling.** If a run fails, the previous `data` branch files stay in place and the site keeps serving the last good data, with a stale-data notice.

## How it stays up to date

| Piece | Schedule | What it does |
|---|---|---|
| `collect.yml` (GitHub Actions) | `schedule: 23 * * * *` (hourly, UTC) and `workflow_dispatch` | Runs the collector with the built-in `GITHUB_TOKEN` and commits the results to the `data` branch. |
| Worker cron (Cloudflare) | `*/10 * * * *` | Backup scheduler: dispatches `collect.yml` (titled *collect (worker-cron)*) whenever no collect run has started in the last 55 minutes, so the cadence stays hourly even when GitHub's own schedule is late or skipped. |
| `keepalive.yml` (GitHub Actions) | `41 6 * * 1` (weekly) | Re-enables the collector and pushes a tiny commit if `main` has been idle for 40+ days, so GitHub never disables the schedule. |

No AI service is called at runtime. The site keeps running unattended, with no paid model credits involved.

## Tech stack

- **Cloudflare Workers.** Server-side rendering, static assets (`public/`), rate limiting binding, cron trigger. Config in `wrangler.jsonc`.
- **GitHub Actions.** Collector (`collector/*.mjs`, plain Node.js, no dependencies at runtime) and keepalive.
- **`data` branch.** The database: JSON files committed by the collector, read by the Worker from `raw.githubusercontent.com` with an edge-cache fallback.
- **Front end.** Hand-written HTML, CSS and a small vanilla JS file. No framework. Page and click events are counted by the Incidental stats script.

```
collector/   collect.mjs, summ.mjs         data collection + rule-based summaries
src/         worker.js, i18n.js            Worker: pages, API, feeds, cron
public/      assets/ fonts/ img/           CSS, JS, fonts, artwork
scripts/     build-fonts.sh                rebuilds the Chinese display-font subsets
docs/images/                               README images
```

## Data sources and licenses

| Source | Used for | Notes |
|---|---|---|
| [GitHub Trending](https://github.com/trending) | Candidates and Trending star figures | Public pages; figures are labelled "GitHub Trending" wherever shown. |
| [GitHub Search API](https://docs.github.com/en/rest/search) | Daily AI-topic candidate pass | Called with the Actions `GITHUB_TOKEN`. |
| [GitHub GraphQL API](https://docs.github.com/en/graphql) and [REST API](https://docs.github.com/en/rest) | Star counts and metadata (GraphQL), README text (REST) | Called with the Actions `GITHUB_TOKEN`; subject to the [GitHub Terms of Service](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service). |
| Repository READMEs and descriptions | One-sentence summaries | Summaries are generated from the repo's own text; repo names, avatars and descriptions belong to their owners. |

| Font | Used for | License |
|---|---|---|
| [Anton](https://fonts.google.com/specimen/Anton) | Display headings and numbers | SIL OFL 1.1 |
| [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) | Italic lead text | SIL OFL 1.1 |
| [Geist / Geist Mono](https://vercel.com/font) | Body text and data labels | SIL OFL 1.1 |
| [Smiley Sans](https://github.com/atelier-anchor/smiley-sans) | Simplified Chinese display (subset, renamed *SR Display SC*) | SIL OFL 1.1, [license](public/fonts/OFL-SmileySans.txt) |
| [Noto Sans TC](https://fonts.google.com/noto/specimen/Noto+Sans+TC) Black | Traditional Chinese display (subset, renamed *SR Display TC*) | SIL OFL 1.1, [license](public/fonts/OFL-NotoSansTC.txt) |

The Chinese display fonts are subsets containing only the glyphs used in the UI and are renamed, as the OFL requires for modified versions. The black-and-white hero and direction artwork in `public/img/` was made for this project.

## Status

- **Preview:** <https://star-radar.sinxu-xsy.workers.dev> (not indexed by search engines).
- **Production domain:** `stars.incidental.site` is coming soon and is not connected yet.

## Run it yourself

```bash
# collector (needs a GitHub token in GITHUB_TOKEN; reads/writes JSON in DATA_DIR, default ./data-out)
GITHUB_TOKEN=... node collector/collect.mjs

# Worker
npx wrangler dev        # local
npx wrangler deploy     # deploy (Worker cron needs the GH_DISPATCH_TOKEN secret)
```
