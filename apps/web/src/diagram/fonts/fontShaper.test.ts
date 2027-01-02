// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as hb from 'harfbuzzjs';
import { describe, expect, it } from 'vitest';
import { fixtureShaper } from './diagramFonts.fixtures';

const FILE = resolve(process.cwd(), 'src/diagram/fonts/NotoSansArabic-Regular.ttf');
const bytes = new Uint8Array(readFileSync(FILE));

/** A run's width as HarfBuzz's own wrapper gives it: another way to the same number. */
function shapedWidth(text: string): number {
  const font = new hb.Font(new hb.Face(new hb.Blob(bytes)));
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.setDirection(hb.Direction.RTL);
  buffer.setScript('Arab');
  hb.shape(font, buffer);
  return buffer.getGlyphPositions().reduce((sum, { xAdvance }) => sum + xAdvance, 0);
}

const sum = (advances: readonly number[]) => advances.reduce((total, each) => total + each, 0);

describe('fontShaper', () => {
  it('measures a run as HarfBuzz shapes it, its letters joined', async () => {
    const shaper = await fixtureShaper();
    for (const text of [
      'اطوِ الزاوية اليسرى إلى الحافة اليمنى',
      'كرّر الخطوات من 4 إلى 7 على اليسار.',
      '1. ضيّق كل قرن (3/4)',
    ]) {
      expect(sum(shaper.advances('regular', bytes, text)), text).toBe(shapedWidth(text));
    }
  });

  it('gives a letter the width its neighbours give it, and a mark none', async () => {
    const shaper = await fixtureShaper();
    const advances = (text: string) => shaper.advances('regular', bytes, text);
    const [alone] = advances('ب');
    const [first, inside, last] = advances('ببب');
    expect(new Set([alone, first, inside, last]).size).toBe(4);
    // A shadda adds nothing over its letter.
    expect(advances('رّ')).toEqual([...advances('ر'), 0]);
  });

  it('has nothing to measure in an empty text', async () => {
    const shaper = await fixtureShaper();
    expect(shaper.advances('regular', bytes, '')).toEqual([]);
  });
});
