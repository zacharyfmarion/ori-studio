import { describe, expect, it } from 'vitest';

import { builtInPaperPreset } from '../../lib/paper/paperPresets';
import { FOLD_MAGNITUDE_FULL, FOLD_MAGNITUDE_UNITS_PER_DEGREE } from '../../lib/foldAngle';
import {
  canonicalFoldAngle,
  collapseEffect,
  createFoldSequence,
  foldStepLandsAtTurnView,
  foldTurn3dKind,
  foldTurnKind,
  isFoldTurnOp,
  markPoints,
  rectangleShape,
  regularPolygonShape,
  turnKindOf,
  type FoldOp,
  type FoldStepNode,
  type SheetPoint,
} from './foldSequenceDocument';
import { sequentialIds } from './foldSequence.fixtures';

describe('paper shapes', () => {
  it('normalises a rectangle to longer side 1, either way up', () => {
    expect(rectangleShape(2, 1)).toEqual({ kind: 'rectangle', aspect: [1, 0.5] });
    expect(rectangleShape(3, 4)).toEqual({ kind: 'rectangle', aspect: [0.75, 1] });
    for (const [w, h] of [
      [0, 1],
      [1, -1],
      [Number.NaN, 1],
      [1, Number.POSITIVE_INFINITY],
    ]) {
      expect(rectangleShape(w, h), `${w}:${h}`).toBeNull();
    }
  });

  it('places a regular polygon in the unit frame, its first vertex at the bottom', () => {
    for (let sides = 3; sides <= 8; sides += 1) {
      const shape = regularPolygonShape(sides);
      if (shape?.kind !== 'polygon') throw new Error(`no polygon for ${sides}`);
      const { points } = shape;
      expect(points).toHaveLength(sides);
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      expect(Math.min(...xs)).toBeCloseTo(0, 12);
      expect(Math.min(...ys)).toBeCloseTo(0, 12);
      expect(Math.max(Math.max(...xs), Math.max(...ys))).toBeCloseTo(1, 12);
      // The first vertex is the lowest point, and the ring turns counter-clockwise.
      expect(points[0][1]).toBeCloseTo(0, 12);
      const area = points.reduce((sum, [x, y], k) => {
        const [nx, ny] = points[(k + 1) % sides];
        return sum + x * ny - nx * y;
      }, 0);
      expect(area).toBeGreaterThan(0);
    }
    for (const sides of [2, 9, 4.5]) expect(regularPolygonShape(sides)).toBeNull();
  });
});

describe('markPoints', () => {
  const near = (points: SheetPoint[], expected: [number, number][]) => {
    expect(points).toHaveLength(expected.length);
    points.forEach(([x, y], k) => {
      expect(x).toBeCloseTo(expected[k][0], 12);
      expect(y).toBeCloseTo(expected[k][1], 12);
    });
  };

  it('divides a segment into equal parts', () => {
    near(markPoints({ id: 'm', from: [0, 0], to: [1, 0.5], divide: { mode: 'count', parts: 4 } }), [
      [0.25, 0.125],
      [0.5, 0.25],
      [0.75, 0.375],
    ]);
  });

  it('places the point at an exact ratio from `from`', () => {
    // 1 : √2 from the left end.
    const ratio = { a: 1, b: 0, c: 0, d: 0, e: 1, f: 2 };
    near(markPoints({ id: 'm', from: [0, 0], to: [1, 0], divide: { mode: 'ratio', ratio } }), [
      [1 / (1 + Math.SQRT2), 0],
    ]);
  });
});

