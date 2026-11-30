import { DurableObject } from 'cloudflare:workers';
import { S, LOCS, HTMLLANG, NUMLOC, AUTONYM, CATKEYS } from './i18n.js';
import { enrichOne, MODEL } from './enrich.js';

const PROD = 'https://stars.incidental.site';
const RAW = 'https://raw.githubusercontent.com/SiinXu/star-radar/data/';
const REPO = 'https://github.com/SiinXu/star-radar';
const ASSET_V = '20261130a';
const STALE_MS = 3 * 3600e3;

// ---------------- storage: enrichment (Durable Object, SQLite) ----------------
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const q = ctx.storage.sql;
    q.exec(`CREATE TABLE IF NOT EXISTS enr (repo TEXT PRIMARY KEY, ai INTEGER, cat TEXT, one TEXT, who TEXT, src TEXT, model TEXT, at TEXT, tries INTEGER DEFAULT 0, err TEXT)`);
    q.exec(`CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, msg TEXT)`);
  }
  all() { return this.ctx.storage.sql.exec('SELECT repo, ai, cat, one, who, src, model, at, tries, err FROM enr').toArray(); }
  put(repo, o) {
    this.ctx.storage.sql.exec(`INSERT INTO enr (repo, ai, cat, one, who, src, model, at, tries, err) VALUES (?,?,?,?,?,?,?,?,0,NULL)
      ON CONFLICT(repo) DO UPDATE SET ai=excluded.ai, cat=excluded.cat, one=excluded.one, who=excluded.who, src=excluded.src, model=excluded.model, at=excluded.at, err=NULL`,
      repo, o.ai ? 1 : 0, o.cat, o.one ? JSON.stringify(o.one) : null, o.who ? JSON.stringify(o.who) : null, o.src, o.model, new Date().toISOString());
  }
  fail(repo, err) {
    this.ctx.storage.sql.exec(`INSERT INTO enr (repo, tries, err, at) VALUES (?,1,?,?) ON CONFLICT(repo) DO UPDATE SET tries=tries+1, err=excluded.err, at=excluded.at`, repo, err, new Date().toISOString());
  }
  addLog(msg) { this.ctx.storage.sql.exec('INSERT INTO log (at, msg) VALUES (?,?)', new Date().toISOString(), msg); this.ctx.storage.sql.exec('DELETE FROM log WHERE id < (SELECT MAX(id) - 200 FROM log)'); }
  logs() { return this.ctx.storage.sql.exec('SELECT at, msg FROM log ORDER BY id DESC LIMIT 30').toArray(); }
}
const store = env => env.STORE.get(env.STORE.idFromName('main'));

