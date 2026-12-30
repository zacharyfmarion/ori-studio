import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { graphemesOf } from '../../lib/paper/textWrap';
import { DEFAULT_DIAGRAM_STYLE, type KnownDiagramAnnotation } from '../document/diagramDocument';
import { arabicFixtureFonts, fixtureShaper } from '../fonts/diagramFonts.fixtures';
import type { DiagramFonts } from '../fonts/diagramFonts';
import { textEms } from './annotationModel';
import { annotationDrawing, annotationMarks, annotationTextRuns } from './annotationPrimitives';
import { arabicAdvances } from './arabicAdvances';

/** A label in Arabic (`implementation-plans/diagram-arabic-text.md`), against the bundled Noto Sans Arabic. */
let fonts: DiagramFonts;
beforeAll(async () => {
  fonts = arabicFixtureFonts(await fixtureShaper());
});
/** What each UTF-16 unit of a text is set at, shaped, in thousandths of an em. */
const shaped = (text: string, bold = false) =>
  fonts.font('arabic', bold ? 700 : 400)!.metrics.joined!(text);
const sum = (advances: readonly (number | null)[]) =>
  advances.reduce<number>((total, each) => total + (each ?? 0), 0);

const label = (
  text: string,
  more: Partial<KnownDiagramAnnotation> = {}
): KnownDiagramAnnotation => ({
  id: 'l-1',
  kind: 'label',
  from: [0.3, 0.3],
  to: [0.3, 0.3],
  text,
  ...more,
});

describe('a label’s width in Arabic', () => {
  it.each([false, true])(
    'is every letter’s, digit’s and sign’s of the Arabic block, alone and joined, as the bundled font sets it (bold: %s)',
    (bold) => {
      const BEH = '\u0628';
      let letters = 0;
      for (let codePoint = 0x600; codePoint <= 0x6ff; codePoint += 1) {
        const letter = String.fromCodePoint(codePoint);
        const own = arabicAdvances([letter], bold)[0]!;
        // A mark is part of its letter, and a symbol counted a whole em, as one no font has a width for.
        if (!/[\p{L}\p{N}\p{P}]/u.test(letter)) {
          expect(own, codePoint.toString(16)).toBeNull();
          continue;
        }
        letters += 1;
        for (const text of [letter, BEH + letter, letter + BEH, BEH + letter + BEH]) {
          expect(arabicAdvances([...text], bold), `U+${codePoint.toString(16)}`).toEqual(
            shaped(text, bold)
          );
        }
      }
      expect(letters).toBeGreaterThan(150);
    }
  );

  it('is its words’ as they are set, with their digits, brackets and Latin letters, a lam and alef within 0.04 em', () => {
    for (const text of [
      'اطوِ إلى الخلف',
      'كرّر من 4 إلى 7 (الوجه الآخر).',
      'A وB، ثم C؟',
      'لا، بلا ألأم',
      // A letter kept from joining the next, as Persian writes it.
      'می‌شود',
    ]) {
      for (const bold of [false, true]) {
        const pairs = text.match(/ل[اأإآ]/g)?.length ?? 0;
        const short = sum(shaped(text, bold)) / 1000 - textEms(text, bold);
        expect(short, `${text} ${bold}`).toBeGreaterThanOrEqual(-1e-9);
        expect(short, `${text} ${bold}`).toBeLessThanOrEqual(0.04 * pairs + 1e-9);
      }
    }
  });

  it('leaves a Latin letter or a space to the font’s other table', () => {
    expect(arabicAdvances(graphemesOf('A ب'))).toEqual([null, null, shaped('ب')[0]]);
  });
});

describe('a label that reads from right to left', () => {
  const drawn = (text: string) =>
    renderToStaticMarkup(
      <>
        {annotationMarks(
          annotationDrawing([label(text)], { width: 1, height: 1 }, 1000, DEFAULT_DIAGRAM_STYLE)
        )}
      </>
    );

  it('is written between the marks that say so, in Noto Sans Arabic, and any other as it always was', () => {
    expect(drawn('اطوِ (2)')).toContain(
      '<tspan font-family="&#x27;Noto Sans Arabic&#x27;, sans-serif" font-weight="400">\u202bاطوِ (2)\u202c</tspan>'
    );
    expect(drawn('Fold اطوِ')).toContain('>Fold اطوِ</tspan>');
    expect(drawn('Fold (2)')).toContain(
      '<tspan font-family="&#x27;Noto Sans&#x27;, sans-serif" font-weight="400">Fold (2)</tspan>'
    );
  });

  it('asks for Noto Sans Arabic at its weight', () => {
    const faces = annotationTextRuns([label('اطوِ'), label('كوب', { bold: true })], 'sc').map(
      ({ face }) => face
    );
    expect(faces).toEqual([
      { key: 'arabic', weight: 400 },
      { key: 'arabic', weight: 700 },
    ]);
  });
});
