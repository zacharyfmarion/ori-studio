import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOUNTAIN_COLOR, DEFAULT_VALLEY_COLOR } from '../../lib/paper/paperStyle';
import {
  FOLD_PAIR_SIZE,
  foldPairSrc,
  NAMED_FOLD_IDS,
  SEQUENCE_PICTURE_IDS,
  SEQUENCE_STRIP,
  TREE_CARD,
} from './foldPageFigures';

/**
 * The page lays its pictures out from numbers in `foldPageFigures.ts`, and the pictures
 * are files `scripts/capture-fold-page-figures.mjs` writes. A capture taken again at
 * another size would slide the wrong part of a strip into the window, or crop a step's
 * card, in the browser and without a word; this is where it is said.
 */

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../public');

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function numberOf(tag: string, name: string): number {
  const value = new RegExp(`\\s${name}="([\\d.]+)"`).exec(tag)?.[1];
  if (value === undefined) throw new Error(`No ${name} in ${tag}`);
  return Number(value);
}

/** Every `<svg>` tag of a picture: its own, then those of the pictures nested in it, in file order. */
function svgTags(src: string): string[] {
  const tags = readFileSync(join(PUBLIC_DIR, src), 'utf8').match(/<svg[^>]*>/g) ?? [];
  if (tags.length === 0) throw new Error(`${src} is not an SVG`);
  return tags;
}

/** A picture's own size. */
function sizeOf(src: string): { width: number; height: number } {
  const [root = ''] = svgTags(src);
  return { width: numberOf(root, 'width'), height: numberOf(root, 'height') };
}

/** A strip's own size, then the box of each state's picture in it, in file order. */
function readStrip(src: string): { size: { width: number; height: number }; nested: Box[] } {
  const [, ...nested] = svgTags(src);
  return {
    size: sizeOf(src),
    nested: nested.map((tag) => ({
      x: numberOf(tag, 'x'),
      y: numberOf(tag, 'y'),
      width: numberOf(tag, 'width'),
      height: numberOf(tag, 'height'),
    })),
  };
}

describe('origami folding page figures', () => {
  const { states, cellWidth, cellHeight } = SEQUENCE_STRIP;

  it.each([
    ['folded paper', SEQUENCE_STRIP.folded],
    ['crease pattern', SEQUENCE_STRIP.pattern],
  ])('the swan’s %s strip has one cell per state, each picture inside its own', (_, src) => {
    const { size, nested } = readStrip(src);
    expect(size).toEqual({ width: cellWidth * states.length, height: cellHeight });
    expect(nested).toHaveLength(states.length);
    nested.forEach((picture, step) => {
      expect(picture.x, `state ${step}`).toBeGreaterThanOrEqual(step * cellWidth);
      expect(picture.x + picture.width, `state ${step}`).toBeLessThanOrEqual(
        (step + 1) * cellWidth
      );
      expect(picture.y, `state ${step}`).toBeGreaterThanOrEqual(0);
      expect(picture.y + picture.height, `state ${step}`).toBeLessThanOrEqual(cellHeight);
    });
  });

  it('knows how big the folded paper is at every state, which is what fits it to its card', () => {
    const { nested } = readStrip(SEQUENCE_STRIP.folded);
    expect(states.map(({ extent }) => extent)).toEqual(
      nested.map(({ width, height }) => Math.ceil(Math.max(width, height)))
    );
  });

  it('starts on the sheet and shows the crease pattern at the sheet’s size throughout', () => {
    expect(states[0].kind).toBe('sheet');
    const { nested } = readStrip(SEQUENCE_STRIP.pattern);
    for (const { width, height } of nested) {
      expect({ width, height }).toEqual({ width: nested[0].width, height: nested[0].height });
    }
  });

  it('draws the crease pattern in the app’s fold inks, and the folded paper in neither', () => {
    const pattern = readFileSync(join(PUBLIC_DIR, SEQUENCE_STRIP.pattern), 'utf8');
    const folded = readFileSync(join(PUBLIC_DIR, SEQUENCE_STRIP.folded), 'utf8');
    for (const ink of [DEFAULT_MOUNTAIN_COLOR, DEFAULT_VALLEY_COLOR]) {
      const lines = pattern.match(new RegExp(`<[^>]*stroke="${ink}"[^>]*>`, 'g')) ?? [];
      // A fold already made is solid, and the creases a step made are the same ink dashed.
      expect(
        lines.some((line) => !line.includes('stroke-dasharray')),
        ink
      ).toBe(true);
      expect(
        lines.some((line) => line.includes('stroke-dasharray')),
        ink
      ).toBe(true);
      expect(folded).not.toContain(ink);
    }
  });

  it('draws the crease pattern a sequence imports in the same inks, each fold the step’s own', () => {
    const imported = readFileSync(join(PUBLIC_DIR, foldPairSrc('import')), 'utf8');
    for (const ink of [DEFAULT_MOUNTAIN_COLOR, DEFAULT_VALLEY_COLOR]) {
      const lines = imported.match(new RegExp(`<[^>]*stroke="${ink}"[^>]*>`, 'g')) ?? [];
      expect(lines.length, ink).toBeGreaterThan(0);
      // The import folds every one of them, so each is dashed, as the hero dashes a step's creases.
      expect(
        lines.every((line) => line.includes('stroke-dasharray')),
        ink
      ).toBe(true);
    }
  });

  it('draws a crimp by both of its lines, one a mountain and one a valley', () => {
    const crimp = readFileSync(join(PUBLIC_DIR, foldPairSrc('crimp')), 'utf8');
    // A diagram's mountain line is dashes and dots, four lengths to its pattern; its valley line dashes, two.
    const lengths = [...crimp.matchAll(/<line[^>]*stroke-dasharray="([^"]+)"/g)].map(
      ([, dash = '']) => dash.trim().split(/\s+/).length
    );
    expect(lengths.sort()).toEqual([2, 4]);
  });

  it('ends on the fold the swan is known by', () => {
    expect(states.at(-1)?.kind).toBe('outsideReverse');
  });

  it('has a picture of two papers, at the size the page draws it, for every fold it names', () => {
    for (const id of [...NAMED_FOLD_IDS, ...SEQUENCE_PICTURE_IDS]) {
      expect(sizeOf(foldPairSrc(id)), id).toEqual(FOLD_PAIR_SIZE);
    }
  });

  it('shows the card’s diagram page at its own size, an A4 page', () => {
    const { src, width, height } = TREE_CARD.page;
    const file = join(PUBLIC_DIR, src);
    expect(existsSync(file)).toBe(true);
    const header = readFileSync(file).subarray(0, 30);
    // A lossy WebP: its frame header carries the size, fourteen bits a side.
    expect(header.subarray(8, 16).toString()).toBe('WEBPVP8 ');
    expect({
      width: header.readUInt16LE(26) & 0x3fff,
      height: header.readUInt16LE(28) & 0x3fff,
    }).toEqual({ width, height });
    expect(Math.round((width * 297) / 210)).toBe(height);
  });

  it('has the card’s window in both themes', () => {
    for (const theme of ['light', 'dark']) {
      expect(existsSync(join(PUBLIC_DIR, 'landing', `${TREE_CARD.window}-${theme}.webp`))).toBe(
        true
      );
    }
  });
});
