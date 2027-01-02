import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { graphemesOf } from '../../lib/paper/textWrap';
import type { DiagramFontKey, DiagramFontWeight } from '../fonts/diagramFontFaces';
import { arabicFixtureFonts, fixtureShaper } from '../fonts/diagramFonts.fixtures';
import { readFontMetrics, type FontMetrics } from '../fonts/fontMetrics';
import { assignFonts, textCjkKey, textUsesHanStyle } from '../fonts/fontScripts';
import { fontTextSetter, type FontLookup } from './fontTextSetter';

/**
 * Against the real fonts: the bundled Latin pair, and CJK fixtures cut from the
 * built common tiers (`src/diagram/fonts/fixtures/`, a few dozen characters
 * each, advances unchanged).
 */
const FONT_DIR = resolve(process.cwd(), 'src/diagram/fonts');
const read = (path: string) => readFontMetrics(readFileSync(resolve(FONT_DIR, path)));
const FONTS: Partial<Record<string, FontMetrics>> = {
  'latin-400': read('NotoSans-Regular.ttf'),
  'latin-700': read('NotoSans-Bold.ttf'),
  'sc-400': read('fixtures/NotoSansSC-Regular.fixture.ttf'),
  'sc-700': read('fixtures/NotoSansSC-Bold.fixture.ttf'),
  'tc-400': read('fixtures/NotoSansTC-Regular.fixture.ttf'),
  'jp-400': read('fixtures/NotoSansJP-Regular.fixture.ttf'),
  'kr-400': read('fixtures/NotoSansKR-Regular.fixture.ttf'),
};
const lookup: FontLookup = (key, weight) => FONTS[`${key}-${weight}`] ?? null;
const only =
  (...faces: string[]): FontLookup =>
  (key, weight) =>
    faces.includes(`${key}-${weight}`) ? (FONTS[`${key}-${weight}`] ?? null) : null;

/** A run's width the long way: each code point's advance, scaled to mm. */
function widthOf(text: string, face: string, sizeMm: number): number {
  const metrics = FONTS[face]!;
  let units = 0;
  for (const character of text) units += metrics.advance(character.codePointAt(0)!);
  return (units * sizeMm) / metrics.unitsPerEm;
}

const covers =
  (fonts: FontLookup, weight: DiagramFontWeight) => (key: DiagramFontKey, grapheme: string) => {
    const metrics = fonts(key, weight);
    return !!metrics && [...grapheme].every((character) => metrics.has(character.codePointAt(0)!));
  };

describe('assignFonts', () => {
  it('sets letters in Noto Sans, CJK in the text’s CJK font, and the rest with the run before it', () => {
    // The middle dot is Han by Script_Extensions, Common by Script: it stays with "Crane".
    const graphemes = graphemesOf('Crane · 千纸 鹤');
    const { fonts, missing } = assignFonts(graphemes, 'sc', covers(lookup, 400));
    expect(fonts).toEqual([...Array<string>(8).fill('latin'), 'sc', 'sc', 'sc', 'sc']);
    expect(missing).toEqual([]);
  });

  it('starts a text with the first run it has', () => {
    const { fonts } = assignFonts(graphemesOf('「千纸鹤」'), 'sc', covers(lookup, 400));
    expect(new Set(fonts)).toEqual(new Set(['sc']));
  });

  it('picks Japanese for kana, Korean for Hangul, the Han style otherwise', () => {
    expect(textCjkKey('鶴を折ります', 'sc')).toBe('jp');
    expect(textCjkKey('종이학', 'tc')).toBe('kr');
    expect(textCjkKey('千纸鹤', 'tc')).toBe('tc');
  });

  it('says a text is set in the Han style where it has Han, Bopomofo or wide punctuation and no kana or Hangul', () => {
    expect(textUsesHanStyle('千纸鹤')).toBe(true);
    expect(textUsesHanStyle('Crane 鶴')).toBe(true);
    expect(textUsesHanStyle('ㄓˇ')).toBe(true);
    expect(textUsesHanStyle('Fold、then')).toBe(true);
    // Kana or Hangul say which language the Han is: the style sets none of it.
    expect(textUsesHanStyle('鶴を折ります')).toBe(false);
    expect(textUsesHanStyle('종이학 鶴')).toBe(false);
    expect(textUsesHanStyle('Журавлик, crane')).toBe(false);
    expect(textUsesHanStyle('')).toBe(false);
  });

  it('falls back to another CJK font for a character its own lacks, and reports one none has', () => {
    // 纸 is simplified: the Japanese fixture has no glyph for it, the Chinese one does.
    const { fonts, missing } = assignFonts(graphemesOf('鶴纸𠀀'), 'jp', covers(lookup, 400));
    expect(fonts.slice(0, 2)).toEqual(['jp', 'sc']);
    expect(missing).toEqual(['𠀀']);
  });

  it('sets a text with Arabic letters in Noto Sans Arabic, its Latin letters and digits with them, and what that lacks in another', () => {
    const arabic = (key: DiagramFontKey, grapheme: string) =>
      key === 'arabic' ? !'½纸'.includes(grapheme) : covers(lookup, 400)(key, grapheme);
    const fontsOf = (text: string) => assignFonts(graphemesOf(text), 'sc', arabic).fonts;
    expect(new Set(fontsOf('4. اطوِ A وB، ثم ١٢٣؟'))).toEqual(new Set(['arabic']));
    expect(fontsOf('طي ½ و纸')).toEqual([
      ...Array<string>(3).fill('arabic'),
      'latin',
      'arabic',
      'arabic',
      'sc',
    ]);
    // A text without them stays as it was.
    expect(new Set(fontsOf('Fold A onto B, 1–3.'))).toEqual(new Set(['latin']));
  });
});

