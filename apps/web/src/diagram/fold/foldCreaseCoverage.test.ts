import { describe, expect, it } from 'vitest';
import type { FoldSceneCrease } from '../../fold/engine/foldEngineWire';
import { diagonalStandingScene } from '../../fold/sequence/foldScene.fixtures';
import {
  collapseCreases,
  type Ends,
  HAIRLINE,
  stretchesBetween,
  uncoveredStretches,
} from './foldCreaseCoverage';

/** A segment across the sheet at height `y`, and one up it at `x`. */
const across = (y: number, from: number, to: number): Ends => ({
  from: { x: from, y },
  to: { x: to, y },
});
const up = (x: number, from: number, to: number): Ends => ({
  from: { x, y: from },
  to: { x, y: to },
});
const LINE = across(0.5, 0, 1);

describe('uncoveredStretches', () => {
  it('leaves what none of the others lies along, counting them together', () => {
    expect(uncoveredStretches(LINE, [])).toEqual([[0, 1]]);
    expect(uncoveredStretches(LINE, [across(0.5, 0, 0.4), across(0.5, 1, 0.4)])).toEqual([]);
    expect(
      uncoveredStretches(LINE, [across(0.5, 0.25, 0.5), across(0.6, 0, 1), up(0.8, 0, 1)])
    ).toEqual([
      [0, 0.25],
      [0.5, 1],
    ]);
  });

  it('takes less than the tolerance as rounding, left or covered', () => {
    const near = across(0.5006, 6e-4, 1 - 6e-4);
    expect(uncoveredStretches(LINE, [near], HAIRLINE)).toEqual([]);
    expect(uncoveredStretches(LINE, [near])).toEqual([[0, 1]]);
    expect(uncoveredStretches(LINE, [across(0.5, 0.5, 0.5006)], HAIRLINE)).toEqual([[0, 1]]);
    // One that meets its end, there by a rounding error.
    expect(uncoveredStretches(LINE, [across(0.5, -1, 1e-16)])).toEqual([[0, 1]]);
  });

  it('leaves nothing of a segment shorter than the tolerance', () => {
    const speck = across(0.5, 0.2, 0.2001);
    expect(uncoveredStretches(speck, [], HAIRLINE)).toEqual([]);
    expect(uncoveredStretches(speck, [LINE], HAIRLINE)).toEqual([]);
  });
});

describe('stretchesBetween', () => {
  it('cuts a segment where another crosses it or ends on it, not where one stops short or meets its end', () => {
    expect(stretchesBetween(LINE, [])).toEqual([[0, 1]]);
    expect(
      stretchesBetween(LINE, [up(0.5, 0, 0.5), up(0.25, 0, 1), up(0.75, 0, 0.4), up(1, 0, 1)])
    ).toEqual([
      [0, 0.25],
      [0.25, 0.5],
      [0.5, 1],
    ]);
  });
});

describe('collapseCreases', () => {
  const DATES = { step: 3, since: 2 };

  /** A valley fold as the engine dates an import's, whichever step folded it: the step's own. */
  const fold = (id: number, ends: Ends, rest: Partial<FoldSceneCrease> = {}): FoldSceneCrease => ({
    id,
    vertices: [2 * id, 2 * id + 1],
    ...ends,
    kind: 'fold',
    letter: 'valley',
    made_at: 3,
    ...rest,
  });

  /** A 3D state of `creases`, each that `degrees` names standing open that far. */
  function standing(creases: FoldSceneCrease[], degrees: ReadonlyMap<number, number>) {
    const { spatial } = diagonalStandingScene();
    const render = { ...spatial.render, edge_fold_degrees: [...degrees.values()] };
    return { creases, spatial: { ...spatial, render, edge_ids: [...degrees.keys()] } };
  }

  const datesOf = (creases: FoldSceneCrease[]) =>
    creases.map(({ id, made_at }) => [id, made_at] as const);

  it('leaves a fold the paper had to the state before, though it was cut there, and drawn a hair away', () => {
    const before = [fold(1, across(0.5, 0, 0.4)), fold(2, across(0.5, 0.4, 1))];
    const after = [fold(7, across(0.5004, 0, 1))];
    expect(collapseCreases({ creases: before }, { creases: after }, DATES)).toEqual([
      { ...after[0], made_at: 2 },
    ]);
  });

  it('dates a new fold, and one folded the other way, as the step’s', () => {
    const before = [fold(1, across(0.5, 0, 1), { letter: 'mountain' })];
    const after = [fold(7, across(0.5, 0, 1)), fold(8, up(0.5, 0, 0.5))];
    expect(collapseCreases({ creases: before }, { creases: after }, DATES)).toEqual(after);
  });

  it('cuts a fold that is new for part of its length, its pieces meeting at a vertex of their own', () => {
    const before = [fold(1, across(0.5, 0.25, 0.5))];
    const after = [fold(7, across(0.5, 0, 1)), fold(8, up(0.75, 0, 0.5))];
    const cut = collapseCreases({ creases: before }, { creases: after }, DATES);
    expect(cut).toEqual([
      fold(7, across(0.5, 0, 0.25), { vertices: [14, 18] }),
      fold(7, across(0.5, 0.5, 1), { vertices: [19, 15] }),
      fold(7, across(0.5, 0.25, 0.5), { vertices: [18, 19], made_at: 2 }),
      after[1],
    ]);
  });

  it('leaves a crease it opens, one lying flat and the paper’s edge to the state before', () => {
    const before = [fold(1, across(0.5, 0, 1))];
    const after = [
      fold(7, across(0.5, 0, 1), { kind: 'flat' }),
      fold(8, up(0.5, 0, 1), { kind: 'flat', letter: 'mountain' }),
      fold(9, up(0, 0, 1), { kind: 'border', letter: null, made_at: 0 }),
    ];
    expect(datesOf(collapseCreases({ creases: before }, { creases: after }, DATES))).toEqual([
      [7, 2],
      [8, 2],
      [9, 0],
    ]);
  });

  it('keeps an older date the engine gives a crease the step leaves alone', () => {
    const creases = [fold(1, across(0.5, 0, 1), { made_at: 1 })];
    expect(collapseCreases({ creases }, { creases }, DATES)).toEqual(creases);
  });

  it('tells a fold taken further in 3D from one left standing as it was', () => {
    const creases = [fold(1, up(0.25, 0, 1)), fold(2, up(0.5, 0, 1)), fold(3, up(0.75, 0, 1))];
    const before = standing(
      creases,
      new Map([
        [1, 90],
        [2, 90],
        [3, 60],
      ])
    );
    // The first where it was, its angle read back rounded; the second raised further; the third laid flat.
    const after = standing(
      creases,
      new Map([
        [1, 89.99999999999999],
        [2, 120],
      ])
    );
    expect(datesOf(collapseCreases(before, after, DATES))).toEqual([
      [1, 2],
      [2, 3],
      [3, 3],
    ]);
  });
});
