/**
 * The fonts a page uses, embedded in it (Decision 2): each face cut to the
 * characters the page sets in it, with no layout features but those that join
 * letters, as a data-URI `@font-face` — which an SVG shown as an `<img>`
 * renders, where a linked font would not load.
 *
 * Pure but for the subsetter, which is handed in once its wasm is loaded.
 */
import { bytesToBase64 } from '../../lib/base64';
import { joinsLetters, parseFontFaceId } from './diagramFontFaces';
import type { DiagramFonts, LoadedDiagramFont } from './diagramFonts';
import type { FontSubsetter } from './fontSubset';

/** Characters by face id (`sc-400`): what a page sets in each. */
export type FontUsage = ReadonlyMap<string, string>;

/**
 * Each face `usage` has characters in, cut to them, in a stable order: what a
 * page embeds, and what the PDF writer is handed. A face that is not loaded is
 * left out: its characters were set in another.
 */
export function usedFontSubsets(
  usage: FontUsage,
  fonts: DiagramFonts,
  subsetter: FontSubsetter
): { font: LoadedDiagramFont; bytes: Uint8Array }[] {
  return [...usage.keys()].sort().flatMap((id) => {
    const face = parseFontFaceId(id);
    const font = face ? fonts.font(face.key, face.weight) : null;
    const text = usage.get(id) ?? '';
    if (!font || text === '') return [];
    const fontId = `${id}-${font.tier}`;
    return [{ font, bytes: subsetter.subset(fontId, font.bytes, text, joinsLetters(font.key)) }];
  });
}

/** The page's `@font-face` rules, one per face it uses ({@link usedFontSubsets}). */
export function embeddedFontFaces(
  usage: FontUsage,
  fonts: DiagramFonts,
  subsetter: FontSubsetter
): string {
  return usedFontSubsets(usage, fonts, subsetter)
    .map(
      ({ font, bytes }) =>
        `@font-face{font-family:'${font.family}';font-weight:${font.weight};font-style:normal;` +
        `src:url(data:font/ttf;base64,${bytesToBase64(bytes)}) format('truetype')}`
    )
    .join('\n');
}
