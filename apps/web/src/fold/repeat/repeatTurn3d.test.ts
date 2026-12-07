import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { foldHomeRotation, foldUntiltedHomeRotation } from '../canvas/placed/foldPlacedCamera';
import type { FoldModelLine, FoldOp, FoldPlainOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldIsometry, FoldTilt, FoldView } from '../engine/foldEngineWire';
import { reflection, seenFromBelow, viewEye } from './repeatGeometry';
import { mirrorOperation } from './repeatOperation';
import { IDENTITY_POSE } from './repeatPose';
import { prepareRepeat, type RepeatRequest } from './repeatPreparation';
import type { RepeatState } from './repeatState';
import { repeatFailure } from './repeatWords';

/**
 * Repeat over a range that holds a 3D turn (`implementation-plans/fold-3d-hold-still.md`,
 * L21 and section 8): refused for now, at the turn, before anything is folded;
 * and every Repeat reading of a camera — the eye a side is read by, and the
 * display a Turn over or a Rotate is mirrored between — is the state's whole
 * home camera, its tilt included.
 */
const t = i18n.t.bind(i18n);

const VALLEY: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
};
const TURN: FoldOp = { kind: 'rotate-3d', turn: { frontBack: 20, leftRight: 0, spin: 45 } };

/** An engine that answers only the preparation's clean-up: any other call fails the test. */
function untouchedEngine(): { engine: FoldEngineCalls & FoldEngineCompoundCalls; asked: string[] } {
  const asked: string[] = [];
  const engine = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (..._args: unknown[]) => {
          asked.push(String(name));
          if (name !== 'release' && name !== 'releaseOrderSearch')
            throw new Error(`the engine was asked ${String(name)}`);
        },
    }
  ) as FoldEngineCalls & FoldEngineCompoundCalls;
  return { engine, asked };
}

function rangeOf(ops: readonly FoldOp[]): RepeatRequest {
  return {
    parent: 100,
    axis: { n: [0, 1], d: 0.5 },
    source: { first: 's0', last: `s${ops.length - 1}`, revision: 'test' },
    steps: ops.map((op, at) => ({ id: `s${at}`, before: at + 1, after: at + 2, op })),
  };
}

describe('a range that holds a 3D turn', () => {
  it('is refused at the turn, before the engine is asked anything', () => {
    const { engine, asked } = untouchedEngine();

    expect(prepareRepeat(engine, rangeOf([VALLEY, TURN, VALLEY]))).toEqual({
      status: 'blocked',
      step: 1,
      code: 'repeat_turn_3d',
    });
    expect(asked.sort()).toEqual(['release', 'releaseOrderSearch']);
  });

  it('says why, and what to choose instead', () => {
    expect(repeatFailure(t, { code: 'repeat_turn_3d' })).toBe(
      'This range includes a turn of the 3D model, which cannot yet be mirrored. Choose a range without it.'
    );
  });
});

/** A turn about the model's x axis by `degrees`: frontBack's tilt alone. */
function tiltedBy(degrees: number): FoldTilt {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [
    [1, 0, 0],
    [0, c, -s],
    [0, s, c],
  ];
}

const viewOf = (flipped: boolean, tilt?: FoldTilt): FoldView => ({
  flipped,
  rotation: 1,
  ...(tilt ? { tilt } : {}),
});

describe('the eye of a state’s view', () => {
  it('is straight down from above, or from below turned over, for a view never turned in 3D', () => {
    expect(viewEye(viewOf(false))).toEqual([0, 0, 1]);
    expect(viewEye(viewOf(true))).toEqual([0, 0, -1]);
    expect(seenFromBelow(viewOf(false))).toBe(false);
    expect(seenFromBelow(viewOf(true))).toBe(true);
  });

  it('is the home camera’s line of sight, the tilt included', () => {
    const views: FoldView[] = [
      { flipped: false, rotation: 0.7, tilt: tiltedBy(30) },
      { flipped: true, rotation: -2.1, tilt: tiltedBy(150) },
      {
        flipped: false,
        rotation: 0,
        tilt: [
          [0, 0, 1],
          [0, 1, 0],
          [-1, 0, 0],
        ],
      },
    ];
    for (const view of views) {
      const home = foldHomeRotation(view);
      const eye = viewEye(view);
      // The home camera looks down its own z: in the model frame, its last row.
      for (let axis = 0; axis < 3; axis++) expect(eye[axis]).toBeCloseTo(home[6 + axis]!, 12);
    }
  });

  it('looks from below the table once a tilt takes it past edge on, either way up', () => {
    expect(seenFromBelow(viewOf(false, tiltedBy(60)))).toBe(false);
    expect(seenFromBelow(viewOf(false, tiltedBy(150)))).toBe(true);
    expect(seenFromBelow(viewOf(true, tiltedBy(150)))).toBe(false);
  });
});