// ---------------- data loading (memoised per isolate) ----------------
const memo = {};
async function rawJSON(name, ttl = 60) {
  const m = memo[name];
  if (m && Date.now() - m.t < ttl * 1000) return m.v;
  const backupKey = new Request('https://star-radar.backup/' + name);
  try {
    const r = await fetch(RAW + name + '?t=' + Math.floor(Date.now() / 120000), { cf: { cacheTtl: 90, cacheEverything: true }, headers: { 'user-agent': 'star-radar-worker' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const txt = await r.text();
    const v = JSON.parse(txt);
    memo[name] = { t: Date.now(), v };
    caches.default.put(backupKey, new Response(txt, { headers: { 'cache-control': 'public, max-age=1209600' } })).catch(() => { });
    return v;
  } catch (e) {
    if (m) return m.v;
    const b = await caches.default.match(backupKey);
    if (b) { const v = await b.json(); memo[name] = { t: Date.now(), v }; return v; }
    return null;
  }
}
async function enrichMap(env, fresh) {
  if (!fresh && memo.enr && Date.now() - memo.enr.t < 60000) return memo.enr.v;
  const rows = await store(env).all();
  const v = {};
  for (const r of rows) v[r.repo] = { ai: r.ai, cat: r.cat, one: r.one ? JSON.parse(r.one) : null, who: r.who ? JSON.parse(r.who) : null, src: r.src, model: r.model, at: r.at, tries: r.tries, err: r.err };
  memo.enr = { t: Date.now(), v };
  return v;
}
async function model(env) {
  const [board, enr] = await Promise.all([rawJSON('board.json'), enrichMap(env)]);
  if (!board) return { board: null, items: [], enr };
  const items = [];
  for (const x of board.items || []) { const e = enr[x.repo]; if (e && e.ai === 1 && e.one && e.who) items.push({ ...x, cat: e.cat, one: e.one, who: e.who, en: e }); }
  items.sort((a, b) => b.s24 - a.s24);
  items.forEach((x, i) => x.rank24 = i + 1);
  const by7 = [...items].sort((a, b) => b.s7 - a.s7); by7.forEach((x, i) => x.rank7 = i + 1);
  return { board, items, enr };
}

// ---------------- helpers ----------------
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const fmt = (n, L) => new Intl.NumberFormat(NUMLOC[L]).format(n);
const signed = (n, L) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n), L);
const utc = iso => iso ? String(iso).slice(0, 16).replace('T', ' ') + ' UTC' : '';
const day = iso => iso ? String(iso).slice(0, 10) : '';
const minIso = m => new Date(m * 60000).toISOString();
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=120', ...h } });
const T = (L, k, v = {}) => String(S[L][k]).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');

function metric(x, p, L) {
  const t = S[L];
  if (p === '7d') {
    if (x.d7 != null) return { v: x.d7, label: t.m7, kind: 'snap' };
    if (x.trend && x.trend.weekly) return { v: x.trend.weekly, label: t.mWeek, kind: 'trend' };
  } else {
    if (x.d24 != null) return { v: x.d24, label: t.m24, kind: 'snap' };
    if (x.trend && x.trend.daily) return { v: x.trend.daily, label: t.mToday, kind: 'trend' };
  }
  return { v: x.since, label: `${t.since} · ${T(L, 'sinceH', { h: x.sinceH })}`, kind: 'since' };
}

function spark(points, w = 132, h = 36, cls = 'spark') {
  if (!points || points.length < 2) return `<svg class="${cls} building" viewBox="0 0 ${w} ${h}" aria-hidden="true"><line x1="2" y1="${h - 6}" x2="${w - 2}" y2="${h - 6}"/></svg>`;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = v => 2 + (x1 === x0 ? 0 : (v - x0) / (x1 - x0)) * (w - 4), Y = v => h - 4 - (y1 === y0 ? 0.5 : (v - y0) / (y1 - y0)) * (h - 8);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path class="area" d="${d} L${X(last[0]).toFixed(1)} ${h} L${X(points[0][0]).toFixed(1)} ${h} Z"/><path d="${d}"/><circle cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="2.6"/></svg>`;
}

function chart(points, L) {
  const w = 680, h = 190;
  if (!points || points.length < 2) return `<div class="chart empty">${esc(S[L].building)}</div>`;
  const pad = { l: 8, r: 8, t: 16, b: 26 };
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = v => pad.l + (x1 === x0 ? 0 : (v - x0) / (x1 - x0)) * (w - pad.l - pad.r), Y = v => pad.t + (1 - (y1 === y0 ? 0.5 : (v - y0) / (y1 - y0))) * (h - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ');
  const dots = points.map(p => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="2"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(S[L].starsHistory)}: ${fmt(y0, L)} → ${fmt(y1, L)}">
<line class="ax" x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}"/>
<path class="area" d="${d} L${X(x1)} ${h - pad.b} L${X(x0)} ${h - pad.b} Z"/><path class="ln" d="${d}"/>${dots}
<text x="${pad.l}" y="${h - 8}">${esc(utc(minIso(x0)))}</text><text x="${w - pad.r}" y="${h - 8}" text-anchor="end">${esc(utc(minIso(x1)))}</text>
<text x="${w - pad.r}" y="12" text-anchor="end">★ ${fmt(y1, L)}</text><text x="${w - pad.r}" y="${Y(y0) - 4}" text-anchor="end" class="lo">★ ${fmt(y0, L)}</text></svg>`;
}

const STAR = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 .9l2.1 4.4 4.8.6-3.5 3.3.9 4.8L8 11.7 3.7 14l.9-4.8L1.1 5.9l4.8-.6z"/></svg>';
const ARROW = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12L12 4M6 4h6v6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

// ---------------- page shell ----------------
function head(L, { title, desc, path, origin, noindex, extra = '' }) {
  const alts = LOCS.map(l => `<link rel="alternate" hreflang="${HTMLLANG[l]}" href="${origin}/${l}${path}">`).join('') + `<link rel="alternate" hreflang="x-default" href="${origin}/zh-cn${path}">`;
  const cjk = ['zh-cn', 'zh-tw', 'ja', 'ko'].includes(L);
  return `<!doctype html><html lang="${HTMLLANG[L]}" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${origin}/${L}${path}">${alts}
${noindex ? '<meta name="robots" content="noindex">' : ''}
<meta name="theme-color" content="#0B0A09" media="(prefers-color-scheme: dark)"><meta name="theme-color" content="#F3EEE4" media="(prefers-color-scheme: light)">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website"><meta property="og:url" content="${origin}/${L}${path}"><meta name="twitter:card" content="summary">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="alternate" type="application/rss+xml" title="${esc(S[L].brand)} RSS" href="/${L}/feed.xml">
<link rel="preload" href="/fonts/instrument-serif.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/app.css?v=${ASSET_V}">
<script>(function(){try{var t=localStorage.getItem('sr_theme');if(!t)t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.dataset.theme=t}catch(e){}})()</script>
${extra}</head><body class="${cjk ? 'cjk' : 'latin'} loc-${L}">`;
}

function topbar(L, path, origin) {
  const t = S[L];
  const langs = LOCS.map(l => `<li><a href="/${l}${path}" hreflang="${HTMLLANG[l]}" lang="${HTMLLANG[l]}" data-lang="${l}"${l === L ? ' aria-current="true"' : ''}>${esc(AUTONYM[l])}</a></li>`).join('');
  return `<a class="skip" href="#board">${esc(t.skip)}</a>
<header class="top"><a class="mark" href="/${L}/" aria-label="${esc(t.brand)}"><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" stroke-opacity=".35"/><circle cx="16" cy="16" r="8.5" fill="none" stroke="currentColor" stroke-opacity=".35"/><path d="M16 16L27 8" stroke="var(--amber)" stroke-width="2" stroke-linecap="round"/><circle cx="22.5" cy="11" r="2.2" fill="var(--amber)"/></svg><span>${esc(t.brand)}</span></a>
<nav class="tools"><details class="lang"><summary aria-label="${esc(t.langMenu)}"><svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor"/><path d="M1.5 8h13M8 1.5c2 2 2 11 0 13M8 1.5c-2 2-2 11 0 13" fill="none" stroke="currentColor"/></svg><span>${esc(AUTONYM[L])}</span></summary><ul>${langs}</ul></details>
<button class="theme" type="button" aria-label="${esc(t.theme)}"><svg class="ic sun" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><path d="M8 .8v2M8 13.2v2M.8 8h2M13.2 8h2M2.9 2.9l1.4 1.4M11.7 11.7l1.4 1.4M2.9 13.1l1.4-1.4M11.7 4.3l1.4-1.4" stroke="currentColor" stroke-width="1.3"/></svg><svg class="ic moon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7z"/></svg></button></nav></header>`;
}

function footer(L) {
  const t = S[L];
  return `<footer class="foot"><div class="wrap"><p class="fb">${esc(t.footer)}</p><p class="fl"><a href="/${L}/feed.xml">${esc(t.feed)}</a><a href="/api/board.json">${esc(t.data)}</a><a href="/llms.txt">llms.txt</a><a href="${REPO}" rel="noopener">${esc(t.repoCode)} ${ARROW}</a></p></div></footer>
<script src="/assets/app.js?v=${ASSET_V}" defer></script></body></html>`;
}

// ---------------- cards ----------------
function card(x, L, p) {
  const t = S[L];
  const m24 = metric(x, '24h', L), m7 = metric(x, '7d', L);
  const [owner, name] = x.repo.split('/');
  const q = (x.repo + ' ' + (x.one[L] || '') + ' ' + (x.who[L] || '') + ' ' + (x.topics || []).join(' ')).toLowerCase();
  const mm = (m, cls) => `<div class="m ${cls} k-${m.kind}"><strong>${signed(m.v, L)}</strong><small>${esc(m.label)}</small></div>`;
  return `<li class="card" data-repo="${esc(x.repo)}" data-cat="${esc(x.cat)}" data-lang="${esc(x.lang || '')}" data-s24="${x.s24}" data-s7="${x.s7}" data-q="${esc(q)}">
<div class="glow" aria-hidden="true"></div>
<span class="rk" data-r24="${x.rank24}" data-r7="${x.rank7}">${String(p === '7d' ? x.rank7 : x.rank24).padStart(2, '0')}</span>
<div class="ch"><img src="${esc(x.avatar)}&s=64" alt="" width="28" height="28" loading="lazy" decoding="async"><h3><a class="stretch" href="/${L}/r/${esc(x.repo)}/" data-open="${esc(x.repo)}"><span class="ow">${esc(owner)}/</span><span class="nm">${esc(name)}</span></a></h3></div>
<p class="one">${esc(x.one[L])}</p>
<p class="who"><span>${esc(t.who)}</span>${esc(x.who[L])}</p>
<div class="mt">${mm(m24, 'p24')}${mm(m7, 'p7')}${spark(x.spark)}</div>
<div class="meta"><span class="st">${STAR}${fmt(x.stars, L)}</span>${x.lang ? `<span>${esc(x.lang)}</span>` : ''}<span class="tag c-${esc(x.cat)}">${esc(t.cats[x.cat] || x.cat)}</span></div>
</li>`;
}

function detail(x, L, { modal, rank }) {
  const t = S[L];
  const [owner, name] = x.repo.split('/');
  const H = modal ? 'h2' : 'h1';
  const row = (k, v, note = '') => `<div><dt>${esc(k)}</dt><dd>${v}${note ? `<small>${esc(note)}</small>` : ''}</dd></div>`;
  const snapOr = (d, label) => d != null ? row(label, `<b class="g">${signed(d, L)}</b>`) : row(label, `<span class="pending">${esc(t.building)}</span>`, `${t.since} · ${T(L, 'sinceH', { h: x.sinceH })}`);
  const trendRows = x.trend ? [['daily', t.mToday], ['weekly', t.mWeek], ['monthly', t.mMonth]].filter(([k]) => x.trend[k]).map(([k, l]) => row(l, `<b class="tg">${signed(x.trend[k], L)}</b>`)).join('') : '';
  const showDesc = x.desc && (L === 'zh-cn' || L === 'zh-tw' || !CJK.test(x.desc));
  return `<article class="detail" data-repo="${esc(x.repo)}">
<p class="kick"><span class="rk2">#${rank}</span><span class="tag c-${esc(x.cat)}">${esc(t.cats[x.cat] || x.cat)}</span>${x.lang ? `<span>${esc(x.lang)}</span>` : ''}</p>
<${H} id="dt-title" class="dt"><img src="${esc(x.avatar)}&s=96" alt="" width="40" height="40"><span><span class="ow">${esc(owner)}/</span>${esc(name)}</span></${H}>
<p class="one-lg">${esc(x.one[L])}</p>
<p class="who-lg"><span>${esc(t.who)}</span>${esc(x.who[L])}</p>
<dl class="nums">${row(t.totalStars, `<b>${fmt(x.stars, L)}</b>`)}${snapOr(x.d24, t.m24)}${snapOr(x.d7, t.m7)}${row(t.since, `<b class="g">${signed(x.since, L)}</b>`, T(L, 'sinceH', { h: x.sinceH }))}${trendRows}</dl>
<figure class="fig">${chart(x.spark, L)}<figcaption>${esc(t.starsHistory)} · ${esc(t.source)}: GitHub GraphQL API</figcaption></figure>
<dl class="facts">${row(t.firstSeen, esc(utc(x.firstSeen)))}${x.created ? row(t.created, esc(day(x.created))) : ''}${x.pushed ? row(t.pushed, esc(day(x.pushed))) : ''}${x.license ? row(t.license, esc(x.license)) : ''}${row(t.forks, fmt(x.forks || 0, L))}</dl>
${x.topics && x.topics.length ? `<p class="topics"><span>${esc(t.topics)}</span>${x.topics.map(s => `<code>${esc(s)}</code>`).join('')}</p>` : ''}
${showDesc ? `<blockquote class="orig"><span>${esc(t.origDesc)}</span>${esc(x.desc)}</blockquote>` : ''}
<p class="note">${esc(t.aiNote)} (${esc(x.en.model.replace('@cf/', ''))}, ${esc(day(x.en.at))})${x.trend ? ' ' + esc(T(L, 'trendNote', { t: utc(x.trend.at) })) : ''}</p>
<div class="acts"><a class="btn pri" href="${esc(x.url)}" rel="noopener" data-out="github">${esc(t.github)} ${ARROW}</a>${x.home ? `<a class="btn" href="${esc(x.home)}" rel="noopener nofollow" data-out="home">${esc(t.home)} ${ARROW}</a>` : ''}${modal ? `<a class="btn" href="/${L}/r/${esc(x.repo)}/">${esc(t.full)}</a>` : ''}<button class="btn" type="button" data-copy-link="/${L}/r/${esc(x.repo)}/" data-done="${esc(t.copied)}">${esc(t.copyLink)}</button></div>
</article>`;
}

function xDraft(items) {
  const top = items.filter(x => x.one && x.one.en).slice(0, 3);
  if (!top.length) return '';
  const label = top[0].d24 != null ? '24h' : 'today';
  const d = new Date().toISOString().slice(0, 10);
  const head = `Fastest-rising AI repos on GitHub (${label}, ${d}):`, tail = 'Live radar: stars.incidental.site';
  const lines = top.map((x, i) => `${i + 1}. ${x.repo} +${x.s24.toLocaleString('en-US')}★ — ${x.one.en.replace(/\.$/, '')}`);
  const fit = () => [head, ...lines, tail].join('\n');
  let guard = 0;
  while (fit().length > 280 && guard++ < 60) {
    const i = lines.reduce((m, l, k) => l.length > lines[m].length ? k : m, 0);
    lines[i] = lines[i].slice(0, -6).replace(/[\s,;:—-]+\S*$/, '') + '…';
  }
  return fit().slice(0, 280);
}

// ---------------- pages ----------------
async function home(env, L, url, origin) {
  const t = S[L];
  const p = url.searchParams.get('p') === '7d' ? '7d' : '24h';
  const { board, items } = await model(env);
  const [runs, days] = await Promise.all([rawJSON('runs.json', 120), rawJSON('days.json', 300)]);
  const sorted = p === '7d' ? [...items].sort((a, b) => b.s7 - a.s7) : items;
  const stale = board && Date.now() - Date.parse(board.lastGoodAt || board.generatedAt) > STALE_MS;
  const langs = [...new Set(items.map(x => x.lang).filter(Boolean))].sort((a, b) => items.filter(x => x.lang === b).length - items.filter(x => x.lang === a).length).slice(0, 14);
  const cats = CATKEYS.filter(c => items.some(x => x.cat === c));
  const top = items[0];
  const draft = xDraft(items);
  const tick = items.slice(0, 10).map(x => { const m = metric(x, '24h', L); return `<span><b>${esc(x.repo)}</b> <i>${signed(m.v, L)}</i></span>`; }).join('');
  const archive = days ? Object.keys(days).sort().reverse().filter(d => d !== new Date().toISOString().slice(0, 10)).slice(0, 7).map(d => {
    const w = (days[d] || []).find(r => r.one); if (!w) return '';
    return `<li><time>${esc(d)}</time><a href="/${L}/r/${esc(w.repo)}/">${esc(w.repo)}</a><span>${signed(w.s24, L)}</span></li>`;
  }).join('') : '';
  const runRows = (runs || []).slice(0, 6).map(r => `<li><time>${esc(utc(r.at))}</time><span>${r.trendingPages}/11 ${esc(t.runPages)}</span><span>${r.graphql} ${esc(t.runRepos)}</span><span class="${r.errors ? 'bad' : 'ok'}">${r.errors} ${esc(t.runErr)}</span></li>`).join('');
  const html = head(L, { title: t.title, desc: t.desc, path: '/', origin, noindex: !origin.endsWith('incidental.site') })
    + topbar(L, '/', origin)
    + `<main id="main" data-period="${p}">
<section class="hero"><canvas class="dither" aria-hidden="true"></canvas><div class="wrap hero-in">
<p class="kicker"><span class="dot"></span>${esc(t.kicker)}</p>
<h1><span>${esc(t.h1a)}</span> <em>${esc(t.h1b)}</em></h1>
<p class="lede">${esc(t.lede)}</p>
<dl class="stats"><div><dt>${esc(t.updated)}</dt><dd class="mono">${board ? esc(utc(board.generatedAt)) : '—'}</dd></div><div><dt>${esc(t.tracked)}</dt><dd class="mono">${fmt(items.length, L)}</dd></div><div><dt>${esc(t.coverage)}</dt><dd class="mono">${board ? fmt(board.coverageHours, L) + ' ' + esc(t.hours) : '—'}</dd></div><div><dt>${esc(t.next)}</dt><dd class="mono">${esc(t.hourly)}</dd></div></dl>
</div>${tick ? `<div class="ticker" aria-hidden="true"><div class="tk">${tick}${tick}</div></div>` : ''}</section>
${stale ? `<p class="stale wrap" role="status">${esc(T(L, 'stale', { t: utc(board.lastGoodAt) }))}</p>` : ''}
<section class="board wrap" id="board" aria-label="${esc(t.title)}">
<div class="ctl">
<div class="seg" role="group" aria-label="${esc(t.period)}"><a href="?p=24h" data-p="24h"${p === '24h' ? ' aria-current="true"' : ''}>${esc(t.p24)}</a><a href="?p=7d" data-p="7d"${p === '7d' ? ' aria-current="true"' : ''}>${esc(t.p7)}</a></div>
<div class="chips" role="group" aria-label="${esc(t.category)}"><button type="button" data-cat="" aria-pressed="true">${esc(t.all)}</button>${cats.map(c => `<button type="button" data-cat="${c}" aria-pressed="false">${esc(t.cats[c])}</button>`).join('')}</div>
<div class="filt"><label class="sel"><span class="vh">${esc(t.plang)}</span><select id="flang"><option value="">${esc(t.langAll)}</option>${langs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}</select></label>
<label class="srch"><span class="vh">${esc(t.search)}</span><input id="fq" type="search" placeholder="${esc(t.search)}" autocomplete="off"></label></div>
</div>
${items.length ? `<ol class="grid" id="grid">${sorted.map(x => card(x, L, p)).join('')}</ol><p class="empty" id="empty" hidden>${esc(t.empty)}</p>` : `<p class="empty">${esc(t.noData)}</p>`}
</section>
${draft ? `<section class="xd wrap" aria-labelledby="xd-h"><div class="xd-in"><h2 id="xd-h">${esc(t.xTitle)}</h2><p class="xd-note">${esc(t.xNote)}</p><pre id="xdraft" lang="en">${esc(draft)}</pre><p class="xd-foot"><span class="mono">${draft.length}/280 ${esc(t.chars)}</span><button class="btn" type="button" data-copy="#xdraft" data-done="${esc(t.copied)}">${esc(t.copy)}</button></p></div></section>` : ''}
${archive ? `<section class="arch wrap" aria-labelledby="ar-h"><h2 id="ar-h">${esc(t.archiveTitle)}</h2><ol>${archive}</ol></section>` : ''}
<section class="method wrap" id="method" aria-labelledby="me-h"><h2 id="me-h">${esc(t.methodTitle)}</h2>
<ol class="steps"><li><span>01</span><p>${esc(t.m1)}</p></li><li><span>02</span><p>${esc(t.m2)}</p></li><li><span>03</span><p>${esc(t.m3)}</p></li><li><span>04</span><p>${esc(t.m4)}</p></li></ol>
${runRows ? `<div class="runs"><h3>${esc(t.runsTitle)}</h3><ul>${runRows}</ul></div>` : ''}</section>
</main>
<dialog class="dlg" id="dlg" aria-labelledby="dt-title"><div class="sheet"><button class="x" type="button" data-close aria-label="${esc(t.close)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.6"/></svg></button><div class="dbody" id="dbody"></div></div></dialog>`
    + footer(L);
  return html;
}

async function repoPage(env, L, repo, url, origin) {
  const t = S[L];
  const { items } = await model(env);
  const x = items.find(i => i.repo.toLowerCase() === repo.toLowerCase());
  if (!x) return null;
  if (url.searchParams.get('frag') === '1') return detail(x, L, { modal: true, rank: x.rank24 });
  const title = `${x.repo} · ${t.brand}`;
  return head(L, { title, desc: x.one[L] + ' ' + t.who + ': ' + x.who[L], path: `/r/${x.repo}/`, origin, noindex: !origin.endsWith('incidental.site') })
    + topbar(L, `/r/${x.repo}/`, origin)
    + `<main id="main" class="page wrap"><p class="back"><a href="/${L}/#board">← ${esc(t.back)}</a></p>${detail(x, L, { modal: false, rank: x.rank24 })}</main>` + footer(L);
}

async function feed(env, L, origin) {
  const t = S[L];
  const { items, board } = await model(env);
  const days = await rawJSON('days.json', 300) || {};
  const enr = await enrichMap(env);
  const entries = [];
  const today = new Date().toISOString().slice(0, 10);
  if (items.length) entries.push({ d: today, list: items.slice(0, 10).map(x => ({ repo: x.repo, s24: x.s24, one: x.one[L] })) , at: board.generatedAt });
  for (const d of Object.keys(days).sort().reverse()) {
    if (d === today) continue;
    const list = (days[d] || []).filter(r => enr[r.repo] && enr[r.repo].one).map(r => ({ repo: r.repo, s24: r.s24, one: enr[r.repo].one[L] }));
    if (list.length) entries.push({ d, list, at: d + 'T23:59:00Z' });
    if (entries.length >= 20) break;
  }
  const xmlEsc = s => esc(s);
  const body = entries.map(e => `<item><title>${xmlEsc(`${t.brand} · ${e.d} · ${e.list[0].repo} ${signed(e.list[0].s24, L)}`)}</title><link>${origin}/${L}/</link><guid isPermaLink="false">star-radar-${L}-${e.d}</guid><pubDate>${new Date(e.at).toUTCString()}</pubDate><description>${xmlEsc('<ol>' + e.list.map(r => `<li><a href="https://github.com/${r.repo}">${esc(r.repo)}</a> ${signed(r.s24, L)} — ${esc(r.one)}</li>`).join('') + '</ol>')}</description></item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xmlEsc(t.title)}</title><link>${origin}/${L}/</link><description>${xmlEsc(t.desc)}</description><language>${HTMLLANG[L]}</language>${body}</channel></rss>`;
}

async function llms(env, origin) {
  const { items, board } = await model(env);
  return `# Star Radar (stars.incidental.site)

> Hourly snapshots of real GitHub star counts for AI-focused open-source repositories, ranked by 24-hour and 7-day star gains. Each repo has a one-line summary and "who it is for", written from its own README/description, in 10 languages. Made by Incidental AI. No payments, no affiliate links.

## How the numbers work
- Star counts: GitHub GraphQL API, recorded hourly by GitHub Actions (${REPO}/blob/main/.github/workflows/collect.yml).
- 24h / 7d gain = current snapshot minus the snapshot 24 h / 7 days earlier. When a repo has less history, the site says "since first tracked" and shows GitHub Trending's own number (github.com/trending) separately, labeled with its source and time.
- Candidates: GitHub Trending (daily/weekly/monthly) + a daily GitHub Search pass over AI topics.
- Summaries: Workers AI (${MODEL}) from the README/description only.

## Pages
- Chinese (default): ${origin}/zh-cn/  · English: ${origin}/en/  · Other: ${LOCS.filter(l => !['zh-cn', 'en'].includes(l)).map(l => `${origin}/${l}/`).join(' ')}
- Repo page: ${origin}/en/r/{owner}/{repo}/
- Data: ${origin}/api/board.json · RSS: ${origin}/en/feed.xml · Raw snapshots: ${REPO}/tree/data

## Current top 10 (24h window, updated ${board ? board.generatedAt : 'n/a'})
${items.slice(0, 10).map((x, i) => `${i + 1}. ${x.repo} — ${x.one.en} (stars ${x.stars}; gain ${x.s24}${x.d24 != null ? ' in 24h' : x.trend && x.trend.daily ? ' today per GitHub Trending' : ' since first tracked'}) https://github.com/${x.repo}`).join('\n')}
`;
}

function pickLang(req) {
  const c = (req.headers.get('cookie') || '').match(/sr_lang=([a-z-]+)/);
  if (c && LOCS.includes(c[1])) return c[1];
  const al = (req.headers.get('accept-language') || '').toLowerCase();
  for (const part of al.split(',')) {
    const tag = part.split(';')[0].trim();
    if (!tag) continue;
    if (/^zh-(tw|hk|mo|hant)/.test(tag)) return 'zh-tw';
    if (tag.startsWith('zh')) return 'zh-cn';
    const b = tag.split('-')[0];
    if (LOCS.includes(b)) return b;
  }
  return 'zh-cn';
}

const HTMLH = (origin, extra = {}) => ({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', ...(origin.endsWith('incidental.site') ? {} : { 'x-robots-tag': 'noindex' }), ...extra });

async function enrichRun(env, n = 6) {
  const board = await rawJSON('board.json', 30);
  if (!board) return { done: 0, msg: 'no board' };
  const enr = await enrichMap(env, true);
  const st = store(env);
  const queue = (board.items || []).filter(x => { const e = enr[x.repo]; return !e || (e.ai == null && (e.tries || 0) < 3); }).sort((a, b) => b.s24 - a.s24).slice(0, n);
  let ok = 0, bad = 0; const notes = [];
  for (const x of queue) {
    const r = await enrichOne(env, x);
    if (r.ok) { await st.put(x.repo, r.ok); ok++; notes.push(x.repo + (r.ok.ai ? ':ai' : ':no')); }
    else { await st.fail(x.repo, r.err); bad++; notes.push(x.repo + ':x ' + r.err); }
  }
  memo.enr = null;
  const left = (board.items || []).filter(x => !enr[x.repo]).length - ok;
  if (queue.length) await st.addLog(`enrich ok=${ok} bad=${bad} left≈${left} ${notes.join(' ')}`.slice(0, 900));
  return { ok, bad, left, notes };
}

export default {
  async scheduled(ev, env, ctx) { ctx.waitUntil(enrichRun(env, 6)); },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const origin = url.origin;
    const p = url.pathname;
    try {
      if (p === '/') return new Response(null, { status: 302, headers: { location: `/${pickLang(req)}/`, 'cache-control': 'no-store', vary: 'accept-language, cookie' } });
      if (p === '/__enrich') {
        if (!env.ADMIN_KEY || req.headers.get('authorization') !== 'Bearer ' + env.ADMIN_KEY) return new Response('no', { status: 403 });
        return J(await enrichRun(env, +(url.searchParams.get('n') || 6)), 200, { 'cache-control': 'no-store' });
      }
      if (p === '/api/board.json') {
        const { board, items } = await model(env);
        if (!board) return J({ error: 'no data yet' }, 503);
        return J({ generatedAt: board.generatedAt, lastGoodAt: board.lastGoodAt, coverageHours: board.coverageHours, source: 'GitHub GraphQL API snapshots + github.com/trending', items: items.map(({ en, ...x }) => ({ ...x, summaryModel: en.model, summaryAt: en.at })) });
      }
      if (p === '/api/enrichment.json') {
        const enr = await enrichMap(env);
        const repos = {};
        for (const [k, e] of Object.entries(enr)) if (e.ai != null) repos[k] = { ai: e.ai === 1, cat: e.cat, one: e.one, who: e.who, model: e.model, at: e.at };
        return J({ model: MODEL, repos });
      }
      if (p === '/api/log.json') return J(await store(env).logs(), 200, { 'cache-control': 'no-store' });
      if (p === '/x-draft.txt') { const { items } = await model(env); return new Response(xDraft(items) + '\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' } }); }
      if (p === '/llms.txt') return new Response(await llms(env, origin), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=600' } });
      if (p === '/feed.xml') return Response.redirect(origin + '/zh-cn/feed.xml', 301);
      if (p === '/robots.txt') return new Response(origin.endsWith('incidental.site') ? `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
      if (p === '/sitemap.xml') {
        const { items } = await model(env);
        const urls = LOCS.map(l => `${origin}/${l}/`).concat(...LOCS.map(l => items.slice(0, 120).map(x => `${origin}/${l}/r/${x.repo}/`)));
        return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${esc(u)}</loc></url>`).join('')}</urlset>`, { headers: { 'content-type': 'application/xml' } });
      }
      const m = p.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(\/.*)?$/);
      if (m && LOCS.includes(m[1])) {
        const L = m[1], rest = m[2] || '';
        if (rest === '') return Response.redirect(`${origin}/${L}/${url.search}`, 301);
        if (rest === '/') return new Response(await home(env, L, url, origin), { headers: HTMLH(origin) });
        if (rest === '/feed.xml') return new Response(await feed(env, L, origin), { headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
        const r = rest.match(/^\/r\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/?$/);
        if (r) {
          const html = await repoPage(env, L, r[1], url, origin);
          if (html) return new Response(html, { headers: HTMLH(origin) });
        }
      }
      const a = await env.ASSETS.fetch(req);
      if (a.status !== 404) return a;
      return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>404 · Star Radar</title><link rel="stylesheet" href="/assets/app.css?v=${ASSET_V}"><body class="latin"><main class="wrap nf"><h1>404</h1><p><a href="/">Star Radar</a></p></main></body>`, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
    } catch (e) {
      return new Response('error: ' + (e && e.message), { status: 500 });
    }
  },
};
