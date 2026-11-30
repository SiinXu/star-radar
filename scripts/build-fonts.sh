#!/usr/bin/env bash
# Builds the Chinese display-font subsets (glyphs used in the UI strings only).
# zh-cn: Smiley Sans Oblique (得意黑, OFL-1.1, https://github.com/atelier-anchor/smiley-sans) -> renamed "SR Display SC" (OFL reserved-name rule for modified versions)
# zh-tw: Noto Sans TC, wght 900 instance (OFL-1.1) -> "SR Display TC" (Smiley Sans has no Traditional glyphs)
set -euo pipefail
SRC=${SRC:-/workspace/fontsrc}; cd "$(dirname "$0")/.."
node scripts/cjk-glyphs.mjs zh-cn > /tmp/g-sc.txt; node scripts/cjk-glyphs.mjs zh-tw > /tmp/g-tc.txt
fonttools varLib.instancer "$SRC/NotoSansTC.ttf" wght=900 -o /tmp/noto-tc-900.ttf -q
pyftsubset "$SRC/SmileySans-Oblique.ttf" --text-file=/tmp/g-sc.txt --layout-features='*' --output-file=/tmp/sc.ttf
pyftsubset /tmp/noto-tc-900.ttf --text-file=/tmp/g-tc.txt --layout-features='*' --output-file=/tmp/tc.ttf
python3 - <<'P'
from fontTools.ttLib import TTFont
for src, name, out in [('/tmp/sc.ttf','SR Display SC','public/fonts/sr-display-sc.woff2'),('/tmp/tc.ttf','SR Display TC','public/fonts/sr-display-tc.woff2')]:
    f=TTFont(src); n=f['name']
    for r in list(n.names):
        if r.nameID in (1,4,16,21): r.string=name
        elif r.nameID in (6,20): r.string=name.replace(' ','-')
        elif r.nameID == 3: r.string=name+' subset'
    f.flavor='woff2'; f.save(out)
P
ls -la public/fonts/sr-display-*.woff2
