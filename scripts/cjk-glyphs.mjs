// Prints every non-Latin character used in one locale's UI strings — input for the display-font subsets:
//   node scripts/cjk-glyphs.mjs zh-cn > g.txt && pyftsubset SmileySans-Oblique.ttf --text-file=g.txt --flavor=woff2 ...
// See scripts/build-fonts.sh. Re-run whenever zh UI strings change.
import { S } from '../src/i18n.js';
const L = process.argv[2] || 'zh-cn', set = new Set();
const walk = v => typeof v === 'string' ? [...v].forEach(c => set.add(c)) : v && typeof v === 'object' ? Object.values(v).forEach(walk) : 0;
walk(S[L]);
process.stdout.write([...set].filter(c => c.codePointAt(0) > 0x2000).join(''));
