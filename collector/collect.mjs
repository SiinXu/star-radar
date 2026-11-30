// Star Radar collector — runs in GitHub Actions (built-in GITHUB_TOKEN + GitHub Models).
// Reads/writes JSON in DATA_DIR (a checkout of the `data` branch). Never invents numbers:
// every star count comes from the GitHub GraphQL API or the GitHub Trending page at run time.
import fs from 'node:fs';
import path from 'node:path';

const DATA = process.env.DATA_DIR || 'data-out';
const TOKEN = process.env.GITHUB_TOKEN;
const MAX_ENRICH = +(process.env.MAX_ENRICH || 24);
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

// ---------- 5. Enrichment via GitHub Models (README / description only) ----------
const HAN = /[\u3400-\u9fff\uf900-\ufaff]/, KANA = /[\u3040-\u30ff]/, HANGUL = /[\uac00-\ud7af]/;
function validEnrich(o) {
  if (!o || typeof o.ai !== 'boolean' || !CATS.includes(o.cat)) return 'shape';
  if (!o.ai) return null;
  for (const L of LOCS) for (const k of ['one', 'who']) {
    const t = o[k]?.[L];
    if (typeof t !== 'string' || t.trim().length < 4 || t.length > 220) return `${k}.${L} len`;
    if (['en', 'ms', 'vi', 'fr', 'es', 'de'].includes(L) && (HAN.test(t) || KANA.test(t) || HANGUL.test(t))) return `${k}.${L} cjk`;
    if (L === 'ko' && (HAN.test(t) || !HANGUL.test(t))) return `${k}.${L} script`;
    if (L === 'ja' && !KANA.test(t)) return `${k}.${L} kana`;
    if ((L === 'zh-cn' || L === 'zh-tw') && !HAN.test(t)) return `${k}.${L} han`;
  }
  return null;
}
async function readme(repo) {
  try {
    const r = await gh(`https://api.github.com/repos/${repo}/readme`, { headers: { accept: 'application/vnd.github.raw' } });
    if (!r.ok) return '';
    let t = await r.text();
    t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<img[^>]*>/gi, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<[^>]+>/g, ' ')
      .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ');
    return t.slice(0, 6000);
  } catch { return ''; }
}
const SYS = `You write neutral, factual one-line summaries of GitHub repositories for a Chinese-first star-tracking site.
Use ONLY facts stated in the repository description and README excerpt you are given. Never invent features, numbers, benchmarks, companies or users. No hype words (revolutionary, best, game-changing). No emoji.
Return strict JSON: {"ai": boolean, "cat": one of ["agents","llm","coding","rag","multimodal","infra","other"], "one": {LOCALE: string}, "who": {LOCALE: string}}
- "ai": true only if the project is mainly about AI/ML (LLMs, agents, ML models, AI tooling, AI apps). Lists of unrelated links, generic dev tools without AI focus => false.
- "cat": agents = agent frameworks/autonomous agents/agent skills; llm = models, LLM apps, chat clients, prompts; coding = AI coding assistants/tools for developers; rag = retrieval, knowledge bases, memory, search; multimodal = voice, speech, image, video, vision; infra = inference/serving/training/eval/MCP servers & infrastructure; other.
- "one": what it is and does, one sentence. Chinese max 40 characters; other languages max 120 characters.
- "who": who it is for (concrete audience + situation), one short phrase. Chinese max 30 characters; others max 90 characters.
- LOCALE keys exactly: zh-cn (Simplified Chinese), zh-tw (Traditional Chinese, Taiwan wording), en, ja (natural Japanese with kana), ko (Hangul only, no Chinese characters), ms (Malay), vi (Vietnamese), fr, es, de.
- In en/ms/vi/fr/es/de/ko text, never use any Chinese or Japanese characters; keep product names in Latin letters as in the repo name.
If "ai" is false you may return empty objects for one and who.`;
async function enrich(repo, m) {
  const body = `Repository: ${repo}\nTopics: ${(m.topics || []).join(', ') || '-'}\nDescription: ${m.desc || '-'}\nREADME excerpt:\n${await readme(repo)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch('https://models.github.ai/inference/chat/completions', {
      method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ model: process.env.MODEL || 'openai/gpt-4.1-mini', temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SYS }, { role: 'user', content: body }] }),
    });
    if (r.status === 429) return { rate: true };
    if (!r.ok) { errors.push(`models ${repo}: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`); return null; }
    const j = await r.json();
    let o; try { o = JSON.parse(j.choices[0].message.content); } catch { o = null; }
    const bad = validEnrich(o);
    if (!bad) return { ai: o.ai, cat: o.cat, one: o.ai ? o.one : null, who: o.ai ? o.who : null, src: m.desc ? 'readme+description' : 'readme', model: j.model || process.env.MODEL || 'openai/gpt-4.1-mini', at: iso };
    errors.push(`models ${repo}: invalid (${bad}) attempt ${attempt + 1}`);
  }
  return null;
}
// priority: most recent growth first
function d24(r) { const a = snap[r] || []; if (a.length < 2) return 0; const last = a[a.length - 1]; let base = null; for (const p of a) if (last[0] - p[0] >= 22 * 60) base = p; return base ? last[1] - base[1] : last[1] - a[0][1]; }
const todo = Object.keys(meta).map(n => meta[n].nameWithOwner).filter(r => { const s = state.repos[r]; return s && !s.archived && !s.fork && (!s.en || (s.en.ai === undefined)) && (s.tries || 0) < 3; })
  .sort((a, b) => ((state.repos[b].trend?.daily || 0) + d24(b)) - ((state.repos[a].trend?.daily || 0) + d24(a)));
let enriched = 0;
for (const r of todo.slice(0, MAX_ENRICH)) {
  const s = state.repos[r];
  const e = await enrich(r, s);
  if (e && e.rate) { errors.push('models: rate limited, stopping enrichment for this run'); break; }
  if (e) { s.en = e; s.ai = e.ai; s.cat = e.cat; enriched++; } else s.tries = (s.tries || 0) + 1;
  await sleep(4500);
}
say(`enriched: ${enriched}, queue left: ${Math.max(0, todo.length - enriched)}`);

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
  if (!s.ai || !s.en?.one || s.archived || s.fork) continue;
  const dl = deltas(r); if (!dl) continue;
  if (nowMin - dl.at > 3 * 1440) continue;
  const tr = s.trend && now - Date.parse(s.trend.at) < 26 * 3600e3 ? { daily: s.trend.daily || null, weekly: s.trend.weekly || null, monthly: s.trend.monthly || null, at: s.trend.at } : null;
  items.push({ repo: r, url: s.url, home: s.home, owner: s.owner, avatar: s.avatar, desc: s.desc, lang: s.lang, license: s.license, topics: s.topics, created: s.created, pushed: s.pushed, forks: s.forks, cat: s.cat, one: s.en.one, who: s.en.who, enAt: s.en.at, enModel: s.en.model, firstSeen: s.firstSeen, trend: tr, ...dl });
}
// rank score for "today": 24h snapshot delta if window exists, else GitHub Trending daily, else since-first
const score24 = x => x.d24 != null ? x.d24 : (x.trend?.daily ?? x.since);
const score7 = x => x.d7 != null ? x.d7 : (x.trend?.weekly ?? x.since);
items.sort((a, b) => score24(b) - score24(a));
const oldest = Math.min(...Object.values(snap).map(a => a[0]?.[0] ?? nowMin));
const board = {
  generatedAt: iso, coverageHours: Math.round((nowMin - oldest) / 60), ok: errors.length === 0, sources: { trendingPages: `${trendOk}/${TREND_PAGES.length}`, graphql: `${Object.keys(meta).length}/${list.length}` },
  errors: errors.slice(0, 20), lastGoodAt: (trendOk || Object.keys(meta).length) ? iso : (rd('board.json', {}).lastGoodAt || null),
  items: items.slice(0, 120).map(x => ({ ...x, s24: score24(x), s7: score7(x) })),
};
// ---------- 7. Daily X draft (English, <= 280 chars, never posted) ----------
function xDraft(list) {
  const top = list.slice(0, 3);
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
board.xDraft = { text: items.length ? xDraft(board.items) : '', at: iso };
// daily archive (first run of each UTC day keeps the top 10)
const day = iso.slice(0, 10);
const hist = rd('days.json', {});
hist[day] = board.items.slice(0, 10).map(x => ({ repo: x.repo, s24: x.s24, d24: x.d24, stars: x.stars, one: x.one, cat: x.cat }));
for (const k of Object.keys(hist).sort().slice(0, -60)) delete hist[k];

runs.unshift({ at: iso, trendingPages: trendOk, candidates: cand.size, graphql: Object.keys(meta).length, enriched, items: items.length, errors: errors.length });
wr('state.json', state); wr('snap.json', snap); wr('board.json', board); wr('runs.json', runs.slice(0, 60)); wr('days.json', hist);
wr('x-draft.txt', board.xDraft.text + '\n');
say(`board: ${items.length} items; errors: ${errors.length}`); errors.forEach(e => console.log('  ! ' + e));
