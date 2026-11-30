# Star Radar · 开源仓库涨星雷达

Every hour this repo records the real star counts of AI-focused GitHub repositories and ranks the ones gaining stars fastest.
Preview: https://star-radar.sinxu-xsy.workers.dev (production target: stars.incidental.site — not bound yet).

- `collector/collect.mjs` — runs in GitHub Actions (`.github/workflows/collect.yml`, hourly). Sources: GitHub Trending page (daily/weekly/monthly, several languages), GitHub Search API (daily candidate pass), GitHub GraphQL API (star counts for every tracked repo). One-line summaries and "who it's for" are built deterministically (keyword rules + 10-locale templates in `collector/summ.mjs`) from each repo's own README/description — no AI calls at runtime.
- `data` branch — machine-written snapshots (`snap.json`), board (`board.json`), daily archive (`days.json`), run log (`runs.json`), daily X post draft (`x-draft.txt`, never posted automatically).
- `src/` — Cloudflare Worker that renders the site from `board.json`.

24h / 7d gains are differences between our own snapshots. Until a repo has a full window, the site says “since first tracked” (自首次收录以来) and shows GitHub Trending's own number with the source labeled.

Scheduling: GitHub Actions `schedule` (hourly) plus a Cloudflare Workers cron backup (every 10 min, dispatches the workflow only if no run started in the last 55 min). Chinese display fonts are OFL subsets built by `scripts/build-fonts.sh`.