describe('fontTextSetter', () => {
  const setter = () => fontTextSetter(lookup, 'sc');

  it('measures a line by the fonts’ own advances, run by run', () => {
    const line = setter().line('Crane · 千纸鹤', 3.8, 700);
    expect(line.runs.map((run) => [run.font, run.text])).toEqual([
      ['latin-700', 'Crane · '],
      ['sc-700', '千纸鹤'],
    ]);
    expect(line.runs[0]!.widthMm).toBeCloseTo(widthOf('Crane · ', 'latin-700', 3.8), 9);
    expect(line.runs[1]!.xMm).toBeCloseTo(line.runs[0]!.widthMm, 9);
    expect(line.widthMm).toBeCloseTo(
      widthOf('Crane · ', 'latin-700', 3.8) + widthOf('千纸鹤', 'sc-700', 3.8),
      9
    );
  });

  it('breaks Chinese between characters but never before closing punctuation', () => {
    const text = '将底角向上折至顶角，压实折痕后展开。将底角向上折至顶角，压实折痕后展开。';
    const set = setter().paragraph(text, 20, 3.2, 99);
    expect(set.lines.length).toBeGreaterThan(2);
    for (const line of set.lines) {
      expect(line.widthMm).toBeLessThanOrEqual(20 + 1e-9);
      expect(line.text[0]).not.toMatch(/[，。]/u);
    }
    expect(set.lines.map((line) => line.text).join('')).toBe(text);
  });

  it('keeps Korean words whole', () => {
    const text = '아래 모서리를 위 모서리에 맞춰 접고 단단히 접은 뒤 펼칩니다.';
    const words = new Set(text.split(' '));
    for (const line of fontTextSetter(lookup, 'sc').paragraph(text, 18, 3.2, 99).lines) {
      for (const word of line.text.split(' ')) expect(words.has(word)).toBe(true);
    }
  });

  it('sets a decomposed accent as the font’s own letter', () => {
    const set = setter().paragraph('Pliez le cafe\u0301.', 60, 3.2, 1);
    expect(set.lines[0]!.text).toBe('Pliez le café.');
    expect(set.lines[0]!.widthMm).toBeCloseTo(widthOf('Pliez le café.', 'latin-400', 3.2), 9);
  });

  it('keeps the instruction’s own line breaks', () => {
    expect(
      setter()
        .paragraph('Fold.\n\nUnfold.', 60, 3.2, 9)
        .lines.map((line) => line.text)
    ).toEqual(['Fold.', '', 'Unfold.']);
  });

  it('cuts text past its lines with "…" that fits, in the font before it', () => {
    const text = '将底角向上折至顶角，压实折痕后展开。将底角向上折至顶角，压实折痕后展开。';
    const set = setter().paragraph(text, 20, 3.2, 2);
    expect(set.lines).toHaveLength(2);
    expect(set.linesNeeded).toBeGreaterThan(2);
    const last = set.lines[1]!;
    expect(last.ellipsis).toBe(true);
    expect(last.text.endsWith('…')).toBe(true);
    expect(last.runs.at(-1)!.font).toBe('sc-400');
    expect(last.widthMm).toBeLessThanOrEqual(20 + 1e-9);
  });

  it('marks a cut that falls between paragraphs, and keeps it inside the line', () => {
    const set = setter().paragraph('Fold the corner up.\nUnfold.\nTurn over.', 30, 3.2, 2);
    expect(set.lines.map((line) => line.text)).toEqual(['Fold the corner up.', 'Unfold.…']);
    expect(set.lines[1]!.widthMm).toBeLessThanOrEqual(30);
  });

  it('reports characters no loaded font has, and sets them in Noto Sans’s box', () => {
    const set = fontTextSetter(only('latin-400', 'latin-700'), 'sc');
    const line = set.paragraph('Crane 鶴', 60, 3.2, 1).lines[0]!;
    expect([...set.missing]).toEqual(['鶴']);
    expect(line.runs.map((run) => run.font)).toEqual(['latin-400']);
  });
});