/** A turn about the model's z, the line of sight at rest, by `degrees` counterclockwise: left/right's tilt alone, negated. */
function aboutSight(degrees: number): FoldTilt {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [
    [c, -s, 0],
    [s, c, 0],
    [0, 0, 1],
  ];
}

const SQUARE = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/**
 * The flat square read with the engine's poses, as a range through 3D reads
 * every state (`repeatState.ts`): one face on the table, seen through `view`.
 * Its scene's view transform is the view's own turn, which has no tilt.
 */
function onTheTable(view: FoldView): RepeatState {
  const home = foldUntiltedHomeRotation(view);
  const viewTransform: FoldIsometry = [home[0], home[1], 0, home[3], home[4], 0];
  return {
    reader: 'poses',
    faces: [{ id: 0, ring: SQUARE, pose: IDENTITY_POSE, plane: 0, inPlane: [1, 0, 0, 0, 1, 0] }],
    planes: [{ origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] }],
    order: () => ({ by: 'sides', pairs: new Map() }),
    creases: [],
    root: 0,
    view,
    viewTransform,
  };
}

/** The sheet's center lines: across x = ½, its vertical one, and y = ½, its horizontal one. */
const VERTICAL_LINE: FoldModelLine = { n: [1, 0], d: 0.5 };
const HORIZONTAL_LINE: FoldModelLine = { n: [0, 1], d: 0.5 };
/** The sheet's diagonal from top left to bottom right, x + y = 1. */
const DIAGONAL_LINE: FoldModelLine = { n: [Math.SQRT1_2, Math.SQRT1_2], d: Math.SQRT1_2 };

/** A view operation's mirror between two states, or the code it is refused with. */
function mirrored(op: FoldOp, source: FoldView, target: FoldView, axis: FoldModelLine): unknown {
  try {
    return mirrorOperation(
      op,
      undefined,
      onTheTable(source),
      onTheTable(target),
      reflection(axis),
      'same'
    ).op;
  } catch (error) {
    return (error as Error).message;
  }
}

const TURN_SIDE_TO_SIDE: FoldOp = { kind: 'turn', axis: 'vertical' };
const TURN_TOP_TO_BOTTOM: FoldOp = { kind: 'turn', axis: 'horizontal' };
const ROTATE_QUARTER: FoldOp = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };

