// One-liner + "who it's for" in 10 locales, written by Workers AI from the repo's own README/description only.
import { LOCS } from './i18n.js';
export const MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';
const CATS = ['agents', 'llm', 'coding', 'rag', 'multimodal', 'infra', 'other'];
const HAN = /[\u3400-\u9fff\uf900-\ufaff]/, KANA = /[\u3040-\u30ff]/, HANGUL = /[\uac00-\ud7af]/;

export function validEnrich(o) {
  if (!o || typeof o.ai !== 'boolean' || !CATS.includes(o.cat)) return 'shape';
  if (!o.ai) return null;
  for (const L of LOCS) for (const k of ['one', 'who']) {
    const t = o[k] && o[k][L];
    if (typeof t !== 'string' || t.trim().length < 3 || t.length > 240) return `${k}.${L} len`;
    if (['en', 'ms', 'vi', 'fr', 'es', 'de'].includes(L) && (HAN.test(t) || KANA.test(t) || HANGUL.test(t))) return `${k}.${L} cjk`;
    if (L === 'ko' && (HAN.test(t) || KANA.test(t) || !HANGUL.test(t))) return `${k}.${L} script`;
    if (L === 'ja' && !KANA.test(t)) return `${k}.${L} kana`;
    if ((L === 'zh-cn' || L === 'zh-tw') && (!HAN.test(t) || KANA.test(t))) return `${k}.${L} han`;
  }
  return null;
}

const SYS = `You write neutral, factual one-line summaries of GitHub repositories for a star-tracking site.
Use ONLY facts stated in the repository description and README excerpt you are given. Never invent features, numbers, benchmarks, companies or users. No hype words (revolutionary, best, powerful, game-changing). No emoji. No star counts.
Return ONLY strict JSON: {"ai": boolean, "cat": "agents"|"llm"|"coding"|"rag"|"multimodal"|"infra"|"other", "one": {LOCALE: string}, "who": {LOCALE: string}}
- ai: true only if the project is mainly about AI/ML (LLMs, AI agents, ML models, AI developer tooling, AI apps, MCP servers for AI assistants). Generic software, awesome-lists of non-AI links, games, OS tools => false.
- cat: agents = agent frameworks, autonomous agents, agent skills/plugins; llm = models, LLM apps, chat clients, prompt collections; coding = AI coding assistants and AI tools for programmers; rag = retrieval, knowledge bases, memory, AI search; multimodal = speech, voice, image, video, vision; infra = inference/serving/training/fine-tuning/evaluation/MCP infrastructure; other.
- one: what it is and what it does, one sentence. Chinese at most 40 characters, Japanese/Korean at most 60 characters, other languages at most 120 characters.
- who: who should use it and when, one short phrase (concrete audience). Chinese at most 28 characters, Japanese/Korean at most 45, others at most 90.
- LOCALE keys exactly: "zh-cn" (Simplified Chinese), "zh-tw" (Traditional Chinese, Taiwan usage), "en", "ja" (natural Japanese that uses kana), "ko" (Hangul only, never Chinese characters), "ms" (Malay), "vi" (Vietnamese), "fr", "es", "de".
- In en, ms, vi, fr, es, de and ko never write any Chinese or Japanese characters. Keep product names in Latin letters.
- If ai is false, return "one": {} and "who": {}.`;

async function readme(repo) {
  for (const f of ['README.md', 'readme.md', 'README.MD', 'Readme.md', 'README.rst', 'README']) {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${f}`, { headers: { 'user-agent': 'star-radar' }, cf: { cacheTtl: 3600 } });
      if (!r.ok) continue;
      let t = (await r.text()).slice(0, 30000);
      t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<img[^>]*>/gi, '').replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/<[^>]+>/g, ' ').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ');
      return t.slice(0, 5000);
    } catch { }
  }
  return '';
}

function parseJSON(s) {
  if (!s) return null;
  if (typeof s === 'object') return s;
  s = String(s).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

export async function enrichOne(env, item) {
  const rd = await readme(item.repo);
  if (!rd && !item.desc) return { err: 'no readme/description' };
  const user = `Repository: ${item.repo}\nTopics: ${(item.topics || []).join(', ') || '-'}\nDescription: ${item.desc || '-'}\nREADME excerpt:\n${rd || '-'}\n\n/no_think`;
  let lastBad = '';
  for (let i = 0; i < 2; i++) {
    let out;
    try { out = await env.AI.run(MODEL, { messages: [{ role: 'system', content: SYS }, { role: 'user', content: user + (lastBad ? `\n\nYour previous answer was rejected (${lastBad}). Follow the script rules exactly.` : '') }], max_tokens: 2200, temperature: 0.2 }); }
    catch (e) { return { err: 'ai ' + String(e).slice(0, 120) }; }
    const content = out?.choices?.[0]?.message?.content ?? out?.response;
    const o = parseJSON(content);
    const bad = validEnrich(o);
    if (!bad) return { ok: { ai: o.ai, cat: o.cat, one: o.ai ? o.one : null, who: o.ai ? o.who : null, src: rd ? (item.desc ? 'readme+description' : 'readme') : 'description', model: MODEL } };
    lastBad = bad;
  }
  return { err: 'invalid ' + lastBad };
}
