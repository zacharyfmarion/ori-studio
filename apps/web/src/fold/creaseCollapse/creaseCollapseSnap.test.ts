import { describe, expect, it } from 'vitest';
import type { FoldScene } from '../engine/foldEngineWire';
import { fixtureScene, pleatScene, precreasedSquare } from './creaseCollapse.fixtures';
import { collapsePieceIndex } from './creaseCollapsePieces';
import { collapseSnap, collapseSnapTargets } from './creaseCollapseSnap';

const RADII = { point: 0.02, line: 0.02 };

/** The precreased square with a pinch from (0.2, 0.5) to the precrease, which it cuts there. */
function pinched(): FoldScene {
  return {
    ...precreasedSquare(),
    crease_marks: [
      {
        from: { x: 0.2, y: 0.5 },
        to: { x: 0.5, y: 0.5 },
        letter: 'valley',
        made_at: 1,
        pieces: [],
      },
    ],
  };
}

describe('Where a new crease’s end snaps on the crease pattern', () => {
  const scene = pinched();
  const targets = collapseSnapTargets(collapsePieceIndex(scene, scene));
  const snap = (x: number, y: number, free = false) =>
    collapseSnap(targets, 'crease-pattern', { x, y }, RADII, free);

  it('to a piece’s end or a crossing, then a midpoint, then a corner of the paper', () => {
    expect(snap(0.51, 0.49)).toEqual({ at: { x: 0.5, y: 0.5 }, kind: 'point', segment: null });
    expect(snap(0.19, 0.51).at).toEqual({ x: 0.2, y: 0.5 });
    expect(snap(0.36, 0.51).at).toEqual({ x: 0.35, y: 0.5 });
    expect(snap(0.51, 0.74).at).toEqual({ x: 0.5, y: 0.75 });
    expect(snap(0.99, 0.985)).toMatchObject({ at: { x: 1, y: 1 }, kind: 'point' });
  });

  it('failing those, to the nearest point on a piece or the paper’s edge', () => {
    const onCrease = snap(0.515, 0.62);
    expect(onCrease.kind).toBe('line');
    expect(onCrease.at.x).toBeCloseTo(0.5, 12);
    expect(onCrease.at.y).toBeCloseTo(0.62, 12);
    expect(onCrease.segment).toEqual([
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 1 },
    ]);
    const onEdge = snap(1.01, 0.3);
    expect(onEdge.kind).toBe('line');
    expect(onEdge.at.x).toBeCloseTo(1, 12);
    expect(onEdge.at.y).toBeCloseTo(0.3, 12);
  });

  it('anywhere, off the paper too, when nothing is near or a free point is asked for', () => {
    expect(snap(0.7, 0.3)).toEqual({ at: { x: 0.7, y: 0.3 }, kind: 'free', segment: null });
    expect(snap(1.3, 0.5)).toEqual({ at: { x: 1.3, y: 0.5 }, kind: 'free', segment: null });
    expect(snap(0.51, 0.49, true)).toEqual({
      at: { x: 0.51, y: 0.49 },
      kind: 'free',
      segment: null,
    });
  });

  it('to new lines’ ends, crossings and midpoints too', () => {
    const withLine = collapseSnapTargets(
      collapsePieceIndex(scene, scene, [
        { a: [0.5, 0.8], b: [0.9, 0.8], to: 'mountain', letter: 'mountain' },
      ])
    );
    const at = (x: number, y: number) =>
      collapseSnap(withLine, 'crease-pattern', { x, y }, RADII, false).at;
    expect(at(0.89, 0.81)).toEqual({ x: 0.9, y: 0.8 });
    expect(at(0.51, 0.79)).toEqual({ x: 0.5, y: 0.8 });
    expect(at(0.71, 0.81)).toEqual({ x: 0.7, y: 0.8 });
  });
});

describe('Where a new crease’s end snaps on the folded pane', () => {
  const scene = pleatScene();
  const targets = collapseSnapTargets(collapsePieceIndex(scene, scene));
  const snap = (x: number, y: number) => collapseSnap(targets, 'folded', { x, y }, RADII, false);
  const expectSnap = (x: number, y: number, kind: string, to: { x: number; y: number }) => {
    const found = snap(x, y);
    expect(found.kind).toBe(kind);
    expect(found.at.x).toBeCloseTo(to.x, 12);
    expect(found.at.y).toBeCloseTo(to.y, 12);
  };

  it('to a flap’s raw edge and its folded edge, where the viewer sees them', () => {
    expectSnap(0.61, 0.5, 'line', { x: 0.6, y: 0.5 });
    expectSnap(0.21, 0.3, 'line', { x: 0.2, y: 0.3 });
    // The folded edge's end and its midpoint.
    expectSnap(0.205, 0.995, 'point', { x: 0.2, y: 1 });
    expectSnap(0.21, 0.5, 'point', { x: 0.2, y: 0.5 });
  });

  it('never to what is hidden under paper', () => {
    // The fold between the bottom and middle layers lies under the top layer.
    expect(snap(0.41, 0.5)).toEqual({ at: { x: 0.41, y: 0.5 }, kind: 'free', segment: null });
  });

  it('to the parts of an edge that a flap lying across its middle leaves in sight', () => {
    // A square, and a strip lying over the middle of its right edge, from x = 0.5 to 1.5.
    const box = (x0: number, y0: number, x1: number, y1: number) => [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const strip = fixtureScene(
      [...box(0, 0, 1, 1), ...box(1, 0.4, 2, 0.6)],
      [{ ring: [0, 1, 2, 3] }, { ring: [4, 5, 6, 7], transform: [1, 0, -0.5, 0, 1, 0] }],
      [],
      [
        { polygon: box(0, 0, 0.5, 1), stack: [0] },
        { polygon: box(0.5, 0, 1, 0.4), stack: [0] },
        { polygon: box(0.5, 0.6, 1, 1), stack: [0] },
        { polygon: box(0.5, 0.4, 1, 0.6), stack: [1, 0] },
        { polygon: box(1, 0.4, 1.5, 0.6), stack: [1] },
      ]
    );
    const onStrip = collapseSnapTargets(collapsePieceIndex(strip, strip));
    const expectAt = (x: number, y: number, kind: string, to: { x: number; y: number }) => {
      const found = collapseSnap(onStrip, 'folded', { x, y }, RADII, false);
      expect(found.kind).toBe(kind);
      expect(found.at.x).toBeCloseTo(to.x, 12);
      expect(found.at.y).toBeCloseTo(to.y, 12);
    };
    // The square's right edge, below and above the strip.
    expectAt(1.01, 0.2, 'line', { x: 1, y: 0.2 });
    expectAt(1.01, 0.8, 'line', { x: 1, y: 0.8 });
    // Under the strip it is hidden, and nothing else is in reach.
    expectAt(1.01, 0.5, 'free', { x: 1.01, y: 0.5 });
    // The square's corner and the strip's.
    expectAt(0.99, 0.99, 'point', { x: 1, y: 1 });
    expectAt(1.49, 0.59, 'point', { x: 1.5, y: 0.6 });
  });
});
