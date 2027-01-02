"""Build the Diagram's Arabic face from its pinned upstream source.

    python scripts/diagram-fonts/build_arabic.py [--cache DIR] [--out DIR]

Needs the toolchain of build_fonts.py (requirements.txt), whose steps it uses.
Regular and Bold go to apps/web/src/diagram/fonts/, committed like the Latin
bundle, with their OFL. They are no part of the frozen v1 set (v1-lock.json):
its files, its manifest and its sources.json stay as they are, and this face
has a source list and a lock of its own, arabic-sources.json and
arabic-lock.json. A rebuild gives the bytes in that lock, or `check_fonts.py`
fails.

- **The joining rules are kept, and nothing else.** Arabic letters change shape
  with their neighbours, which only a font's GSUB says, and GPOS puts the marks
  over and under them. `FEATURES` is what a reader needs to draw a word at all.
  Kerning and optional ligatures go, as in every other face, so a line is as
  wide in every renderer as HarfBuzz measures it (`fontShaper.ts`).
- **Its own Latin stays.** The source draws Latin letters, digits and signs as
  Noto Sans does, at the same widths. An Arabic text is set whole in this face
  (`fontScripts.ts`), so a line of it is one run, which a renderer puts in
  order from right to left by itself.
- **The presentation forms go** (U+FB50-U+FDFF, U+FE70-U+FEFF): codes from
  before fonts could join letters, a third of the file. A text has the letters.
"""
import argparse
import io
import json
import os

from fontTools.ttLib import TTFont

import build_fonts
from build_platform import require_cjk_build_platform

FEATURES = ('ccmp', 'isol', 'init', 'medi', 'fina', 'rlig', 'rtlm', 'mark', 'mkmk')
PRESENTATION_FORMS = ((0xFB50, 0xFDFF), (0xFE70, 0xFEFF))


def kept(code_point):
    return not any(first <= code_point <= last for first, last in PRESENTATION_FORMS)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--cache', default=os.path.join(build_fonts.REPO, 'artifacts', 'diagram-fonts', 'sources'))
    parser.add_argument('--out', default=os.path.join(build_fonts.REPO, 'apps', 'web', 'src', 'diagram', 'fonts'))
    args = parser.parse_args()
    try:
        # Removing overlaps draws other outlines on macOS, as it does for the CJK files.
        require_cjk_build_platform()
    except RuntimeError as error:
        parser.error(str(error))
    with open(os.path.join(build_fonts.HERE, 'arabic-sources.json'), encoding='utf-8') as source_file:
        sources = json.load(source_file)
    os.makedirs(args.cache, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)
    path = build_fonts.source(args.cache, sources, 'NotoSansArabic')
    build_fonts.licence(sources, 'NotoSansArabic', args.out)
    for style in build_fonts.WEIGHTS:
        buffer = io.BytesIO()
        build_fonts.instance(path, 'Noto Sans Arabic', style).save(buffer)
        font = TTFont(io.BytesIO(buffer.getvalue()))
        text = ''.join(chr(code_point) for code_point in font.getBestCmap() if kept(code_point))
        data = build_fonts.cut(font, text, FEATURES)
        out = os.path.join(args.out, f'NotoSansArabic-{style}.ttf')
        with open(out, 'wb') as font_file:
            font_file.write(data)
        print(out, len(data), build_fonts.sha256(data), flush=True)


if __name__ == '__main__':
    main()
