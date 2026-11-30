// Star Radar collector — runs in GitHub Actions (built-in GITHUB_TOKEN + GitHub Models).
// Reads/writes JSON in DATA_DIR (a checkout of the `data` branch). Never invents numbers:
// every star count comes from the GitHub GraphQL API or the GitHub Trending page at run time.
import fs from 'node:fs';
import path from 'node:path';

const DATA = process.env.DATA_DIR || 'data-out';
const TOKEN = process.env.GITHUB_TOKEN;
const LOCS = ['zh-cn', 'zh-tw', 'en', 'ja', 'ko', 'ms', 'vi', 'fr', 'es', 'de'];
const CATS = ['agents', 'llm', 'coding', 'rag', 'multimodal', 'infra', 'other'];
const now = Date.now();
const nowMin = Math.round(now / 60000);
const iso = new Date(now).toISOString();
const log = [];
const say = (...a) => { const s = a.join(' '); console.log(s); log.push(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return d; } };
const wr = (f, o) => fs.writeFileSync(path.join(DATA, f), typeof o === 'string' ? o : JSON.stringify(o));
fs.mkdirSync(DATA, { recursive: true });

const state = rd('state.json', { repos: {} });       // meta + enrichment per repo
const snap = rd('snap.json', {});                     // repo -> [[epochMin, stars], ...]
const runs = rd('runs.json', []);
const errors = [];

const AI_RE = /\b(ai|llms?|gpt|agents?|agentic|mcp|rag|claude|gemini|openai|anthropic|llama|qwen|deepseek|mistral|diffusion|transformers?|embeddings?|inference|fine-?tun\w*|prompts?|chatbot|copilot|codex|vibe|ml|machine[- ]learning|deep[- ]learning|neural|whisper|tts|speech|vision|multimodal|vllm|ollama|langchain|nlp|model[s]?|autonomous|cursor|reasoning|sora|stable[- ]diffusion|comfyui|lora|tokeni[sz]er|vector|semantic)\b/i;

async function gh(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { 'user-agent': 'star-radar-collector', accept: 'application/vnd.github+json', authorization: `Bearer ${TOKEN}`, ...(opt.headers || {}) } });
  return r;
}