describe('a view operation mirrored through a 3D turn', () => {
  const upright: FoldView = { flipped: false, rotation: 0 };

  it('mirrors a Turn over between the displays as each tilt shows them', () => {
    // Tilted front/back 45°, the sheet's vertical runs half toward the eye; mirrored across the horizontal
    // center line it runs along the line of sight, so the Turn over's mirror is a half turn about it: no Turn over.
    const tipped = viewOf(false, tiltedBy(45));
    expect(mirrored(TURN_SIDE_TO_SIDE, tipped, tipped, HORIZONTAL_LINE)).toBe('repeat_view_axis');
    // Tilted 45° to the right, the vertical center line runs from top left to bottom right on screen: its
    // mirror takes the screen's vertical to its horizontal.
    const leaning = { ...upright, tilt: aboutSight(-45) };
    expect(mirrored(TURN_SIDE_TO_SIDE, leaning, leaning, VERTICAL_LINE)).toEqual({
      kind: 'turn',
      axis: 'horizontal',
    });
  });

  it('reads a turn about the line of sight as the same 2D rotation of the view does', () => {
    for (const degrees of [30, 45, 90, -60, 135])
      for (const axis of [VERTICAL_LINE, HORIZONTAL_LINE, DIAGONAL_LINE])
        for (const op of [TURN_SIDE_TO_SIDE, TURN_TOP_TO_BOTTOM]) {
          const tilted = { ...upright, tilt: aboutSight(degrees) };
          const rotated = { ...upright, rotation: (degrees * Math.PI) / 180 };
          expect(mirrored(op, tilted, tilted, axis)).toEqual(mirrored(op, rotated, rotated, axis));
        }
  });

  it('refuses a Rotate seen through a tilt, whose mirror is not designed', () => {
    const leaning = { ...upright, tilt: aboutSight(-45) };
    expect(mirrored(ROTATE_QUARTER, leaning, leaning, VERTICAL_LINE)).toBe('repeat_view_axis');
    expect(mirrored(ROTATE_QUARTER, upright, leaning, VERTICAL_LINE)).toBe('repeat_view_axis');
  });

  it('mirrors a view with no tilt in the plane, as it always did', () => {
    const over: FoldView = { flipped: true, rotation: 0 };
    expect(mirrored(TURN_SIDE_TO_SIDE, upright, upright, VERTICAL_LINE)).toEqual(TURN_SIDE_TO_SIDE);
    expect(mirrored(TURN_TOP_TO_BOTTOM, upright, upright, VERTICAL_LINE)).toEqual(
      TURN_TOP_TO_BOTTOM
    );
    expect(mirrored(TURN_SIDE_TO_SIDE, upright, over, HORIZONTAL_LINE)).toEqual(TURN_SIDE_TO_SIDE);
    // A mirror turns a rotation's sense; across a turn over between the two states, seen from the other
    // side, it turns back.
    expect(mirrored(ROTATE_QUARTER, upright, upright, VERTICAL_LINE)).toEqual({
      kind: 'rotate',
      rotate: { amount: 'quarter', direction: 'ccw' },
    });
    expect(mirrored(ROTATE_QUARTER, upright, over, VERTICAL_LINE)).toEqual(ROTATE_QUARTER);
    // A twelfth of a turn of the view shows the horizontal center line's mirror take the screen's vertical
    // to an oblique line: no Turn over mirrors one. An eighth shows it take the vertical to the horizontal.
    const twelfth = { ...upright, rotation: Math.PI / 6 };
    expect(mirrored(TURN_SIDE_TO_SIDE, twelfth, twelfth, HORIZONTAL_LINE)).toBe('repeat_view_axis');
    const eighth = { ...upright, rotation: Math.PI / 4 };
    expect(mirrored(TURN_SIDE_TO_SIDE, eighth, eighth, HORIZONTAL_LINE)).toEqual(
      TURN_TOP_TO_BOTTOM
    );
  });
});

describe('a fold’s letter mirrored between tilted views', () => {
  /** A valley along x = ¼, read as the viewer sees it: it names no face (`on`). */
  const SEEN_VALLEY: FoldPlainOp = {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [0.25, 0.2],
        [0.25, 0.8],
      ],
    },
    moving: [0.1, 0.5],
    seed: { scope: 'all' },
  };
  const letter = (source: FoldView, target: FoldView) =>
    mirrorOperation(
      SEEN_VALLEY,
      undefined,
      onTheTable(source),
      onTheTable(target),
      reflection(VERTICAL_LINE),
      'same'
    ).op.kind;

  it('turns where the target is seen from below the table and the source from above', () => {
    const above: FoldView = { flipped: false, rotation: 0 };
    // Tilted front/back 150°, past edge on: the table is seen from below.
    const below = viewOf(false, tiltedBy(150));
    expect(letter(above, below)).toBe('mountain');
    expect(letter(below, above)).toBe('mountain');
  });

  it('stays where both are tilted alike', () => {
    const below = viewOf(false, tiltedBy(150));
    expect(letter(below, below)).toBe('valley');
    const tipped = viewOf(false, tiltedBy(45));
    expect(letter(tipped, tipped)).toBe('valley');
  });
});
