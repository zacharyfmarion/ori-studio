import { describe, expect, it } from 'vitest';
import type { SheetStroke } from '../../cp-workspace/sheets/sheetThumbnail';
import type { DiagramCpSource } from '../document/diagramDocument';
import { foldStepSource, referencesSource } from '../document/diagramSteps.fixtures';
import { FLAT, patternAsset, sheetSource, type Drawn } from './foldLines.fixtures';
import { stepPatternOf, type SheetCrease } from './stepPattern';

const CREASES: Drawn[] = [
  ['mountain', [-0.5, 0], [0.5, 0]],
  ['valley', [0, -0.5], [0, 0.5], 90],
  ['valley', [-0.5, -0.5], [0.5, 0.5], 0],
  ['aux', [-0.5, 0.25], [0.5, 0.25]],
];

const folds = (creases: readonly SheetCrease[] | undefined) =>
  creases?.filter(({ role }) => role !== 'edge');

/** A linked step's source over `strokes`, the drawing it keeps. */
const linked = (strokes: SheetStroke[]): DiagramCpSource => ({
  ...sheetSource(undefined, FLAT),
  thumbnail: { viewBox: '0 0 120 100', strokes },
});

const BORDER: SheetStroke[] = [
  { x1: 10, y1: 0, x2: 110, y2: 0, role: 'edge' },
  { x1: 110, y1: 0, x2: 110, y2: 100, role: 'edge' },
  { x1: 110, y1: 100, x2: 10, y2: 100, role: 'edge' },
  { x1: 10, y1: 100, x2: 10, y2: 0, role: 'edge' },
];

describe('a step’s crease pattern', () => {
  it('is its own pattern’s exact lines, on the sheet about its middle, a crease folded by 0° lying flat', () => {
    const pattern = stepPatternOf(sheetSource('p', FLAT), { p: patternAsset('p', CREASES) })!;
    expect(folds(pattern.creases)).toEqual([
      { from: { x: -0.5, y: 0 }, to: { x: 0.5, y: 0 }, role: 'mountain' },
      { from: { x: 0, y: -0.5 }, to: { x: 0, y: 0.5 }, role: 'valley' },
      { from: { x: -0.5, y: -0.5 }, to: { x: 0.5, y: 0.5 }, role: 'flat' },
      { from: { x: -0.5, y: 0.25 }, to: { x: 0.5, y: 0.25 }, role: 'flat' },
    ]);
    expect(pattern).toMatchObject({ width: 1, height: 1, unit: 100, rounding: 0 });
  });

  it('is the same on a sheet drawn at another size', () => {
    const small = stepPatternOf(sheetSource('p', FLAT, 7), { p: patternAsset('p', CREASES, 7) })!;
    const large = stepPatternOf(sheetSource('p', FLAT), { p: patternAsset('p', CREASES) })!;
    small.creases.forEach(({ from, to, role }, index) => {
      const other = large.creases[index]!;
      expect(role).toBe(other.role);
      for (const [a, b] of [
        [from, other.from],
        [to, other.to],
      ] as const)
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);
    });
    expect(small.unit).toBe(7);
  });

  it('is a linked step’s drawing on the box of its edges, whatever line runs past the paper', () => {
    const past: SheetStroke = { x1: 0, y1: 50, x2: 120, y2: 50, role: 'aux' };
    const crease: SheetStroke = { x1: 60, y1: 0, x2: 60, y2: 100, role: 'valley' };
    const pattern = stepPatternOf(linked([...BORDER, past, crease]), {})!;
    expect(folds(pattern.creases)).toEqual([
      { from: { x: -0.6, y: 0 }, to: { x: 0.6, y: 0 }, role: 'flat' },
      { from: { x: 0, y: -0.5 }, to: { x: 0, y: 0.5 }, role: 'valley' },
    ]);
  });

  it('knows how far off a drawing rounded to a tenth of its box may be, and that a finer one is not', () => {
    const at = (x: number): SheetStroke => ({ x1: x, y1: 0, x2: x, y2: 100, role: 'valley' });
    expect(stepPatternOf(linked([...BORDER, at(33.3)]), {})!.rounding).toBeCloseTo(7.07e-4, 6);
    expect(stepPatternOf(linked([...BORDER, at(33.3333)]), {})!.rounding).toBe(0);
  });

  it('is one object for the same lines on the same sheet', () => {
    const assets = { p: patternAsset('p', CREASES) };
    const first = stepPatternOf(sheetSource('p', FLAT), assets);
    expect(stepPatternOf(sheetSource('p', { ...FLAT, side: 'back' }), assets)).toBe(first);
    expect(stepPatternOf(sheetSource('p', FLAT, 50), assets)).not.toBe(first);
  });

  it('is nothing for a card, an upload, a pattern that is gone, or a drawing with no edges', () => {
    expect(stepPatternOf(foldStepSource(), {})).toBeNull();
    expect(stepPatternOf(referencesSource(), {})).toBeNull();
    expect(stepPatternOf(null, {})).toBeNull();
    expect(stepPatternOf(sheetSource('gone', FLAT), {})).toBeNull();
    expect(stepPatternOf(linked([{ x1: 0, y1: 0, x2: 1, y2: 1, role: 'valley' }]), {})).toBeNull();
  });
});
