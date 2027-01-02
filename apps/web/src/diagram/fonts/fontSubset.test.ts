import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureShaper } from './diagramFonts.fixtures';
import { readFontMetrics } from './fontMetrics';
import { createFontSubsetter } from './fontSubset';

const require = createRequire(import.meta.url);
const wasm = () => readFileSync(require.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm'));
const font = (name: string) =>
  new Uint8Array(readFileSync(resolve(process.cwd(), 'src/diagram/fonts', name)));

describe('createFontSubsetter', () => {
  it('cuts a font to a page’s characters, keeping their advances', async () => {
    const subsetter = await createFontSubsetter(wasm());
    const regular = font('NotoSans-Regular.ttf');
    const cut = subsetter.subset('latin-400', regular, 'Fold P onto Q.');
    expect(cut.length).toBeLessThan(regular.length / 4);
    const before = readFontMetrics(regular);
    const after = readFontMetrics(cut);
    for (const character of 'Fold P onto Q.') {
      expect(after.has(character.codePointAt(0)!)).toBe(true);
      expect(after.advance(character.codePointAt(0)!)).toBe(
        before.advance(character.codePointAt(0)!)
      );
    }
    expect(after.has('Z'.codePointAt(0)!)).toBe(false);
  });

  it('keeps one face per font, and cuts again from it', async () => {
    const subsetter = await createFontSubsetter(wasm());
    const regular = font('NotoSans-Regular.ttf');
    const a = subsetter.subset('latin-400', regular, 'ab');
    const b = subsetter.subset('latin-400', regular, 'abc');
    expect(b.length).toBeGreaterThan(a.length);
  });

  it('keeps how a font’s letters join where they do, and the shapes they join in', async () => {
    const subsetter = await createFontSubsetter(wasm());
    const shaper = await fixtureShaper();
    const arabic = font('NotoSansArabic-Regular.ttf');
    const text = 'اطوِ الزاوية (4) إلى الأعلى.';
    const joined = subsetter.subset('arabic-400', arabic, text, true);
    expect(joined.length).toBeLessThan(arabic.length / 4);
    const whole = shaper.advances('whole', arabic, text);
    expect(shaper.advances('joined', joined, text)).toEqual(whole);
    const apart = subsetter.subset('arabic-400', arabic, text);
    expect(shaper.advances('apart', apart, text)).not.toEqual(whole);
  });

  it('keeps the bracket a run that reads from right to left turns one into', async () => {
    const subsetter = await createFontSubsetter(wasm());
    const cut = subsetter.subset('arabic-400', font('NotoSansArabic-Regular.ttf'), 'أ(', true);
    expect(readFontMetrics(cut).has(')'.codePointAt(0)!)).toBe(true);
  });
});
