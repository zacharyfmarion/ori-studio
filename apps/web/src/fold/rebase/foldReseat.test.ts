import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type {
  FoldChoices,
  FoldCompletionChoice,
  FoldOp,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldCompoundAnalysis } from '../engine/foldEngineCompoundWire';
import type {
  FoldPlaneFrame,
  FoldRigidMotion,
  FoldStatePoses,
} from '../engine/foldEngineSpatialWire';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import {
  ANALYSIS_REFUSED,
  offeredFlap,
  offeredOpening,
  reverseAsked,
} from '../engine/foldReverseAsked.fixtures';
import { precreaseAt } from '../document/foldSequence.fixtures';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import { insertedOf, REBASE_ON, reseatFoldStep, type FoldReseatInput } from './foldReseat';

/*
 * The re-seat over stubbed states. The inserted precrease runs along
 * x = 0.4 unless a case says otherwise, so a face it cuts has a larger part
 * (right of it) and a smaller one.
 */

const P = (x: number, y: number): Point => ({ x, y });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  P(x0, y0),
  P(x1, y0),
  P(x1, y1),
  P(x0, y1),
];
type Segment = readonly [Point, Point];
const X: RepeatSegment = { a: P(0.4, 0), b: P(0.4, 1) };
const X_CREASE: Segment = [P(0.4, 0), P(0.4, 1)];

const TABLE: FoldPlaneFrame = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] };
const STILL: FoldRigidMotion = {
  r: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  t: [0, 0, 0],
};
/** The top half folded down onto the bottom half: y → 1 − y, its front turned down. */
const FOLDED_DOWN: FoldRigidMotion = {
  r: [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ],
  t: [0, 1, 0],
};

interface HandFace {
  ring: Point[];
  motion?: FoldRigidMotion;
}

function poses({
  faces,
  creases = [],
  marks = [],
  step = 1,
}: {
  faces: readonly HandFace[];
  creases?: readonly Segment[];
  marks?: readonly Segment[];
  step?: number;
}): FoldStatePoses {
  const sheetPoints: Point[] = [];
  return {
    step,
    outline: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    sheet_points: sheetPoints,
    faces: faces.map((face, i) => ({
      id: i + 1,
      ring: face.ring.map((p) => sheetPoints.push(p) - 1),
      pose: face.motion ?? STILL,
      plane: 0,
      in_plane: [1, 0, 0, 0, 1, 0],
    })),
    planes: [TABLE],
    sides: [],
    creases: creases.map(([from, to], i) => ({
      id: i,
      vertices: [0, 0],
      from,
      to,
      kind: 'flat',
      letter: 'valley',
      made_at: 1,
      units: 0,
    })),
    marks: marks.map(([from, to]) => ({ from, to, letter: 'valley', made_at: 1 })),
    root: 1,
    view: { flipped: false, rotation: 0 },
    view_transform: [1, 0, 0, 0, 1, 0],
  };
}

const SHEET = poses({ faces: [{ ring: rect(0, 0, 1, 1) }] });
/** A book folded along y = ½, the top half over the bottom one. */
const BOOK = poses({
  faces: [{ ring: rect(0, 0, 1, 0.5) }, { ring: rect(0, 0.5, 1, 1), motion: FOLDED_DOWN }],
  creases: [[P(0, 0.5), P(1, 0.5)]],
});
/** The sheet with the inserted precrease: two faces either side of x = 0.4. */
const PRECREASED = poses({
  faces: [{ ring: rect(0, 0, 0.4, 1) }, { ring: rect(0.4, 0, 1, 1) }],
  creases: [X_CREASE],
});

/** How the stub engine answers `compoundAnalysis`, by state and the choices asked with. */
type Analysis = (
  state: number,
  choices: FoldChoices | undefined
) => FoldEngineOutcome<FoldCompoundAnalysis>;

/**
 * A stub engine holding poses by handle: 1 the old parent, 2 the old result,
 * 3 the new parent. By default it refuses every analysis, so a stored
 * opening is kept (`foldReseatOpening.test.ts` chooses one again); `asks`
 * names the states it was asked of.
 */