// ---------- 1. GitHub Trending (HTML) ----------
const TREND_PAGES = [
  ['all', 'daily'], ['all', 'weekly'], ['all', 'monthly'],
  ['python', 'daily'], ['typescript', 'daily'], ['jupyter-notebook', 'daily'], ['rust', 'daily'], ['go', 'daily'], ['javascript', 'daily'],
  ['python', 'weekly'], ['typescript', 'weekly'],
];
const num = s => +String(s || '').replace(/[^0-9]/g, '') || 0;
const unesc = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
function parseTrending(html) {
  const out = [];
  for (const a of html.split('<article class="Box-row">').slice(1)) {
    const h = a.slice(a.indexOf('<h2'));
    const m = h.match(/href="\/([^"\/]+\/[^"\/]+)"/); if (!m) continue;
    const desc = (h.match(/<p class="[^"]*">([\s\S]*?)<\/p>/) || [])[1];
    const lang = (h.match(/itemprop="programmingLanguage">([^<]+)</) || [])[1];
    const stars = (h.match(/\/stargazers"[\s\S]*?<\/svg>\s*([\d,]+)/) || [])[1];
    const gain = (h.match(/([\d,]+)\s+stars?\s+(today|this week|this month)/) || [])[1];
    out.push({ repo: m[1], desc: desc ? unesc(desc.replace(/<[^>]+>/g, '').trim()) : '', lang: lang || null, stars: num(stars), gain: num(gain) });
  }
  return out;
}
const trending = {}; // repo -> {daily, weekly, monthly, desc, lang}
let trendOk = 0;
for (const [lang, since] of TREND_PAGES) {
  const url = `https://github.com/trending${lang === 'all' ? '' : '/' + lang}?since=${since}`;
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (star-radar; +https://github.com/SiinXu/star-radar)', accept: 'text/html' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = parseTrending(await r.text());
    if (!rows.length) throw new Error('0 rows parsed');
    trendOk++;
    for (const x of rows) {
      const t = trending[x.repo] ||= { desc: x.desc, lang: x.lang };
      t[since] = Math.max(t[since] || 0, x.gain);
    }
  } catch (e) { errors.push(`trending ${lang}/${since}: ${e.message}`); }
  await sleep(800);
}
say(`trending: ${trendOk}/${TREND_PAGES.length} pages, ${Object.keys(trending).length} repos`);

// ---------- 2. Search API candidates (once a day, or when empty) ----------
const lastSearch = state.lastSearch || 0;
const doSearch = process.env.FORCE_SEARCH === '1' || now - lastSearch > 20 * 3600e3;
const found = new Set();
if (doSearch) {
  const d = n => new Date(now - n * 864e5).toISOString().slice(0, 10);
  const Q = [
    ...['llm', 'ai-agents', 'ai-agent', 'agents', 'mcp', 'rag', 'machine-learning', 'generative-ai', 'deep-learning', 'ai', 'claude-code', 'agentic-ai', 'llm-inference', 'speech-recognition', 'computer-vision', 'text-to-speech', 'diffusion-models', 'vibe-coding']
      .map(t => [`topic:${t} created:>${d(45)} stars:>40`, 'stars']),
    ...['llm', 'ai-agents', 'mcp', 'rag'].map(t => [`topic:${t} pushed:>${d(2)} stars:>2000`, 'updated']),
    [`llm in:name,description created:>${d(21)} stars:>40`, 'stars'],
    [`agent in:name,description created:>${d(21)} stars:>40`, 'stars'],
    [`mcp in:name,description created:>${d(21)} stars:>40`, 'stars'],
  ];
  let ok = 0;
  for (const [q, sort] of Q) {
    try {
      const r = await gh(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=30`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); ok++;
      for (const it of j.items || []) if (!it.fork && !it.archived) found.add(it.full_name);
    } catch (e) { errors.push(`search "${q}": ${e.message}`); }
    await sleep(2300); // search API: 30 req/min
  }
  if (ok) state.lastSearch = now;
  say(`search: ${ok}/${Q.length} queries, ${found.size} candidates`);
}

// ---------- 3. Candidate set ----------
const cand = new Set();
for (const [r, t] of Object.entries(trending)) if (AI_RE.test(r.replace(/[-_\/.]/g, ' ') + ' ' + (t.desc || '')) || state.repos[r]?.ai) cand.add(r);
for (const r of found) cand.add(r);
const KEEP_MS = 21 * 864e5;
for (const [r, m] of Object.entries(state.repos)) {
  if (m.ai === false && !trending[r]) continue;
  if (now - (m.lastSourced || 0) < KEEP_MS || m.ai) {
    if (m.ai === false) continue;
    if (now - (m.lastSourced || 0) < KEEP_MS) cand.add(r);
  }
}
for (const r of cand) if (trending[r] || found.has(r)) (state.repos[r] ||= { firstSeen: iso }).lastSourced = now;
say(`candidates: ${cand.size}`);

// ---------- 4. GraphQL star counts ----------
const list = [...cand];
const meta = {};
for (let i = 0; i < list.length; i += 40) {
  const chunk = list.slice(i, i + 40);
  const q = 'query{' + chunk.map((r, k) => {
    const [o, n] = r.split('/');
    return `r${k}:repository(owner:${JSON.stringify(o)},name:${JSON.stringify(n)}){nameWithOwner stargazerCount forkCount description url homepageUrl isArchived isFork createdAt pushedAt primaryLanguage{name} licenseInfo{spdxId} owner{login avatarUrl} repositoryTopics(first:12){nodes{topic{name}}}}`;
  }).join(' ') + '}';
  try {
    const r = await gh('https://api.github.com/graphql', { method: 'POST', body: JSON.stringify({ query: q }) });
    const j = await r.json();
    if (!r.ok) throw new Error('HTTP ' + r.status);
    chunk.forEach((name, k) => { const v = j.data && j.data[`r${k}`]; if (v) meta[name] = v; });
  } catch (e) { errors.push(`graphql chunk ${i}: ${e.message}`); }
}
say(`graphql: ${Object.keys(meta).length}/${list.length} repos`);

for (const [name, v] of Object.entries(meta)) {
  const canon = v.nameWithOwner;
  if (canon !== name) { // renamed: move history
    if (snap[name] && !snap[canon]) snap[canon] = snap[name];
    if (state.repos[name] && !state.repos[canon]) state.repos[canon] = state.repos[name];
    delete snap[name]; delete state.repos[name];
  }
  const s = state.repos[canon] ||= { firstSeen: iso };
  Object.assign(s, {
    desc: v.description || '', url: v.url, home: v.homepageUrl || '', lang: v.primaryLanguage?.name || null,
    license: v.licenseInfo?.spdxId || null, owner: v.owner.login, avatar: v.owner.avatarUrl, created: v.createdAt, pushed: v.pushedAt,
    topics: (v.repositoryTopics?.nodes || []).map(n => n.topic.name), stars: v.stargazerCount, forks: v.forkCount, archived: v.isArchived, fork: v.isFork, checked: iso,
  });
  if (trending[canon] || trending[name]) s.trend = { ...(trending[canon] || trending[name]), at: iso }; else if (s.trend && now - Date.parse(s.trend.at) > 864e5) delete s.trend;
  const arr = snap[canon] ||= [];
  if (!arr.length || nowMin - arr[arr.length - 1][0] >= 50) arr.push([nowMin, v.stargazerCount]);
  else arr[arr.length - 1] = [nowMin, v.stargazerCount];
}
// prune snapshots: full resolution 10 days, then one per day for 120 days
for (const [r, arr] of Object.entries(snap)) {
  const keep = []; const seenDay = new Set();
  for (const p of arr) {
    const age = nowMin - p[0];
    if (age <= 10 * 1440) keep.push(p);
    else if (age <= 120 * 1440) { const dd = Math.floor(p[0] / 1440); if (!seenDay.has(dd)) { seenDay.add(dd); keep.push(p); } }
  }
  if (keep.length) snap[r] = keep; else delete snap[r];
}

// ---------- 5. Enrichment (written by the Worker with Workers AI from README/description; read back here) ----------
const ENRICH_URL = process.env.ENRICH_URL || 'https://star-radar.sinxu-xsy.workers.dev/api/enrichment.json';
let enr = {};
try { const r = await fetch(ENRICH_URL, { headers: { 'user-agent': 'star-radar-collector' } }); if (r.ok) enr = (await r.json()).repos || {}; else errors.push('enrichment fetch: HTTP ' + r.status); } catch (e) { errors.push('enrichment fetch: ' + e.message); }
for (const [r, e] of Object.entries(enr)) if (state.repos[r]) { state.repos[r].ai = e.ai; state.repos[r].cat = e.cat; state.repos[r].en = e.ai ? { one: e.one, who: e.who, at: e.at, model: e.model } : null; }
say(`enrichment known: ${Object.keys(enr).length}`);

// ---------- 6. Board ----------
function deltas(r) {
  const a = snap[r] || []; if (!a.length) return null;
  const last = a[a.length - 1];
  const at = (mins, tol) => { let b = null; for (const p of a) if (last[0] - p[0] >= mins - tol) b = p; return b; };
  const b24 = at(1440, 90), b7 = at(7 * 1440, 180);
  const first = a[0];
  // sparkline: daily-ish points over last 7 days (+ now)
  const sp = []; for (let d = 7; d >= 1; d--) { const p = at(d * 1440, 90); if (p && (!sp.length || sp[sp.length - 1][0] !== p[0])) sp.push(p); }
  const recent = a.filter(p => last[0] - p[0] < 1440); for (const p of recent) if (!sp.length || p[0] > sp[sp.length - 1][0]) sp.push(p);
  return {
    stars: last[1], at: last[0],
    d24: b24 ? last[1] - b24[1] : null, d7: b7 ? last[1] - b7[1] : null,
    since: last[1] - first[1], sinceH: Math.round((last[0] - first[0]) / 60), firstAt: first[0],
    spark: sp.map(p => [p[0], p[1]]),
  };
}
const items = [];
for (const [r, s] of Object.entries(state.repos)) {
  if (s.ai === false || s.archived || s.fork) continue;
  const dl = deltas(r); if (!dl) continue;
  if (nowMin - dl.at > 3 * 1440) continue;
  const tr = s.trend && now - Date.parse(s.trend.at) < 26 * 3600e3 ? { daily: s.trend.daily || null, weekly: s.trend.weekly || null, monthly: s.trend.monthly || null, at: s.trend.at } : null;
  items.push({ repo: r, url: s.url, home: s.home, owner: s.owner, avatar: s.avatar, desc: s.desc, lang: s.lang, license: s.license, topics: s.topics, created: s.created, pushed: s.pushed, forks: s.forks, ai: s.ai ?? null, cat: s.cat || null, firstSeen: s.firstSeen, trend: tr, ...dl });
}
// rank score for "today": 24h snapshot delta if window exists, else GitHub Trending daily, else since-first
const score24 = x => x.d24 != null ? x.d24 : (x.trend?.daily ?? x.since);
const score7 = x => x.d7 != null ? x.d7 : (x.trend?.weekly ?? x.since);
items.sort((a, b) => score24(b) - score24(a));
const oldest = Math.min(...Object.values(snap).map(a => a[0]?.[0] ?? nowMin));
const board = {
  generatedAt: iso, coverageHours: Math.round((nowMin - oldest) / 60), ok: errors.length === 0, sources: { trendingPages: `${trendOk}/${TREND_PAGES.length}`, graphql: `${Object.keys(meta).length}/${list.length}` },
  errors: errors.slice(0, 20), lastGoodAt: (trendOk || Object.keys(meta).length) ? iso : (rd('board.json', {}).lastGoodAt || null),
  items: items.slice(0, 450).map(x => ({ ...x, s24: score24(x), s7: score7(x) })),
};
// ---------- 7. Daily X draft (English, <= 280 chars, never posted) ----------
function xDraft(list) {
  const top = list.filter(x => x.ai && state.repos[x.repo]?.en?.one?.en).slice(0, 3).map(x => ({ ...x, one: state.repos[x.repo].en.one }));
  const day = iso.slice(0, 10);
  const label = top.length && top[0].d24 != null ? '24h' : 'today';
  let lines = top.map((x, i) => `${i + 1}. ${x.repo} +${x.s24.toLocaleString('en-US')}★ — ${x.one.en.replace(/\.$/, '')}`);
  const head = `Fastest-rising AI repos on GitHub (${label}, ${day}):`;
  const tail = `Live radar: stars.incidental.site`;
  const fit = () => [head, ...lines, tail].join('\n');
  while (fit().length > 280 && lines.some(l => l.length > 40)) {
    let i = lines.reduce((m, l, k) => l.length > lines[m].length ? k : m, 0);
    lines[i] = lines[i].slice(0, lines[i].length - 8).replace(/\s+\S*$/, '') + '…';
  }
  return fit().slice(0, 280);
}
board.xDraft = { text: xDraft(board.items), at: iso };
// daily archive (first run of each UTC day keeps the top 10)
const day = iso.slice(0, 10);
const hist = rd('days.json', {});
hist[day] = board.items.filter(x => x.ai).slice(0, 10).map(x => ({ repo: x.repo, s24: x.s24, d24: x.d24, stars: x.stars, cat: x.cat, one: state.repos[x.repo]?.en?.one || null }));
for (const k of Object.keys(hist).sort().slice(0, -60)) delete hist[k];

runs.unshift({ at: iso, trendingPages: trendOk, candidates: cand.size, graphql: Object.keys(meta).length, items: items.length, errors: errors.length });
wr('state.json', state); wr('snap.json', snap); wr('board.json', board); wr('runs.json', runs.slice(0, 60)); wr('days.json', hist);
wr('x-draft.txt', board.xDraft.text + '\n');
say(`board: ${items.length} items; errors: ${errors.length}`); errors.forEach(e => console.log('  ! ' + e));
