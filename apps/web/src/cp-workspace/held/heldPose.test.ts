import { describe, expect, it } from 'vitest';
import type {
  FoldedFigurePlacement,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { cpModelToSvg } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import { applyFoldedPlacementToPoint } from '../adapters/cpFoldedToScene';
import { foldedPictureFit, placementKeepingCentre, rebasedPlacement, rigidFit } from './heldPose';

const turn = (p: Point, angle: number, by: Point = { x: 0, y: 0 }): Point => ({
  x: Math.cos(angle) * p.x - Math.sin(angle) * p.y + by.x,
  y: Math.sin(angle) * p.x + Math.cos(angle) * p.y + by.y,
});

const expectNear = (actual: Point, expected: Point) => {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
};

const POINTS: Point[] = [
  { x: 0, y: 0 },
  { x: 3, y: 0 },
  { x: 3, y: 1 },
  { x: -2, y: 4 },
];

describe('a re-held figure’s place on the canvas', () => {
  it('fits the turn and move between two pictures, and no mirror', () => {
    const angle = 0.7;
    const by = { x: 12, y: -5 };
    const fit = rigidFit(POINTS.map((p) => [p, turn(p, angle, by)] as const));
    expect(fit?.angle).toBeCloseTo(angle, 12);
    expectNear(fit!.translation, by);
    expect(rigidFit(POINTS.map((p) => [p, { x: -p.x, y: p.y }] as const))).toBeNull();
    expect(rigidFit([[POINTS[0]!, POINTS[1]!]])).toBeNull();
  });

  it('keeps the box’s centre where it was when its picture is replaced', () => {
    const before: FoldedFigurePlacement = { offset: { x: 10, y: 20 }, scale: 2, rotation: 0.4 };
    const placed = placementKeepingCentre(before, { x: 100, y: 100 }, { x: 130, y: 90 }, 0);
    expect(placed).toEqual({ offset: { x: -20, y: 30 }, scale: 2, rotation: 0 });
  });

  it('draws the new picture exactly where the old one was drawn', () => {
    const before: FoldedFigurePlacement = { offset: { x: 7, y: -3 }, scale: 1.5, rotation: 0.9 };
    const pivotBefore = { x: 40, y: 60 };
    const pivotAfter = { x: -15, y: 8 };
    // The new picture's points map onto the old one's by this turn and move.
    const fit = { angle: -1.2, translation: { x: 33, y: 4 } };
    const after = rebasedPlacement(before, pivotBefore, pivotAfter, fit);
    for (const q of POINTS) {
      const old = turn(q, fit.angle, fit.translation);
      expectNear(
        applyFoldedPlacementToPoint(q, after, pivotAfter),
        applyFoldedPlacementToPoint(old, before, pivotBefore)
      );
    }
  });

  it('fits two folds’ scenes corner by corner, in the coordinates a placement moves', () => {
    const face = (outline: Point[], points: number[]) => ({
      outline,
      points,
      front_up: true,
      edges: [],
    });
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 0, y: 1 },
    ];
    const angle = Math.PI / 2;
    const before: Pick<OristudioCpFoldedPaperScene, 'faces'> = {
      faces: [face(square, [0, 1, 2, 3])],
    };
    // The same face turned a quarter and moved, its corners listed from another one.
    const moved = square.map((p) => turn(p, angle, { x: 5, y: 5 }));
    const after: Pick<OristudioCpFoldedPaperScene, 'faces'> = {
      faces: [face([moved[2]!, moved[3]!, moved[0]!, moved[1]!], [2, 3, 0, 1])],
    };
    const fit = foldedPictureFit(before, after);
    expect(fit).not.toBeNull();
    for (const [k, p] of moved.entries()) {
      expectNear(turn(cpModelToSvg(p), fit!.angle, fit!.translation), cpModelToSvg(square[k]!));
    }
    expect(foldedPictureFit(before, { faces: [] })).toBeNull();
  });
});