function engineOf(
  states: Record<number, FoldStatePoses>,
  analysis: Analysis = () => ANALYSIS_REFUSED
) {
  const reads: number[] = [];
  const asks: number[] = [];
  const engine = {
    poses(state: number): FoldStatePoses {
      reads.push(state);
      const held = states[state];
      if (!held) throw new Error(`unknown_state ${state}`);
      return held;
    },
    compoundAnalysis(state: number, _op: unknown, choices?: FoldChoices) {
      asks.push(state);
      return analysis(state, choices);
    },
  } as unknown as FoldEngineCalls & FoldEngineCompoundCalls;
  return { engine, reads, asks };
}

function reseat(
  op: FoldOp,
  {
    choices,
    inserted = [X],
    oldParent = SHEET,
    oldResult = BOOK,
    newParent = PRECREASED,
    analysis,
  }: {
    choices?: FoldChoices;
    inserted?: readonly RepeatSegment[];
    oldParent?: FoldStatePoses | null;
    oldResult?: FoldStatePoses | null;
    newParent?: FoldStatePoses;
    analysis?: Analysis;
  } = {}
) {
  const states: Record<number, FoldStatePoses> = { 3: newParent };
  if (oldParent) states[1] = oldParent;
  if (oldResult) states[2] = oldResult;
  const { engine, reads, asks } = engineOf(states, analysis);
  const input: FoldReseatInput = {
    op,
    choices,
    inserted,
    oldParent: oldParent ? 1 : null,
    oldResult: oldResult ? 2 : null,
    newParent: 3,
  };
  return { ...reseatFoldStep(engine, input), reads, asks };
}

/** A valley along y = ½ moving the paper at `moving`: the one stored point the move pass reads. */
const valleyMoving = (moving: SheetPoint): FoldOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving,
  seed: { scope: 'all' },
});
/** Where a re-seated op's paper moves to, if it has a moving point. */
const movingOf = (op: FoldOp) => ('moving' in op ? op.moving : undefined);

const near = (point: SheetPoint | undefined, x: number, y: number) => {
  expect(point?.[0]).toBeCloseTo(x, 12);
  expect(point?.[1]).toBeCloseTo(y, 12);
};