describe('canonicalFoldAngle', () => {
  it('keeps an angle already in Edit’s unit of 1e-7°, from open to folded flat', () => {
    for (const degrees of [0, 1e-7, 22.5, 33.3333333, 45, 90, 135, 179.9999999, 180]) {
      expect(canonicalFoldAngle(degrees), String(degrees)).toBe(degrees);
    }
  });

  it('rounds any other to the nearest unit, so each angle has one spelling', () => {
    expect(canonicalFoldAngle(1 / 3)).toBe(0.3333333);
    expect(canonicalFoldAngle(33.33333333)).toBe(33.3333333);
    expect(canonicalFoldAngle(90.00000004)).toBe(90);
    expect(canonicalFoldAngle(4e-8)).toBe(0);
    // Zero has one spelling too: never −0, which JSON writes as 0.
    expect(Object.is(canonicalFoldAngle(-0), 0)).toBe(true);
  });

  it('is its own spelling: an angle read back from its units comes back as it was', () => {
    const units = [
      0,
      1,
      7,
      333_333_333,
      899_999_999,
      1_234_567_891,
      FOLD_MAGNITUDE_FULL - 1,
      FOLD_MAGNITUDE_FULL,
    ];
    for (let k = 0; k < 2000; k += 1)
      units.push(Math.floor(((k * 0.618_033_988_75) % 1) * FOLD_MAGNITUDE_FULL));
    for (const unit of units) {
      const degrees = canonicalFoldAngle(unit / FOLD_MAGNITUDE_UNITS_PER_DEGREE);
      expect(degrees, String(unit)).toBe(unit / FOLD_MAGNITUDE_UNITS_PER_DEGREE);
      expect(canonicalFoldAngle(degrees!), String(unit)).toBe(degrees);
    }
  });

  it('is no angle past either end, or not a number', () => {
    for (const degrees of [
      -1e-7,
      -90,
      180.0000001,
      270,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(canonicalFoldAngle(degrees), String(degrees)).toBeNull();
    }
  });
});

describe('collapseEffect', () => {
  const ends = { a: [0, 0], b: [1, 1] } as const;
  const open = { ...ends, to: 'open' } as const;
  const newMarks = [{ ...ends, letter: 'valley' }] as const;

  it('folds when any crease is folded, existing or new, whatever else it does', () => {
    for (const to of ['mountain', 'valley'] as const) {
      expect(collapseEffect({ creases: [open, { ...ends, to }], newMarks })).toBe('folds');
      expect(collapseEffect({ creases: [open], newCreases: [{ ...ends, to }] })).toBe('folds');
    }
  });

  it('unfolds when it only opens creases, crease marks added or not', () => {
    expect(collapseEffect({ creases: [open], newCreases: [] })).toBe('unfolds');
    expect(collapseEffect({ creases: [open, open], newMarks })).toBe('unfolds');
  });

  it('marks when crease marks are all it adds', () => {
    expect(collapseEffect({ creases: [], newMarks })).toBe('marks');
  });
});

describe('the rest of the vocabulary', () => {
  it('spells turns as the Diagram’s turn entries do', () => {
    expect(turnKindOf({ kind: 'turn', axis: 'horizontal' })).toEqual({
      kind: 'turn-over',
      axis: 'horizontal',
    });
    expect(turnKindOf({ kind: 'rotate', rotate: { amount: 'eighth', direction: 'cw' } })).toEqual({
      kind: 'rotate',
      rotate: { amount: 'eighth', direction: 'cw' },
    });
  });

  it('counts a 3D turn among the turns of the model, and nothing else', () => {
    const turns: FoldOp[] = [
      { kind: 'turn', axis: 'vertical' },
      { kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } },
      { kind: 'rotate-3d', turn: { frontBack: 20, leftRight: 0, spin: 0 } },
    ];
    for (const op of turns) expect(isFoldTurnOp(op)).toBe(true);
    const valley: FoldOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0],
          [1, 1],
        ],
      },
      moving: [1, 0],
      seed: { scope: 'all' },
    };
    for (const op of [valley, { ...valley, kind: 'mountain' } as const])
      expect(isFoldTurnOp(op)).toBe(false);
  });

  it('sees only the state a readable 3D turn lands at the turn view (L28)', () => {
    const at = (op: FoldOp) => ({ id: 's', parent: 'p', op });
    expect(
      foldStepLandsAtTurnView(
        at({ kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 180, spin: 0 } })
      )
    ).toBe(true);
    expect(foldStepLandsAtTurnView(at({ kind: 'turn', axis: 'vertical' }))).toBe(false);
    expect(
      foldStepLandsAtTurnView(
        at({ kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } })
      )
    ).toBe(false);
    const locked: FoldStepNode = { id: 's', parent: 'p', unknown: { op: { kind: 'rotate-3d' } } };
    expect(foldStepLandsAtTurnView(locked)).toBe(false);
    // The step a tool is folding lands by its preview's op, which is asked the same way.
    const previewed = (op: FoldOp) => ({ op });
    expect(
      foldStepLandsAtTurnView(
        previewed({ kind: 'rotate-3d', turn: { frontBack: 20, leftRight: 0, spin: 0 } })
      )
    ).toBe(true);
    expect(foldStepLandsAtTurnView(previewed({ kind: 'turn', axis: 'vertical' }))).toBe(false);
    expect(foldStepLandsAtTurnView(null)).toBe(false);
    expect(foldStepLandsAtTurnView(undefined)).toBe(false);
  });

  // About the table's axes (section 15): left/right 180 turns the model over side to side, front/back 180
  // top to bottom, and spin is Rotate, counterclockwise seen from above as it grows.
  it('spells a 3D turn that is a 2D one as that turn (L19), and any other as none', () => {
    expect(foldTurn3dKind({ frontBack: 0, leftRight: 180, spin: 0 })).toEqual({
      kind: 'turn-over',
      axis: 'vertical',
    });
    expect(foldTurn3dKind({ frontBack: 180, leftRight: 0, spin: 0 })).toEqual({
      kind: 'turn-over',
      axis: 'horizontal',
    });
    expect(foldTurn3dKind({ frontBack: 0, leftRight: 0, spin: -90 })).toEqual({
      kind: 'rotate',
      rotate: { amount: 'quarter', direction: 'cw' },
    });
    expect(foldTurn3dKind({ frontBack: 0, leftRight: 0, spin: 37.5 })).toEqual({
      kind: 'rotate',
      rotate: { amount: 'degrees', degrees: 37.5, direction: 'ccw' },
    });
    for (const turn of [
      { frontBack: 0, leftRight: 90, spin: 0 },
      { frontBack: 0, leftRight: -37.5, spin: 0 },
      { frontBack: 90, leftRight: 0, spin: 0 },
      { frontBack: 180, leftRight: 180, spin: 0 },
      { frontBack: 20, leftRight: 0, spin: 10 },
      { frontBack: 0, leftRight: 0, spin: 0 },
    ])
      expect(foldTurn3dKind(turn)).toBeNull();
    expect(
      foldTurnKind({ kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 180, spin: 0 } })
    ).toEqual({ kind: 'turn-over', axis: 'vertical' });
    expect(foldTurnKind({ kind: 'turn', axis: 'horizontal' })).toEqual({
      kind: 'turn-over',
      axis: 'horizontal',
    });
  });

  it('starts a sequence at the square, front up, with no steps and spread off, in the Diagram style', () => {
    expect(createFoldSequence(undefined, 'Crane', sequentialIds())).toEqual({
      formatVersion: 2,
      id: 'fold-1',
      title: 'Crane',
      defaultSpread: 'off',
      paper: { shape: { kind: 'square' }, startSide: 'front' },
      style: { preset: 'diagram', style: builtInPaperPreset('diagram').style },
      steps: [],
    });
  });
});
