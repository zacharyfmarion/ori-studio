import { describe, expect, it } from 'vitest';
import { SPREAD_AMOUNT_RANGE } from '../../cp-workspace/folded/layerSpreadSettings';
import { IDENTITY } from '../../fold/canvas/placed/foldPlacedCamera';
import { flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import {
  amountAt,
  apartOf,
  heldOn,
  isStacked,
  layerMoves,
  panelAt,
  pointedTo,
  restingAt,
  sheetPlaceOf,
  showsFront,
  wayOf,
  type LayerWay,
  type RestingPaper,
} from './layerWays';
import { flapLayers, FROM_BEHIND, sheetLayers } from './recordedDiagram.testSupport';

const paper = flapOver(5);
const front: RestingPaper = { paper, atEnd: true, layers: flapLayers(), rotation: IDENTITY };
const behind: RestingPaper = { ...front, rotation: FROM_BEHIND };
const way = (one: Partial<LayerWay>): LayerWay => ({
  kind: 'connected',
  pad: [0, 0],
  keep: 'top',
  ...one,
});

/** How far the vertices on one of the three lines across the strip go, as they are seen: right, and down. */
function gone(resting: RestingPaper, moves: Float32Array, line: number) {
  const [x, y] = [moves[6 * line]!, moves[6 * line + 1]!];
  const { rotation: r } = resting;
  return [r[0] * x + r[1] * y, -(r[3] * x + r[4] * y)].map((v) => Math.round(v * 1e6) / 1e6 + 0);
}

describe('the pad', () => {
  it('goes no further than its rim, and has a middle that is easily hit', () => {
    expect(pointedTo(way({}), [3, 4]).pad).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]);
    expect(pointedTo(way({}), [0.3, -0.4])).toMatchObject({ pad: [0.3, -0.4] });
    expect(pointedTo(way({ pad: [0.5, 0] }), [0.04, 0.03])).toMatchObject({ pad: [0, 0] });
  });

  it('only points for Depth, which has a direction and nothing more', () => {
    const depth = way({ kind: 'depth', pad: [1, 0] });
    expect(pointedTo(depth, [0, 0.2])).toMatchObject({ pad: [0, 1] });
    expect(pointedTo(depth, [0, 0])).toBe(depth);
  });
});

describe('how far apart layers are', () => {
  it('goes from flat to the most the app has, for each kind', () => {
    for (const kind of ['connected', 'affine', 'depth'] as const) {
      expect(amountAt(kind, 0)).toBe(0);
      expect(amountAt(kind, 1)).toBe(SPREAD_AMOUNT_RANGE[kind].max);
    }
    const amount = amountAt('depth', 0.4);
    expect(apartOf({ kind: 'depth', amount, toward: 'up' })).toBeCloseTo(0.4);
  });

  it('is of no matter for paper that lies on no other', () => {
    expect(isStacked(flapLayers())).toBe(true);
    expect(isStacked(sheetLayers())).toBe(false);
  });
});

describe('a place on the sheet', () => {
  it('is on the panel it is in', () => {
    expect(panelAt(paper, [0.2, 0.5])).toBe(0);
    expect(panelAt(paper, [0.9, 0.1])).toBe(1);
    expect(panelAt(paper, [1.2, 0.5])).toBeNull();
  });

  it('is told from the top left corner, wherever the sheet is', () => {
    expect(sheetPlaceOf(paper, [0.25, 1])).toEqual([0.25, 0]);
    const elsewhere = { ...paper, sheet: paper.sheet.map((at, k) => 4 * at + (k % 2 ? 7 : -3)) };
    expect(sheetPlaceOf(elsewhere, [-2, 8])).toEqual([0.25, 0.75]);
  });
});