describe('reseatFoldStep: the move pass', () => {
  it('moves paper on the crease to the middle of the larger part of the old result’s face holding it', () => {
    const result = reseat(valleyMoving([0.4, 0.8]));
    // The old result's face there is the top half, [0, 1] × [½, 1]; x = 0.4
    // leaves its larger part right of it.
    near(movingOf(result.op), 0.7, 0.75);
    expect(result).toMatchObject({ moved: 1, cut: 0, refined: 0, left: 0 });
  });

  it('moves a point within ON of the crease, and leaves one farther', () => {
    near(movingOf(reseat(valleyMoving([0.4 + 0.5 * REBASE_ON, 0.8])).op), 0.7, 0.75);
    const far = valleyMoving([0.4 + 2 * REBASE_ON, 0.8]);
    const result = reseat(far);
    expect(result.op).toBe(far);
    expect(result).toMatchObject({ moved: 0, left: 0 });
  });

  it('leaves a point where the new parent’s faces are not cut: a pinch, or past the crease’s end', () => {
    const op = valleyMoving([0.4, 0.8]);
    const pinched = poses({ faces: [{ ring: rect(0, 0, 1, 1) }], marks: [X_CREASE] });
    expect(reseat(op, { newParent: pinched })).toMatchObject({ op, moved: 0, left: 0 });
    const short = poses({
      faces: [{ ring: rect(0, 0, 0.4, 1) }, { ring: rect(0.4, 0, 1, 1) }],
      creases: [[P(0.4, 0), P(0.4, 0.5)]],
    });
    expect(reseat(op, { newParent: short })).toMatchObject({ op, moved: 0, left: 0 });
  });

  it('looks in the old parent when the old result holds no face there', () => {
    const halfResult = poses({ faces: [{ ring: rect(0, 0, 1, 0.5) }] });
    const result = reseat(valleyMoving([0.4, 0.8]), { oldResult: halfResult });
    // The old parent's face is the sheet: its larger part is [0.4, 1] × [0, 1].
    near(movingOf(result.op), 0.7, 0.5);
    expect(result.moved).toBe(1);
  });

  it('holds paper in an old face only more than 1e-9 inside it: on an old crease it looks in the old parent', () => {
    // (0.4, ½) lies where x = 0.4 crosses the book's crease, inside neither
    // half; (0.4, ½ + 5e-10) lies inside the top half, but by less than
    // 1e-9. The old parent's face is the sheet: its larger part is
    // [0.4, 1] × [0, 1].
    for (const at of [[0.4, 0.5] as const, [0.4, 0.5 + 5e-10] as const]) {
      const result = reseat(valleyMoving(at));
      near(movingOf(result.op), 0.7, 0.5);
      expect(result).toMatchObject({ moved: 1, left: 0 });
    }
  });

  it('counts paper it cannot place as left, and leaves it', () => {
    const op = valleyMoving([0.4, 0.8]);
    const nowhere = poses({ faces: [{ ring: rect(0, 0, 1, 0.5) }] });
    expect(reseat(op, { oldParent: nowhere, oldResult: nowhere })).toMatchObject({
      op,
      moved: 0,
      left: 1,
    });
  });

  it('moves a crease point along its crease, the old parent’s first, to the middle of its longer part', () => {
    const across: Segment = [P(0, 0.25), P(1, 0.25)];
    const parent = poses({ faces: [{ ring: rect(0, 0, 1, 1) }], creases: [across] });
    const op: FoldOp = {
      kind: 'unfold',
      crease: [0.4, 0.25],
      direction: 'valley',
      seed: { scope: 'all' },
    };
    const result = reseat(op, { oldParent: parent, oldResult: null });
    // x = 0.4 cuts the crease at t = 0.4: (1 + t)/2 = 0.7.
    near(result.op.kind === 'unfold' ? result.op.crease : undefined, 0.7, 0.25);
    expect(result).toMatchObject({ moved: 1, left: 0 });
  });

  it('moves a crease point the other way when the cut lies past the middle', () => {
    const across: Segment = [P(1, 0.25), P(0, 0.25)];
    const parent = poses({ faces: [{ ring: rect(0, 0, 1, 1) }], creases: [across] });
    const op: FoldOp = {
      kind: 'refold',
      crease: [0.4, 0.25],
      direction: 'mountain',
      seed: { scope: 'all' },
    };
    // From (1, ¼) the cut is at t = 0.6: t/2 = 0.3 along, at x = 0.7.
    const result = reseat(op, { oldParent: parent, oldResult: null });
    near(result.op.kind === 'refold' ? result.op.crease : undefined, 0.7, 0.25);
  });

  it('moves a crease point along the old result’s crease where the old parent has none there', () => {
    // Only the old result holds the crease along y = ¼.
    const across: Segment = [P(0, 0.25), P(1, 0.25)];
    const result = poses({
      faces: [{ ring: rect(0, 0, 1, 0.25) }, { ring: rect(0, 0.25, 1, 1) }],
      creases: [across],
    });
    const op: FoldOp = {
      kind: 'unfold',
      crease: [0.4, 0.25],
      direction: 'valley',
      seed: { scope: 'all' },
    };
    const reseated = reseat(op, { oldParent: SHEET, oldResult: result });
    near(reseated.op.kind === 'unfold' ? reseated.op.crease : undefined, 0.7, 0.25);
    expect(reseated).toMatchObject({ moved: 1, left: 0 });
  });

  it('leaves a crease point on a crease that runs along the inserted one', () => {
    const along: Segment = [P(0.4 + 1e-7, 0), P(0.4 + 1e-7, 1)];
    const parent = poses({ faces: [{ ring: rect(0, 0, 1, 1) }], creases: [along] });
    const op: FoldOp = {
      kind: 'unfold',
      crease: [0.4, 0.5],
      direction: 'valley',
      seed: { scope: 'all' },
    };
    expect(reseat(op, { oldParent: parent, oldResult: null })).toMatchObject({
      op,
      moved: 0,
      left: 1,
    });
  });

  it('cuts by each inserted segment a point lies on, in turn', () => {
    // An inserted crease made on folded paper: two segments meeting at (0.4, 0.4).
    const down: RepeatSegment = { a: P(0.4, 0), b: P(0.4, 0.4) };
    const right: RepeatSegment = { a: P(0.4, 0.4), b: P(1, 0.4) };
    const parent = poses({
      faces: [
        { ring: rect(0, 0, 0.4, 0.4) },
        { ring: rect(0.4, 0, 1, 0.4) },
        { ring: [P(0, 0.4), P(0.4, 0.4), P(1, 0.4), P(1, 1), P(0, 1)] },
      ],
      creases: [
        [down.a, down.b],
        [right.a, right.b],
      ],
    });
    const result = reseat(valleyMoving([0.4, 0.4]), {
      inserted: [down, right],
      oldResult: SHEET,
      newParent: parent,
    });
    // The sheet less x < 0.4 is [0.4, 1] × [0, 1]; less y < 0.4, [0.4, 1] × [0.4, 1].
    near(movingOf(result.op), 0.7, 0.7);
    expect(result.moved).toBe(1);
  });

  it('moves a witness of an opening as paper where the reopen pass keeps what the step stores, and the paper and orders beside it as before', () => {
    const op: FoldOp = {
      kind: 'inside-reverse',
      line: { via: 'crease', at: [0.9, 0.5] },
      moving: [0.4, 0.8],
      seed: { scope: 'all' },
    };
    const completion: FoldCompletionChoice = {
      faces: [
        [0.2, 0.25],
        [0.2, 0.75],
      ],
      orders: [[0, 1, 1]],
    };
    const opening = [{ upper: [[0.4, 0.2]] as SheetPoint[] }];
    const result = reseat(op, { choices: { opening, completion } });
    // The analysis the reopen pass asks first is refused, so the witness is
    // re-seated as it was before that pass: the old result's bottom half,
    // [0, 1] × [0, ½], its larger part right of x = 0.4.
    near(result.choices?.opening?.[0]?.upper[0], 0.7, 0.25);
    expect(result.asks).toEqual([1]);
    expect(result).toMatchObject({ moved: 2, left: 0, reopened: 0 });
    // The paper moves as it did; the completion is refined as it is without an opening.
    near(movingOf(result.op), 0.7, 0.75);
    const without = reseat(op, { choices: { completion } });
    expect(result.choices?.completion).toEqual(without.choices?.completion);
    expect(result.refined).toBe(without.refined);
    expect(without.asks).toEqual([]);
  });

  it('moves the witness of an opening that did not land before as paper, asking nothing', () => {
    const op: FoldOp = {
      kind: 'outside-reverse',
      line: { via: 'crease', at: [0.9, 0.5] },
      seed: { scope: 'all' },
    };
    const opening = [{ upper: [[0.4, 0.2]] as SheetPoint[] }];
    const result = reseat(op, { choices: { opening }, oldResult: null });
    // The old parent's face is the sheet: its larger part is [0.4, 1] × [0, 1].
    near(result.choices?.opening?.[0]?.upper[0], 0.7, 0.5);
    expect(result.asks).toEqual([]);
    expect(result).toMatchObject({ moved: 1, left: 0, reopened: 0 });
  });

  it('leaves points that place a line, and an Import CP’s own pattern, and counts neither', () => {
    const line: FoldOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.4, 0.2],
          [0.6, 0.8],
        ],
      },
      moving: [0.9, 0.1],
      seed: { scope: 'all' },
    };
    expect(reseat(line)).toMatchObject({ op: line, moved: 0, left: 0 });
    const imported: FoldOp = {
      kind: 'cp-jump',
      cpJson: '{}',
      origin: 'cp',
      orderJson: JSON.stringify({ faces: [[0.4, 0.3]], orders: [] }),
    };
    expect(reseat(imported)).toMatchObject({ op: imported, moved: 0, left: 0 });
  });

  it('moves where a Collapse holds still as paper, and leaves the ends of the new folds and marks it adds', () => {
    // A new valley from the foot of the crease to the right edge, a mark from the crease, and
    // the paper held still at (0.4, ¼): each on the inserted crease. The new lines' ends stay
    // where they are, as they are drawn; the paper held moves into the larger part of the old
    // result's face holding it, [0.4, 1] × [0, ½].
    const newCreases = [{ a: [0.4, 0], b: [1, 0.6], to: 'valley' }] as const;
    const newMarks = [{ a: [0.4, 0.8], b: [0.9, 0.8], letter: 'mountain' }] as const;
    const op: FoldOp = {
      kind: 'collapse',
      creases: [],
      newCreases,
      newMarks,
      heldAt: [0.4, 0.25],
      orderJson: JSON.stringify({ faces: [[0.7, 0.25]], orders: [] }),
    };
    const result = reseat(op);
    if (result.op.kind !== 'collapse') throw new Error('not a Collapse');
    near(result.op.heldAt, 0.7, 0.25);
    expect(result.op.newCreases).toBe(newCreases);
    expect(result.op.newMarks).toBe(newMarks);
    expect(result).toMatchObject({ moved: 1, left: 0 });
  });

  it('leaves stored orders to the refine pass: never moved, so left as they are without an old result', () => {
    const op: FoldOp = {
      kind: 'adjust-order',
      orderJson: JSON.stringify({
        faces: [
          [0.4, 0.25],
          [0.4, 0.75],
        ],
        orders: [[1, 0, 1]],
      }),
    };
    const choices: FoldChoices = {
      completion: {
        faces: [
          [0.4, 0.25],
          [0.6, 0.25],
        ],
        orders: [[0, 1, 1]],
      },
    };
    const result = reseat(op, { choices, oldResult: null });
    expect(result.op).toBe(op);
    expect(result.choices).toBe(choices);
    expect(result).toMatchObject({ moved: 0, refined: 0, left: 0 });
  });

  it('gives a Repeat back as it is, reading nothing', () => {
    const repeat: FoldOp = {
      kind: 'repeat',
      source: { first: 'a', last: 'a', revision: 'fh1:r' },
      parentState: 'fs1:p',
      axis: { n: [1, 0], d: 0.5 },
      steps: [{ op: valleyMoving([0.4, 0.8]), expect: 'fs1:e', sourceStep: 'a' }],
    };
    const result = reseat(repeat);
    expect(result).toMatchObject({ op: repeat, moved: 0, cut: 0, refined: 0, left: 0 });
    expect(result.reads).toEqual([]);
  });

  it('reads nothing and changes nothing with no inserted crease', () => {
    const op = valleyMoving([0.4, 0.8]);
    const result = reseat(op, { inserted: [] });
    expect(result.op).toBe(op);
    expect(result.reads).toEqual([]);
  });
});