/**
 * The title block's description (Zach, 2026-10-15: "if I like indent a paragraph it should stay indented"): its
 * spaces kept as a text editor's pre-wrap keeps them, each kept space room before the next run.
 */
describe('fontTextSetter, its spaces kept (pre-wrap)', () => {
  const S = 3.2;
  const space = widthOf(' ', 'latin-400', S);
  const kept = (text: string, widthMm = 200, maxLines = 99) =>
    fontTextSetter(lookup, 'sc').paragraph(text, widthMm, S, maxLines, 400, 'pre-wrap');
  const runs = (line: { runs: { text: string; xMm: number }[] }) =>
    line.runs.map(({ text, xMm }) => [text, Number(xMm.toFixed(6))]);

  it('keeps a paragraph’s indent, as room before its first letter', () => {
    const [line] = kept('    Fold the corner up.').lines;
    expect(line!.text).toBe('    Fold the corner up.');
    expect(runs(line!)).toEqual([['Fold the corner up.', Number((4 * space).toFixed(6))]]);
    expect(line!.widthMm).toBeCloseTo(
      4 * space + widthOf('Fold the corner up.', 'latin-400', S),
      9
    );
  });

  it('keeps a run of spaces, a single space set as before', () => {
    const [line] = kept('Fold   it up.').lines;
    const fold = widthOf('Fold', 'latin-400', S);
    expect(runs(line!)).toEqual([
      ['Fold', 0],
      ['it up.', Number((fold + 3 * space).toFixed(6))],
    ]);
  });

  it('sets a tab as four spaces', () => {
    expect(runs(kept('\tFold.').lines[0]!)).toEqual(runs(kept('    Fold.').lines[0]!));
  });

  it('keeps every blank line between paragraphs, and none at either end', () => {
    expect(kept('\n\nFirst.\n\n\nSecond.\n\n').lines.map((line) => line.text)).toEqual([
      'First.',
      '',
      '',
      'Second.',
    ]);
  });

  it('continues a wrapped line of an indented paragraph at the margin', () => {
    const set = kept('    Fold the bottom corner up to the top corner and unfold.', 40);
    expect(set.lines.length).toBeGreaterThan(1);
    expect(set.lines[0]!.runs[0]!.xMm).toBeCloseTo(4 * space, 9);
    for (const line of set.lines.slice(1)) expect(line.runs[0]!.xMm).toBe(0);
    for (const line of set.lines) expect(line.widthMm).toBeLessThanOrEqual(40 + 1e-9);
  });

  it('cuts with "…" at its last line, blank lines and indents counted', () => {
    const set = kept(
      '  First.\n\n  Second, which is long enough to wrap onto a line of its own.\n\nThird.',
      40,
      4
    );
    expect(set.lines).toHaveLength(4);
    expect(set.linesNeeded).toBeGreaterThan(4);
    expect(set.lines[1]!.text).toBe('');
    expect(set.lines[2]!.runs[0]!.xMm).toBeCloseTo(2 * space, 9);
    expect(set.lines[3]!.ellipsis).toBe(true);
    expect(set.lines[3]!.widthMm).toBeLessThanOrEqual(40 + 1e-9);
  });

  it('leaves every other text as it was: runs of spaces one space, no indent', () => {
    expect(
      fontTextSetter(lookup, 'sc')
        .paragraph('    Fold   it.', 200, S, 99)
        .lines.map((line) => line.text)
    ).toEqual(['Fold it.']);
  });
});

