import { describe, expect, it } from 'vitest';
import type { PaperScene } from '../../lib/paper/paperScene';
import type { FoldSceneCrease, FoldSceneCreaseMark } from '../engine/foldEngineWire';
import { squareScene } from '../sequence/foldScene.fixtures';
import { foldVideoPatternOf, type FoldVideoPatternState } from './foldVideoPattern';

const SHEET: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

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
    expect(linesOf(foldVideoPatternOf(before, after))).toEqual([
      'aux 0.25',
      'valley 0.5',
      'diagram-mountain 0.75',
      'diagram-valley 0.875',
    ]);
  });

  it('takes every fold of a step that makes several, and of steps played as one, for its own', () => {
    const made = [crease(0.75, 'flat', 'valley', 2), crease(0.125, 'flat', 'valley', 3)];
    const after = stateOf(3, [FOLD, FLAT, ...made]);
    expect(linesOf(foldVideoPatternOf(stateOf(1, [FOLD, FLAT]), after))).toEqual([
      'aux 0.25',
      'valley 0.5',
      'diagram-valley 0.75',
      'diagram-valley 0.125',
    ]);
  });

  it('marks what a step folds along a crease the paper had already, and nothing it unfolds', () => {
    const [flat, folded] = [stateOf(1, [FLAT]), stateOf(2, [{ ...FLAT, kind: 'fold' }])];
    expect(linesOf(foldVideoPatternOf(flat, folded))).toEqual(['diagram-mountain 0.25']);
    expect(linesOf(foldVideoPatternOf(folded, stateOf(3, [FLAT])))).toEqual(['aux 0.25']);
  });

  it('draws of an imported pattern only what the step folds, though the engine dates it all alike', () => {
    const before = stateOf(1, [FOLD, FLAT]);
    const after = stateOf(2, [
      { ...FOLD, made_at: 2 },
      { ...FLAT, made_at: 2 },
      crease(0.75, 'fold', 'mountain', 2),
    ]);
    expect(linesOf(foldVideoPatternOf(before, after, [before]))).toEqual([
      'aux 0.25',
      'valley 0.5',
      'diagram-mountain 0.75',
    ]);
  });

  it('draws what the steps around an import crease as their own too, where one step plays them all', () => {
    const first = crease(0.125, 'flat', 'valley', 2);
    const second = crease(0.625, 'flat', 'valley', 4);
    const speck = { ...crease(0.3125, 'flat', 'valley', 1), to: { x: 0.0005, y: 0.3125 } };
    /** The creases an import has, all dated as its own, and what is left of one it does not have. */
    const imported = (step: number, creases: FoldSceneCrease[]) =>
      creases.map((one) => ({ ...one, made_at: step }));
    const markOf = ({ from, to }: FoldSceneCrease) =>
      ({ from, to, letter: 'valley', made_at: 0, pieces: [] }) satisfies FoldSceneCreaseMark;
    const before = stateOf(1, [FOLD, FLAT, speck]);
    const creased = stateOf(2, [FOLD, FLAT, speck, first]);
    const third = crease(0.75, 'fold', 'mountain', 3);
    const again = stateOf(4, [...imported(3, [FOLD, FLAT, speck, first, third]), second]);
    const fifth = crease(0.875, 'fold', 'valley', 5);
    const sixth = crease(0.375, 'flat', 'mountain', 6);
    const after = stateOf(
      6,
      [...imported(5, [FLAT, speck, first, third, fifth]), sixth],
      [markOf(FOLD), markOf(second)]
    );
    expect(linesOf(foldVideoPatternOf(before, after, [creased, again]))).toEqual([
      'aux 0.25',
      'aux 0.3125',
      'aux 0.5',
      'diagram-valley 0.125',
      'diagram-mountain 0.75',
      'diagram-valley 0.875',
      'diagram-mountain 0.375',
      'diagram-valley 0.625',
    ]);
  });

  it('has no instruction for a step that folds nothing', () => {
    const state = stateOf(1, [FOLD, FLAT]);
    expect(linesOf(foldVideoPatternOf(state, state))).toEqual(['aux 0.25', 'valley 0.5']);
  });

  it('lies front side up on the sheet’s own outline', () => {
    const { scene, summary } = stateOf(0, []);
    const sheet = SHEET.map(([x, y]): [number, number] => [x, y / 2]);
    const state = { scene, summary: { ...summary, sheet } };
    const { bounds, items } = foldVideoPatternOf(state, state);
    expect(items[0]).toMatchObject({ kind: 'face', side: 'front', hidden: false });
    expect((bounds.maxX - bounds.minX) / (bounds.maxY - bounds.minY)).toBeCloseTo(2, 9);
  });
});