describe('reseatFoldStep: the reopen pass', () => {
  // The book is the old parent: an outside reverse fold raised its bottom
  // half, stored by a witness on x = 0.4. X along x = 0.4 cuts both halves,
  // and only their left pieces still move: faces 1 and 3 of the new parent.
  const CUT_BOOK = poses({
    faces: [
      { ring: rect(0, 0, 0.4, 0.5) },
      { ring: rect(0.4, 0, 1, 0.5) },
      { ring: rect(0, 0.5, 0.4, 1), motion: FOLDED_DOWN },
      { ring: rect(0.4, 0.5, 1, 1), motion: FOLDED_DOWN },
    ],
    creases: [[P(0, 0.5), P(1, 0.5)], X_CREASE],
  });
  const WITNESS: SheetPoint = [0.4, 0.25];
  const ON_BOOK = reverseAsked(
    [1, 2],
    [offeredFlap(0, [offeredOpening([1], [2], [WITNESS]), offeredOpening([2], [1], [[0.5, 0.75]])])]
  );
  /** The left pieces' openings on the new parent: the bottom one raised, or the top one. */
  const LEFT_PIECES = [
    offeredOpening([1], [3], [[0.2, 0.25]]),
    offeredOpening([3], [1], [[0.2, 0.75]]),
  ];
  const op: FoldOp = {
    kind: 'outside-reverse',
    line: { via: 'crease', at: [0.9, 0.5] },
    moving: [0.4, 0.8],
    seed: { scope: 'all' },
  };
  const choices: FoldChoices = { opening: [{ upper: [WITNESS] }] };
  /** Asked of the book, the step's opening as offered there; of the cut book, `now`. */
  const reopening =
    (now: FoldEngineOutcome<FoldCompoundAnalysis>): Analysis =>
    (state) =>
      state === 1 ? ON_BOOK : state === 3 ? now : ANALYSIS_REFUSED;

  it('replaces the witness the move pass moved with the opening chosen again, and counts that move for nothing', () => {
    const result = reseat(op, {
      choices,
      oldParent: BOOK,
      newParent: CUT_BOOK,
      analysis: reopening(reverseAsked([1, 3], [offeredFlap(0, LEFT_PIECES)])),
    });
    // The move pass would have put it in the bottom half's larger part,
    // (0.7, 0.25), which no longer moves: the engine's own witness of the
    // bottom half's left piece is written instead.
    expect(result.choices?.opening).toEqual([{ upper: [[0.2, 0.25]] }]);
    expect(result).toMatchObject({ moved: 1, left: 0, reopened: 1 });
    near(movingOf(result.op), 0.7, 0.75);
  });

  it('keeps the witness as the move pass moved it where the opening is not chosen again', () => {
    for (const now of [
      // No offered opening raises the bottom half's left piece alone.
      reverseAsked(
        [1, 3],
        [offeredFlap(0, [LEFT_PIECES[1]!, offeredOpening([1, 3], [], [[0.2, 0.5]])])]
      ),
      // The flap opens one way only now.
      reverseAsked([1, 3], [offeredFlap(0, [LEFT_PIECES[0]!])]),
    ]) {
      const result = reseat(op, {
        choices,
        oldParent: BOOK,
        newParent: CUT_BOOK,
        analysis: reopening(now),
      });
      near(result.choices?.opening?.[0]?.upper[0], 0.7, 0.25);
      expect(result).toMatchObject({ moved: 2, left: 0, reopened: 0 });
    }
  });
});