/** Against the bundled Noto Sans Arabic, its joined letters measured by HarfBuzz as the app measures them. */
describe('fontTextSetter, from right to left', () => {
  const S = 3.2;
  let arabic: FontLookup;
  beforeAll(async () => {
    const fonts = arabicFixtureFonts(await fixtureShaper());
    arabic = (key, weight) => fonts.font(key, weight)?.metrics ?? null;
  });
  const set = (text: string, widthMm = 200, maxLines = 99, spaces?: 'pre-wrap', runIn?: string) =>
    fontTextSetter(arabic, 'sc').paragraph(text, widthMm, S, maxLines, 400, spaces, runIn);
  /** A run's width as HarfBuzz shapes it. */
  const shaped = (text: string, weight: DiagramFontWeight = 400) =>
    (arabic('arabic', weight)!.joined!(text).reduce((sum, each) => sum + each, 0) * S) / 1000;

  it('sets a line as one run, as wide as its letters are joined, with its digits, brackets and Latin letters', () => {
    const text = 'اطوِ A وB معًا (4 مرّات)، ثم افتح.';
    const [line] = set(text).lines;
    expect(line).toMatchObject({
      text,
      rtl: true,
      runs: [{ font: 'arabic-400', text, xMm: 0, rtl: true }],
    });
    expect(line!.widthMm).toBeCloseTo(shaped(text), 9);
    // Each letter by itself is another shape, and another width.
    const apart = [...text].reduce((sum, letter) => sum + shaped(letter), 0);
    expect(line!.widthMm).toBeLessThan(apart - S);
  });

  it('breaks between words, each line measured as it stands', () => {
    const text = 'اطوِ الزاوية اليسرى إلى الحافة اليمنى بحيث تكون حافة اللسان العلوية أفقية.';
    const { lines } = set(text, 30);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.map((line) => line.text).join(' ')).toBe(text);
    for (const line of lines) {
      expect(line.widthMm).toBeCloseTo(shaped(line.text), 9);
      expect(line.widthMm).toBeLessThanOrEqual(30 + 1e-9);
    }
  });

  it('puts a step’s number at the right of the caption it is run into, and the room between them in neither', () => {
    const [line] = set('اطوِ إلى أسفل.', 200, 99, undefined, '12:').lines;
    // From the right: the number, its colon, a space, the caption.
    const [number, colon, caption] = line!.runs;
    expect(line).toMatchObject({ text: '12: اطوِ إلى أسفل.', rtl: true });
    expect(line!.runs).toHaveLength(3);
    expect(caption).toMatchObject({ font: 'arabic-400', text: 'اطوِ إلى أسفل.', xMm: 0, rtl: true });
    expect(colon).toMatchObject({ font: 'latin-700', text: ':', weight: 700, rtl: true });
    expect(colon!.xMm).toBeCloseTo(caption!.widthMm + shaped(' '), 9);
    expect(number).toMatchObject({ font: 'latin-700', text: '12', weight: 700 });
    expect(number!.xMm).toBeCloseTo(colon!.xMm + colon!.widthMm, 9);
    expect(line!.widthMm).toBeCloseTo(number!.xMm + number!.widthMm, 9);
  });

  it('keeps a character from another font where it stands among the words', () => {
    const [line] = set('طي ½ العرض').lines;
    const [before, half, after] = line!.runs;
    expect(line!.runs.map(({ font, text }) => [font, text])).toEqual([
      ['arabic-400', 'طي'],
      ['latin-400', '½'],
      ['arabic-400', 'العرض'],
    ]);
    const space = shaped(' ');
    expect(after!.xMm).toBe(0);
    expect(half!.xMm).toBeCloseTo(after!.widthMm + space, 9);
    expect(before!.xMm).toBeCloseTo(half!.xMm + half!.widthMm + space, 9);
    expect(line!.widthMm).toBeCloseTo(before!.xMm + before!.widthMm, 9);
  });

  it('cuts with "…" in the line’s own run, and inside its room', () => {
    const { lines } = set('اطوِ الزاوية اليسرى إلى الحافة اليمنى ثم افتحها من جديد.', 24, 2);
    const last = lines.at(-1)!;
    expect(last.ellipsis).toBe(true);
    expect(last.runs).toHaveLength(1);
    expect(last.runs[0]!.text.endsWith('…')).toBe(true);
    expect(last.widthMm).toBeLessThanOrEqual(24 + 1e-9);
  });

  it('cuts to its room with the letter before "…" in the shape it ends a word in, wider than inside one', () => {
    for (let widthMm = 8; widthMm < 40; widthMm += 0.5) {
      const [line] = set('طيّة الجيب البسيطة ببطء', widthMm, 1).lines;
      expect(line!.widthMm, `${widthMm}`).toBeCloseTo(shaped(line!.text), 9);
      expect(line!.widthMm, `${widthMm}`).toBeLessThanOrEqual(widthMm + 1e-9);
    }
  });

  it('lets go of joiners and lone marks at once as it cuts, not shaping the line again for each', () => {
    let shapings = 0;
    const counted: FontLookup = (key, weight) => {
      const metrics = arabic(key, weight);
      if (!metrics?.joined) return metrics;
      const joined = (text: string) => {
        shapings += 1;
        return metrics.joined!(text);
      };
      return { ...metrics, joined };
    };
    const letters = 'ب'.repeat(41);
    // Room for the letters while the last of them joins the next, and not for the shape it ends a word in.
    const widthMm = shaped(`${letters}…`) - 0.1;
    const text = letters + '\u2060\u064b'.repeat(1000) + 'ص'.repeat(60);
    const [line] = fontTextSetter(counted, 'sc').paragraph(text, widthMm, S, 1).lines;
    expect(line!.text).toBe(`${'ب'.repeat(40)}…`);
    expect(shapings).toBeLessThan(10);
  });

  it('keeps the digits a verse sign holds, which make a line no wider, as it cuts after them', () => {
    const verse = '\u06dd١٢٣';
    const widthMm = shaped(`${verse}ب…`) - 0.1;
    const [line] = set(`${verse}${'ب'.repeat(40)}`, widthMm, 1).lines;
    expect(line!.text).toBe(`${verse}…`);
  });

  it('keeps the spaces of a note as typed: an indent as room at its right, the rest as spaces no renderer collapses', () => {
    const [line] = set('  - لا   مقص.', 200, 99, 'pre-wrap').lines;
    const [words] = line!.runs;
    expect(line!.runs).toHaveLength(1);
    expect(words!.text).toBe('- لا\u00a0\u00a0\u00a0مقص.');
    expect(words!.xMm).toBe(0);
    expect(words!.widthMm).toBeCloseTo(shaped('- لا   مقص.'), 9);
    expect(line!.widthMm).toBeCloseTo(words!.widthMm + 2 * shaped(' '), 9);
  });

  it('leaves a paragraph that reads from left to right at the left, Arabic words in it or not', () => {
    const { lines } = set('Fold الزاوية up.\nUnfold.\nاقلب.');
    expect(lines.map((line) => line.rtl)).toEqual([undefined, undefined, true]);
    expect(lines[0]!.runs).toHaveLength(1);
    expect(lines[0]!.runs[0]).not.toHaveProperty('rtl');
  });

  it('sets every other text as it does with no Arabic font there is', () => {
    const text = 'Fold A onto B, 1–3. 将底角向上折 아래 ½';
    expect(set(text, 30)).toEqual(fontTextSetter(arabic, 'sc').paragraph(text, 30, S, 99));
  });
});
