import { describe, expect, it } from 'vitest';
import type { PaperScene } from '../../lib/paper/paperScene';
import { precreaseAt, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp } from '../document/foldSequenceDocument';
import type { FoldSceneCrease, FoldSceneCreaseMark } from '../engine/foldEngineWire';
import { squareScene } from '../sequence/foldScene.fixtures';
import { foldVideoPatternOf, type FoldVideoPatternState } from './foldVideoPattern';

const SHEET: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const IMPORT: FoldOp = { kind: 'cp-jump', cpJson: '', orderJson: '', origin: 'cp' };

/** A crease across the sheet at height `y`. */
const crease = (
  y: number,
  kind: 'fold' | 'flat',
  letter: 'mountain' | 'valley',
  made_at: number
): FoldSceneCrease => ({
  id: 10 + y * 100,
  vertices: [10 + y * 200, 11 + y * 200],
  from: { x: 0, y },
  to: { x: 1, y },
  kind,
  letter,
  made_at,
});

const stateOf = (
  step: number,
  creases: FoldSceneCrease[],
  crease_marks: FoldSceneCreaseMark[] = []
): FoldVideoPatternState => {
  const scene = squareScene();
  return {
    scene: { ...scene, creases: [...scene.creases, ...creases], crease_marks },
    summary: { step, sheet: SHEET },
  };
};

/** What each line of a pattern is, in the order they are drawn, and at which height; but for the paper's edges. */
const linesOf = ({ items, sheet }: PaperScene) =>
  items.flatMap((item) =>
    item.kind === 'line' && item.role !== 'edge' ? [`${item.role} ${-item.a[1] / sheet}`] : []
  );

const FOLD = crease(0.5, 'fold', 'valley', 1);
const FLAT = crease(0.25, 'flat', 'mountain', 1);

describe('foldVideoPatternOf', () => {
  it('draws a step’s own creases as its instruction, over the earlier ones in the pens of what they are', () => {
    const before = stateOf(1, [FOLD, FLAT]);
    const { from, to } = crease(0.875, 'flat', 'valley', 2);
    const pinch: FoldSceneCreaseMark = { from, to, letter: 'valley', made_at: 2, pieces: [] };
    const after = stateOf(2, [crease(0.75, 'fold', 'mountain', 2), FOLD, FLAT], [pinch]);
    expect(linesOf(foldVideoPatternOf(before, after, [valleyAt(0.75)]))).toEqual([
      'aux 0.25',
      'valley 0.5',
      'diagram-mountain 0.75',
      'diagram-valley 0.875',
    ]);
  });

  it('takes every fold of a step that makes several, and of steps played as one, for its own', () => {
    const made = [crease(0.75, 'flat', 'valley', 2), crease(0.125, 'flat', 'valley', 3)];
    const after = stateOf(3, [FOLD, FLAT, ...made]);
    expect(
      linesOf(foldVideoPatternOf(stateOf(1, [FOLD, FLAT]), after, [precreaseAt(0), precreaseAt(1)]))
    ).toEqual(['aux 0.25', 'valley 0.5', 'diagram-valley 0.75', 'diagram-valley 0.125']);
  });

  it('marks what a step folds along a crease the paper had already, and nothing it unfolds', () => {
    const [flat, folded] = [stateOf(1, [FLAT]), stateOf(2, [{ ...FLAT, kind: 'fold' }])];
    expect(linesOf(foldVideoPatternOf(flat, folded, [valleyAt(0.25)]))).toEqual([
      'diagram-mountain 0.25',
    ]);
    expect(linesOf(foldVideoPatternOf(folded, stateOf(3, [FLAT]), [valleyAt(0.25)]))).toEqual([
      'aux 0.25',
    ]);
  });

  it('draws of an imported pattern only what the step folds, though the engine dates it all alike', () => {
    const after = stateOf(2, [
      { ...FOLD, made_at: 2 },
      { ...FLAT, made_at: 2 },
      crease(0.75, 'fold', 'mountain', 2),
    ]);
    expect(linesOf(foldVideoPatternOf(stateOf(1, [FOLD, FLAT]), after, [IMPORT]))).toEqual([
      'aux 0.25',
      'valley 0.5',
      'diagram-mountain 0.75',
    ]);
  });

  it('has no instruction for a step that folds nothing', () => {
    const state = stateOf(1, [FOLD, FLAT]);
    expect(linesOf(foldVideoPatternOf(state, state, []))).toEqual(['aux 0.25', 'valley 0.5']);
  });

  it('lies front side up on the sheet’s own outline', () => {
    const { scene, summary } = stateOf(0, []);
    const sheet = SHEET.map(([x, y]): [number, number] => [x, y / 2]);
    const state = { scene, summary: { ...summary, sheet } };
    const { bounds, items } = foldVideoPatternOf(state, state, []);
    expect(items[0]).toMatchObject({ kind: 'face', side: 'front', hidden: false });
    expect((bounds.maxX - bounds.minX) / (bounds.maxY - bounds.minY)).toBeCloseTo(2, 9);
  });
});