describe('reseatFoldStep: the refine pass', () => {
  const axiom = (a: SheetPoint, b: SheetPoint): FoldOp => ({
    kind: 'valley',
    line: { via: 'axiom', axiom: 1, inputs: [{ kind: 'edge', a, b }] },
    seed: { scope: 'all' },
  });
  const edgeOf = (op: FoldOp) =>
    op.kind === 'valley' && op.line.via === 'axiom' ? op.line.inputs[0] : undefined;

  it('cuts an axiom edge the inserted crease crosses to its longer half', () => {
    const result = reseat(axiom([0.2, 0.3], [0.9, 0.3]));
    expect(edgeOf(result.op)).toEqual({ kind: 'edge', a: [0.4, 0.3], b: [0.9, 0.3] });
    expect(result.cut).toBe(1);
    const other = edgeOf(reseat(axiom([0.1, 0.3], [0.5, 0.3])).op);
    expect(other).toMatchObject({ kind: 'edge', a: [0.1, 0.3] });
    near(other?.kind === 'edge' ? other.b : undefined, 0.4, 0.3);
  });

  it('cuts an axiom edge by each inserted crease that crosses it, in turn', () => {
    const left: RepeatSegment = { a: P(0.4, 0), b: P(0.4, 1) };
    const right: RepeatSegment = { a: P(0.6, 0), b: P(0.6, 1) };
    const parent = poses({
      faces: [
        { ring: rect(0, 0, 0.4, 1) },
        { ring: rect(0.4, 0, 0.6, 1) },
        { ring: rect(0.6, 0, 1, 1) },
      ],
      creases: [
        [left.a, left.b],
        [right.a, right.b],
      ],
    });
    const result = reseat(axiom([0.1, 0.3], [0.9, 0.3]), {
      inserted: [left, right],
      newParent: parent,
    });
    // Cut at x = 0.4 it keeps (0.4, 0.3)–(0.9, 0.3); that, cut at x = 0.6,
    // keeps (0.6, 0.3)–(0.9, 0.3).
    const edge = edgeOf(result.op);
    near(edge?.kind === 'edge' ? edge.a : undefined, 0.6, 0.3);
    expect(edge).toMatchObject({ kind: 'edge', b: [0.9, 0.3] });
    expect(result.cut).toBe(1);
  });

  it('leaves an edge with an end on the line, one crossed where the faces are not cut, and every edge without an old result', () => {
    const touching = axiom([0.4 + 0.5 * REBASE_ON, 0.3], [0.9, 0.3]);
    expect(reseat(touching)).toMatchObject({ op: touching, cut: 0 });
    const short = poses({
      faces: [{ ring: rect(0, 0, 1, 1) }],
      creases: [[P(0.4, 0), P(0.4, 0.2)]],
    });
    const crossed = axiom([0.2, 0.3], [0.9, 0.3]);
    expect(reseat(crossed, { newParent: short })).toMatchObject({ op: crossed, cut: 0 });
    expect(reseat(crossed, { oldResult: null })).toMatchObject({ op: crossed, cut: 0 });
  });

  /** The book's order: the folded top half on the bottom half's front, by their witnesses. */
  const BOOK_ORDER: FoldCompletionChoice = {
    faces: [
      [0.5, 0.25],
      [0.5, 0.75],
    ],
    orders: [[1, 0, 1]],
  };
  /** What it becomes cut along x = 0.4: each half in two, each pair kept where the parts overlap. */
  const expectRefined = (order: FoldCompletionChoice | undefined) => {
    expect(order?.orders).toEqual([
      [0, 1, 1],
      [2, 3, 1],
    ]);
    const faces = order?.faces ?? [];
    expect(faces).toHaveLength(4);
    near(faces[0], 0.2, 0.75);
    near(faces[1], 0.2, 0.25);
    near(faces[2], 0.7, 0.75);
    near(faces[3], 0.7, 0.25);
  };

  it('records an Adjust order again on the faces the crease cuts', () => {
    const op: FoldOp = {
      kind: 'adjust-order',
      orderJson: JSON.stringify({ ...BOOK_ORDER, extra: 1 }),
    };
    const result = reseat(op);
    expect(result).toMatchObject({ refined: 1, moved: 0 });
    const order = result.op.kind === 'adjust-order' ? JSON.parse(result.op.orderJson) : undefined;
    expectRefined(order);
    expect(order.extra).toBe(1);
  });

  it('records a Collapse’s order again too, and leaves its creases', () => {
    const creases = [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }] as const;
    const op: FoldOp = { kind: 'collapse', creases, orderJson: JSON.stringify(BOOK_ORDER) };
    const result = reseat(op);
    expect(result).toMatchObject({ refined: 1, moved: 0, cut: 0 });
    expectRefined(result.op.kind === 'collapse' ? JSON.parse(result.op.orderJson) : undefined);
    expect(result.op.kind === 'collapse' && result.op.creases).toBe(creases);
  });

  it('cuts a face by each inserted crease that crosses it, in turn', () => {
    // Two inserted creases on the bottom half, along x = 0.4 and y = ¼: its
    // four parts each lie under the top half, folded down, which neither cuts.
    const down: RepeatSegment = { a: P(0.4, 0), b: P(0.4, 0.5) };
    const along: RepeatSegment = { a: P(0, 0.25), b: P(1, 0.25) };
    const parent = poses({
      faces: [{ ring: rect(0, 0, 1, 1) }],
      creases: [
        [down.a, down.b],
        [along.a, along.b],
      ],
    });
    const completion: FoldCompletionChoice = {
      faces: [
        [0.6, 0.4],
        [0.6, 0.6],
      ],
      orders: [[1, 0, 1]],
    };
    const result = reseat(valleyMoving([0.9, 0.9]), {
      choices: { completion },
      inserted: [down, along],
      newParent: parent,
    });
    expect(result.refined).toBe(1);
    const refined = result.choices?.completion;
    // The top half keeps its witness, numbered first; each bottom part is
    // named by its middle, in the order the cuts give.
    expect(refined?.orders).toEqual([
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 1],
    ]);
    near(refined?.faces[0], 0.6, 0.6);
    const parts = (refined?.faces.slice(1) ?? [])
      .map(([x, y]) => `${x.toFixed(9)}, ${y.toFixed(9)}`)
      .sort();
    expect(parts).toEqual([
      '0.200000000, 0.125000000',
      '0.200000000, 0.375000000',
      '0.700000000, 0.125000000',
      '0.700000000, 0.375000000',
    ]);
  });

  it('records a completion, and a pleat leg’s, again', () => {
    const valley = valleyMoving([0.9, 0.9]);
    const completed = reseat(valley, { choices: { completion: BOOK_ORDER } });
    expectRefined(completed.choices?.completion);
    expect(completed).toMatchObject({ refined: 1, moved: 0 });

    const pleat: FoldOp = {
      kind: 'pleat',
      line: { via: 'crease', at: [0.9, 0.5] },
      second: { via: 'crease', at: [0.9, 0.7] },
      seed: { scope: 'all' },
      resolved: [
        { landing: { kind: 'outer' }, completion: BOOK_ORDER },
        { landing: { kind: 'outer' } },
      ],
    };
    const pleated = reseat(pleat);
    expectRefined(pleated.op.kind === 'pleat' ? pleated.op.resolved?.[0].completion : undefined);
    expect(pleated.op.kind === 'pleat' && pleated.op.resolved?.[1]).toBe(
      pleat.kind === 'pleat' && pleat.resolved?.[1]
    );
    expect(pleated.refined).toBe(1);
  });

  it('keeps an order whose faces the crease does not cut, and one naming a face the old result lacks', () => {
    const away: RepeatSegment = { a: P(0, 0.1), b: P(1, 0.1) };
    const parent = poses({ faces: [{ ring: rect(0, 0, 1, 1) }], creases: [[away.a, away.b]] });
    const uncut = reseat(valleyMoving([0.9, 0.9]), {
      choices: {
        completion: {
          faces: [
            [0.5, 0.75],
            [0.6, 0.8],
          ],
          orders: [[0, 1, 1]],
        },
      },
      inserted: [away],
      newParent: parent,
    });
    expect(uncut.refined).toBe(0);
    const lost: FoldChoices = {
      completion: {
        faces: [
          [0.5, 1.5],
          [0.5, 0.25],
        ],
        orders: [[0, 1, 1]],
      },
    };
    const result = reseat(valleyMoving([0.9, 0.9]), { choices: lost });
    expect(result.choices).toBe(lost);
    expect(result.refined).toBe(0);
  });
});

