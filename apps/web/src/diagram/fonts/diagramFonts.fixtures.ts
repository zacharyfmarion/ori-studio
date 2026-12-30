/**
 * The diagram's fonts for tests, read from the repository: Noto Sans and Noto
 * Sans Arabic as the app bundles them, and the cut-down Noto Sans SC fixtures
 * beside them. Node only.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  DIAGRAM_FONT_FAMILY,
  type DiagramFontKey,
  type DiagramFontWeight,
} from './diagramFontFaces';
import { joinedMetrics, type DiagramFonts, type LoadedDiagramFont } from './diagramFonts';
import { readFontMetrics } from './fontMetrics';
import { createFontShaper, type FontShaper } from './fontShaper';
import { createFontSubsetter, type FontSubsetter } from './fontSubset';

const FONT_DIR = resolve(process.cwd(), 'src/diagram/fonts');
const FILES: Partial<Record<string, string>> = {
  'latin-400': 'NotoSans-Regular.ttf',
  'latin-700': 'NotoSans-Bold.ttf',
  'sc-400': 'fixtures/NotoSansSC-Regular.fixture.ttf',
  'sc-700': 'fixtures/NotoSansSC-Bold.fixture.ttf',
};

const loaded = new Map<string, LoadedDiagramFont>();

/** Noto Sans and the Chinese fixture face, at both weights. */
export const FIXTURE_FONTS: DiagramFonts = {
  font(key: DiagramFontKey, weight: DiagramFontWeight): LoadedDiagramFont | null {
    const id = `${key}-${weight}`;
    const file = FILES[id];
    if (!file) return null;
    let font = loaded.get(id);
    if (!font) {
      const bytes = new Uint8Array(readFileSync(resolve(FONT_DIR, file)));
      font = {
        key,
        weight,
        family: DIAGRAM_FONT_FAMILY[key],
        tier: 'common',
        bytes,
        metrics: readFontMetrics(bytes),
      };
      loaded.set(id, font);
    }
    return font;
  },
  unavailable: [],
};

/** A file of harfbuzzjs, the package the app loads its wasm from. */
const harfbuzzFile = (name: string) =>
  readFileSync(createRequire(import.meta.url).resolve(`harfbuzzjs/dist/${name}`));

/** hb-subset, from the package the app loads it from. */
export function fixtureSubsetter(): Promise<FontSubsetter> {
  return createFontSubsetter(harfbuzzFile('harfbuzz-subset.wasm'));
}

/** HarfBuzz's shaper, from the package the app loads it from. */
export function fixtureShaper(): Promise<FontShaper> {
  return createFontShaper(harfbuzzFile('harfbuzz.wasm'));
}

/** {@link FIXTURE_FONTS} with Noto Sans Arabic at both weights, which `shaper` ({@link fixtureShaper}) measures. */
export function arabicFixtureFonts(shaper: FontShaper): DiagramFonts {
  const arabic = new Map(
    ([400, 700] as const).map((weight): [DiagramFontWeight, LoadedDiagramFont] => {
      const file = `NotoSansArabic-${weight === 700 ? 'Bold' : 'Regular'}.ttf`;
      const bytes = new Uint8Array(readFileSync(resolve(FONT_DIR, file)));
      const metrics = joinedMetrics(shaper, `arabic-${weight}`, bytes);
      return [
        weight,
        {
          key: 'arabic',
          weight,
          family: DIAGRAM_FONT_FAMILY.arabic,
          tier: 'bundled',
          bytes,
          metrics,
        },
      ];
    })
  );
  return {
    font: (key, weight) =>
      key === 'arabic' ? arabic.get(weight)! : FIXTURE_FONTS.font(key, weight),
    unavailable: [],
  };
}
