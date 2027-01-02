/**
 * Which font sets each character of a text (Decision 2): one font per run,
 * chosen by Unicode Script, never by Script_Extensions.
 *
 * - A text's CJK characters are set in one CJK font: Japanese when it has kana,
 *   Korean when it has Hangul, otherwise the diagram's Han style, since the
 *   same Han code point is drawn differently in Chinese, Japanese and Korean.
 * - Latin, Cyrillic and Greek letters are set in Noto Sans.
 * - A text with Arabic letters is set in Noto Sans Arabic, its Latin letters
 *   too, which that font draws alike: a line of it is one run, which a
 *   renderer puts in order by itself (`textDirection.ts`).
 * - Everything else — spaces, digits, punctuation, the middle dot — joins the
 *   run before it, or the first run after it at a text's start.
 * - A character the chosen font lacks falls back through the CJK fonts, then
 *   Noto Sans — from Noto Sans Arabic, to Noto Sans first; one none of them has
 *   is reported missing and set in Noto Sans, measured as its missing-glyph
 *   box.
 *
 * Pure.
 */
import { isWideCjkPunctuation } from '../../lib/paper/textWrap';
import type { DiagramHanStyle } from '../document/diagramDocument';
import { CJK_FONT_KEYS, type CjkFontKey, type DiagramFontKey } from './diagramFontFaces';

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;
const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u;
const LATIN = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;
const ARABIC = /\p{Script=Arabic}/u;
/** The Arabic block: its comma, its digits and its marks too, whose script Unicode calls common or inherited. */
const ARABIC_BLOCK = /[\u0600-\u06ff]/;

type ScriptKind = 'cjk' | 'latin' | 'arabic' | 'common';

function kindOf(grapheme: string): ScriptKind {
  if (CJK.test(grapheme) || isWideCjkPunctuation(grapheme.codePointAt(0) ?? 0)) return 'cjk';
  if (isArabicText(grapheme)) return 'arabic';
  if (LATIN.test(grapheme)) return 'latin';
  return 'common';
}

/** Whether a text has an Arabic letter, sign or digit. */
export function isArabicText(text: string): boolean {
  return ARABIC.test(text) || ARABIC_BLOCK.test(text);
}

/** The CJK font a text's CJK characters are set in. */
export function textCjkKey(text: string, hanStyle: DiagramHanStyle): CjkFontKey {
  if (KANA.test(text)) return 'jp';
  if (HANGUL.test(text)) return 'kr';
  return hanStyle;
}

/**
 * Whether a text's CJK characters are set in the diagram's Han style
 * (`textCjkKey`): it has some — Han, Bopomofo or wide CJK punctuation — and no
 * kana or Hangul to say which language they are.
 */
export function textUsesHanStyle(text: string): boolean {
  if (KANA.test(text) || HANGUL.test(text)) return false;
  for (const character of text) if (kindOf(character) === 'cjk') return true;
  return false;
}

// Joiners and variation selectors draw as nothing; a tab or a line break, as
// a space or nothing (a page's text and an upload's alike).
const NO_GLYPH = /^[\t\n\r]$|\p{Default_Ignorable_Code_Point}/u;

/**
 * Whether a character needs no glyph of its own: the one answer the font
 * loader and the setter both give, so a text never fetches a face for a
 * character nothing draws.
 */
export function needsNoGlyph(character: string): boolean {
  return NO_GLYPH.test(character);
}

export interface FontAssignment {
  /** Each grapheme's font. */
  fonts: DiagramFontKey[];
  /** The graphemes no font has, in order. */
  missing: string[];
}

/**
 * Each grapheme's font. `covers(key, grapheme)` says whether a font that is
 * available has every code point of the grapheme; an unavailable font covers
 * nothing.
 */
export function assignFonts(
  graphemes: readonly string[],
  cjkKey: CjkFontKey,
  covers: (key: DiagramFontKey, grapheme: string) => boolean
): FontAssignment {
  return coverFonts(graphemes, scriptFonts(graphemes, cjkKey), covers);
}

/**
 * Each grapheme's font by its script alone: a CJK character in `cjkKey`, a
 * Latin, Cyrillic or Greek one in Noto Sans, or among Arabic letters in Noto
 * Sans Arabic with them, and anything else in the font of the run it follows.
 * Where `arabic` is false an Arabic letter is anything else: no font of the run
 * has it, and it is reported missing.
 */
export function scriptFonts(
  graphemes: readonly string[],
  cjkKey: CjkFontKey,
  { arabic = true }: { arabic?: boolean } = {}
): DiagramFontKey[] {
  const kinds = graphemes.map((grapheme) => {
    const kind = kindOf(grapheme);
    return kind === 'arabic' && !arabic ? 'common' : kind;
  });
  const letters: DiagramFontKey = kinds.includes('arabic') ? 'arabic' : 'latin';
  const strong: (DiagramFontKey | null)[] = kinds.map((kind) =>
    kind === 'cjk' ? cjkKey : kind === 'common' ? null : letters
  );
  const first = strong.find((font): font is DiagramFontKey => font !== null) ?? 'latin';
  const fonts: DiagramFontKey[] = [];
  let previous: DiagramFontKey | null = null;
  for (const font of strong) {
    const chosen: DiagramFontKey = font ?? previous ?? first;
    fonts.push(chosen);
    previous = chosen;
  }
  return fonts;
}

/**
 * Each grapheme in the font chosen for it, or, where that font lacks it, the
 * first other font that has it.
 */
export function coverFonts(
  graphemes: readonly string[],
  chosen: readonly DiagramFontKey[],
  covers: (key: DiagramFontKey, grapheme: string) => boolean
): FontAssignment {
  const fonts = [...chosen];
  const missing: string[] = [];
  fonts.forEach((font, index) => {
    const grapheme = graphemes[index]!;
    if (covers(font, grapheme)) return;
    const fallback = fallbacks(font).find((key) => covers(key, grapheme));
    if (fallback) {
      fonts[index] = fallback;
    } else {
      // Measured, and named, as the bundled font's missing-glyph box: the
      // page never names a font it did not embed.
      fonts[index] = 'latin';
      missing.push(grapheme);
    }
  });
  return { fonts, missing };
}

/** Where a character the font lacks is looked for: the other CJK fonts, then Noto Sans; one of an Arabic text's, in Noto Sans first. */
function fallbacks(font: DiagramFontKey): DiagramFontKey[] {
  if (font === 'arabic') return ['latin', ...CJK_FONT_KEYS];
  return [...CJK_FONT_KEYS, 'latin' as const].filter((key) => key !== font);
}