describe('insertedOf', () => {
  const crease = (from: Point, to: Point): FoldStatePoses['creases'][number] => ({
    id: 0,
    vertices: [0, 1],
    from,
    to,
    kind: 'flat',
    letter: 'valley',
    made_at: 1,
    units: 0,
  });
  const state = poses({
    faces: [{ ring: rect(0, 0, 1, 1) }],
    step: 5,
  });
  const read: FoldStatePoses = {
    ...state,
    creases: [
      { ...crease(P(0, 0), P(1, 0)), kind: 'border', made_at: 0 },
      { ...crease(P(0.1, 0), P(0.1, 1)), made_at: 3 },
      { ...crease(P(0.2, 0), P(0.2, 1)), made_at: 5 },
    ],
    marks: [
      { from: P(0.3, 0.4), to: P(0.3, 0.6), letter: 'valley', made_at: 4 },
      { from: P(0.5, 0.4), to: P(0.5, 0.6), letter: 'mountain', made_at: 5 },
    ],
  };
  const { engine } = engineOf({ 7: read });

  it('takes the creases and marks the last step made, the border never', () => {
    expect(insertedOf(engine, 7, { kind: 'precrease' })).toEqual([
      { a: P(0.2, 0), b: P(0.2, 1) },
      { a: P(0.5, 0.4), b: P(0.5, 0.6) },
    ]);
  });

  it('takes those of every step a Repeat landed', () => {
    const repeat: FoldOp = {
      kind: 'repeat',
      source: { first: 'a', last: 'b', revision: 'fh1:r' },
      parentState: 'fs1:p',
      axis: { n: [1, 0], d: 0.5 },
      steps: [
        { op: valleyMoving([0.9, 0.9]), expect: 'fs1:1', sourceStep: 'a' },
        { op: valleyMoving([0.9, 0.9]), expect: 'fs1:2', sourceStep: 'a' },
        { op: valleyMoving([0.9, 0.9]), expect: 'fs1:3', sourceStep: 'b' },
      ],
    };
    expect(insertedOf(engine, 7, repeat)).toEqual([
      { a: P(0.1, 0), b: P(0.1, 1) },
      { a: P(0.2, 0), b: P(0.2, 1) },
      { a: P(0.3, 0.4), b: P(0.3, 0.6) },
      { a: P(0.5, 0.4), b: P(0.5, 0.6) },
    ]);
  });

  it('takes those of both precreases an inserted Repeat of two landed: a whole crease and a partial one’s marks (D7)', () => {
    const repeat: FoldOp = {
      kind: 'repeat',
      source: { first: 'a', last: 'b', revision: 'fh1:r' },
      parentState: 'fs1:p',
      axis: { n: [1, 0], d: 0.5 },
      steps: [
        { op: precreaseAt(0.4), expect: 'fs1:1', sourceStep: 'a' },
        { op: precreaseAt(0.5), expect: 'fs1:2', sourceStep: 'b' },
      ],
    };
    // Made after step 3: the mark at 4, and the crease and the mark at 5.
    expect(insertedOf(engine, 7, repeat)).toEqual([
      { a: P(0.2, 0), b: P(0.2, 1) },
      { a: P(0.3, 0.4), b: P(0.3, 0.6) },
      { a: P(0.5, 0.4), b: P(0.5, 0.6) },
    ]);
  });
});
