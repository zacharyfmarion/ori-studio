/**
 * The words in a step's drawing, in the fonts the exports set them in
 * (`uploadText.ts`) and embed: a drawing is made on its own, where the app's
 * fonts do not reach.
 */
import { INLINE_LABEL_FONT } from '../../lib/stepDiagram/DiagramPrimitives';
import type { DiagramHanStyle } from '../document/diagramDocument';
import { browserFontSource } from '../fonts/browserFontSource';
import { browserFontSubsetter } from '../fonts/browserFontSubsetter';
import { loadDiagramFonts } from '../fonts/diagramFonts';
import { embeddedFontFaces } from '../fonts/fontEmbedding';
import { fontTextSetter } from '../pages/fontTextSetter';
import { setUploadText, uploadTextFamily, uploadTextRuns } from '../upload/uploadText';

/** `markup` with its words set, and the `@font-face` rules they need: none for one without words. */
export async function inDiagramFonts(
  markup: string,
  hanStyle: DiagramHanStyle
): Promise<{ markup: string; fonts: string }> {
  // A References picture's letters are in the app's font.
  const named = markup.replaceAll(
    `font-family="${INLINE_LABEL_FONT}"`,
    `font-family="${uploadTextFamily('latin')}"`
  );
  const texts = uploadTextRuns(named, hanStyle).map(({ face: { key, weight }, text }) =>
    key === 'latin' ? { text, weight } : { text, weight, cjk: key }
  );
  if (texts.length === 0) return { markup: named, fonts: '' };
  const [fonts, subsetter] = await Promise.all([
    loadDiagramFonts(texts, hanStyle, browserFontSource),
    browserFontSubsetter(),
  ]);
  const setter = fontTextSetter(
    (key, weight) => fonts.font(key, weight)?.metrics ?? null,
    hanStyle
  );
  const used = new Map<string, string>();
  const set = setUploadText(named, hanStyle, setter.runs, (face, characters) =>
    used.set(face, (used.get(face) ?? '') + characters)
  );
  return { markup: set, fonts: embeddedFontFaces(used, fonts, subsetter) };
}