describe('what Affine holds still', () => {
  it('is on top as the reader sees it', () => {
    expect(heldOn(front, null)('top')).toBe(1);
    expect(heldOn(front, null)('bottom')).toBe(0);
    expect(heldOn(behind, null)('top')).toBe(0);
  });

  it('is what the author’s picture keeps, for as long as the same is asked', () => {
    const held = heldOn(front, { keep: 'top', at: [0.2, 0.5] });
    expect(held('top')).toBe(0);
    expect(held('bottom')).toBe(0);
    expect(heldOn(front, { keep: 'top', at: [1.2, 0.5] })('top')).toBe(1);
  });
});

describe('paper at rest', () => {
  it('is a copy of it as it lies at either end', () => {
    const [start, end] = [restingAt(paper, false), restingAt(paper, true)];
    expect([...start.places.subarray(12, 15)]).toEqual([1, 0, 0]);
    expect(end.places[12]).toBeCloseTo(0.2);
    expect([start.goal, end.goal]).toEqual([paper.start, paper.goal]);
    end.places.fill(9);
    expect(paper.places.at(-1)).not.toBe(9);
  });
});

describe('layers that are opened', () => {
  it('show deeper on the side that is pointed at, for Depth, whichever side of the paper is seen', () => {
    const right = way({ kind: 'depth', pad: [1, 0] });
    const from = layerMoves(front, right, 1, null);
    const most = amountAt('depth', 1);
    expect([0, 1, 2].map((line) => gone(front, from, line)[0])).toEqual([
      expect.closeTo(most, 5),
      expect.closeTo(most / 2, 5),
      0,
    ]);
    // From behind, the strip is what is near and its end what is deep.
    const back = layerMoves(behind, right, 1, null);
    expect([0, 1, 2].map((line) => gone(behind, back, line)[0])).toEqual([
      0,
      expect.closeTo(most / 2, 5),
      expect.closeTo(most, 5),
    ]);
  });

  it('go toward the dot where they are near, for Default, and the one on top stays', () => {
    const down = way({ pad: [0, 1] });
    const moves = layerMoves(front, down, 0.5, null);
    const [deep, , near] = [0, 1, 2].map((line) => gone(front, moves, line));
    expect(near).toEqual([0, 0]);
    expect(deep![0]).toBe(0);
    expect(deep![1]).toBeLessThan(0);
  });

  it('leave the panel that holds still where it is, for Affine', () => {
    const affine = way({ kind: 'affine', pad: [0, 0] });
    const moves = layerMoves(front, affine, 1, 0);
    expect(gone(front, moves, 0)).toEqual([0, 0]);
    expect(gone(front, moves, 1)).toEqual([0, 0]);
    expect(Math.hypot(...gone(front, moves, 2))).toBeGreaterThan(0.01);
    expect(layerMoves(front, affine, 1, null).every((move) => move === 0)).toBe(true);
  });

  it('stay as they are while they are flat, or nothing is known of them', () => {
    const at = way({ pad: [1, 0] });
    expect(layerMoves(front, at, 0, null).every((move) => move === 0)).toBe(true);
    const unknown = { ...front, layers: { ...flapLayers(), lift: null } };
    expect(layerMoves(unknown, at, 1, null).every((move) => move === 0)).toBe(true);
  });
});

describe('a spread of the author’s', () => {
  it('is shown on the pad as it is on their picture', () => {
    const held = () => 0;
    const depth = wayOf({ kind: 'depth', amount: 0.1, toward: 'up-left' }, front, held);
    expect(depth.pad).toEqual([expect.closeTo(-Math.SQRT1_2), expect.closeTo(-Math.SQRT1_2)]);
    const affine = wayOf(
      { kind: 'affine', amount: 0.1, keep: 'bottom', skew: 0.5, axisDeg: 0 },
      front,
      held
    );
    // The panel that holds still lies as it does on the crease pattern.
    expect(affine).toMatchObject({ kind: 'affine', keep: 'bottom' });
    expect(affine.pad).toEqual([expect.closeTo(0.5), expect.closeTo(0)]);
  });

  it('says which side of the paper is seen', () => {
    expect([showsFront(front), showsFront(behind)]).toEqual([true, false]);
  });
});
