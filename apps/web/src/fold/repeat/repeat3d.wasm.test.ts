/**
 * Repeat on 3D folded figures, case by case (`implementation-plans/fold-3d-repeat.md`,
 * "Cases": T1–T14 and X1–X6), each on synthetic paper through the public
 * engine, as the sequence worker prepares and replays a Repeat.
 *
 * Every ready case is held to what folding its entries by hand gives: each
 * entry's `expect` is the fingerprint of the same op folded on the same
 * state, and the Repeat folded as one step lands the last of them with its
 * entries' re-bases composed. A symmetric end is one the worker offers the
 * axis at again. Where a re-base moves the model frame, the motion of the
 * landed state's root between the two states is that re-base (§2, "The
 * cross-check"); the code never reads it, so the tests do.
 *
 * The opt-in block at the end times 3D ranges on deep stacks at 128 and 256
 * faces (Validation 6): `REPEAT_3D_TIMING=1`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { polygonCentroid, toPair } from '../canvas/foldCanvasGeometry';
import type {
  FoldModelLine,
  FoldOp,
  FoldRepeatOp,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { readFoldSequence, writeFoldSequence } from '../document/foldSequenceFile';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldRigidMotion } from '../engine/foldEngineSpatialWire';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import {
  faceHolding,
  reflection,
  samePose,
  verifiedSymmetryFrame,
  type RepeatSide,
} from './repeatGeometry';
import { mirrorOperation } from './repeatOperation';
import {
  composePose,
  frameAfter,
  IDENTITY_POSE,
  invertPose,
  motionOfPose,
  poseOfMotion,
  turnVector,
  type RepeatPose,
} from './repeatPose';
import {
  prepareRepeat,
  repeatAxesAt,
  type RepeatPrepared,
  type RepeatRequest,
  type RepeatSourceStep,
} from './repeatPreparation';
import { posesRepeatState } from './repeatState';
import { changedFaces } from './repeatVerification';

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({
    module: readFileSync(
      resolve(process.cwd(), 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm')
    ),
  });
  const raw = new wasm.FoldEngine();
  return {
    ...createFoldEngineCalls(raw),
    ...createFoldEngineCompoundCalls(raw),
    io: createFoldEngineIoCalls(raw),
  };
}
type Engine = Awaited<ReturnType<typeof engine>>;
type PlainFold = Extract<FoldOp, { kind: 'valley' | 'mountain' }>;

const S = Math.SQRT1_2;
/** The unit square's four mirror lines, as the worker offers them. */
const X_HALF: FoldModelLine = { n: [1, 0], d: 0.5 };
const Y_HALF: FoldModelLine = { n: [0, 1], d: 0.5 };
/** x + y = 1. */
const ANTI: FoldModelLine = { n: [S, S], d: S };
/** y = x. */
const DIAG: FoldModelLine = { n: [-S, S], d: 0 };

/**
 * The plan's `raise(c, p, θ)`: a fold along the free line x = c, `moving = on = p`, seed all. The line is
 * given by two sheet points, read where the paper lies: on paper folded in half along y = ½, both from the
 * half that stayed (`span`).
 */
const raise = (
  c: number,
  p: SheetPoint,
  angle: number,
  kind: 'valley' | 'mountain' = 'valley',
  span: readonly [number, number] = [0, 1]
): PlainFold => ({
  kind,
  line: {
    via: 'free',
    through: [
      [c, span[0]],
      [c, span[1]],
    ],
  },
  moving: p,
  seed: { scope: 'all' },
  angle,
  on: p,
});
/** The plan's `wall(at, p)`: a valley along the crease at `at`, `moving = on = p`, seed the flap at `p`, to 90° (D19). */
const wall = (at: SheetPoint, p: SheetPoint): PlainFold => ({
  kind: 'valley',
  line: { via: 'crease', at },
  moving: p,
  seed: { scope: 'flaps', at: [p] },
  angle: 90,
  on: p,
});
/** A flat valley along the free line through `a` and `b`. */
const valley = (
  a: SheetPoint,
  b: SheetPoint,
  moving: SheetPoint,
  extra: Partial<PlainFold> = {}
): PlainFold => ({
  kind: 'valley',
  line: { via: 'free', through: [a, b] },
  moving,
  seed: { scope: 'all' },
  ...extra,
});
/** The blintz: each corner folded to the middle. */
const BLINTZ: readonly PlainFold[] = [
  valley([0.5, 1], [1, 0.5], [0.95, 0.95]),
  valley([0, 0.5], [0.5, 1], [0.05, 0.95]),
  valley([0, 0.5], [0.5, 0], [0.05, 0.05]),
  valley([0.5, 0], [1, 0.5], [0.95, 0.05]),
];

function sheet(e: Engine): number {
  const made = e.sheet({ shape: { kind: 'square' }, startSide: 'front' });
  if (made.status !== 'ok') throw new Error(JSON.stringify(made));
  return made.state;
}

interface Run {
  steps: RepeatSourceStep[];
  end: number;
}
/** `ops` folded from `start`, each a source step holding the re-base its answer reported, as its session node does. */
function fold(e: Engine, start: number, ops: readonly FoldOp[], name = 's'): Run {
  const steps: RepeatSourceStep[] = [];
  let current = start;
  for (const [i, op] of ops.entries()) {
    const landed = e.step(current, op);
    if (landed.status !== 'ok') throw new Error(`${name}${i}: ${JSON.stringify(landed.refusal)}`);
    steps.push({
      id: `${name}${i}`,
      before: current,
      after: landed.state,
      op,
      ...(landed.rebase ? { rebase: landed.rebase } : {}),
    });
    current = landed.state;
  }
  return { steps, end: current };
}
/** A Repeat of `run`'s steps `from`..`to` across `axis`, onto `parent` (the run's end unless given). */
function repeatOf(
  run: Run,
  axis: FoldModelLine,
  parent = run.end,
  from = 0,
  to = run.steps.length - 1
): RepeatRequest {
  const steps = run.steps.slice(from, to + 1);
  return {
    parent,
    axis,
    steps,
    source: { first: steps[0]!.id, last: steps.at(-1)!.id, revision: 'test' },
  };
}
function ready(prepared: RepeatPrepared): FoldRepeatOp {
  if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared));
  return prepared.op;
}
const plain = (op: FoldOp): PlainFold => {
  if (op.kind !== 'valley' && op.kind !== 'mountain') throw new Error(JSON.stringify(op));
  return op;
};

/** The Repeat folded as one step: it lands its last `expect`. */
function lands(e: Engine, parent: number, op: FoldRepeatOp) {
  const landed = e.step(parent, op);
  if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
  expect(landed.fingerprint).toBe(op.steps.at(-1)!.expect);
  return landed;
}
/** Its entries folded one by one on the same parent: each lands its `expect`; the frame their re-bases compose to. */
function byHand(
  e: Engine,
  parent: number,
  op: FoldRepeatOp
): { state: number; frame: RepeatPose; rebases: (FoldRigidMotion | undefined)[] } {
  let current = parent;
  let frame = IDENTITY_POSE;
  const rebases: (FoldRigidMotion | undefined)[] = [];
  for (const entry of op.steps) {
    const landed = e.step(current, entry.op, entry.choices);
    if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
    expect(landed.fingerprint).toBe(entry.expect);
    frame = frameAfter(frame, landed.rebase);
    rebases.push(landed.rebase);
    current = landed.state;
  }
  return { state: current, frame, rebases };
}

const sameLine = (a: FoldModelLine, b: FoldModelLine): boolean => {
  const along = a.n[0] * b.n[0] + a.n[1] * b.n[1];
  return Math.abs(Math.abs(along) - 1) < 1e-9 && Math.abs(a.d - Math.sign(along) * b.d) < 1e-9;
};
/** The side the worker offers `axis` on at `state`, or null where it offers no such axis. */
function offered(e: Engine, state: number, axis: FoldModelLine): RepeatSide | null {
  return repeatAxesAt(e, state).find(({ sheet: line }) => sameLine(line, axis))?.side ?? null;
}

/**
 * How the root of `after` moved from `before`: the face the engine holds
 * after the step, held still by it, so moved only by the step's re-base
 * (§2, "The cross-check").
 */
function rootMotion(e: Engine, before: number, after: number): RepeatPose {
  const [was, now] = [posesRepeatState(e.poses(before)), posesRepeatState(e.poses(after))];
  const root = now.faces[now.root!]!;
  const inside = toPair(polygonCentroid(root.ring));
  return composePose(root.pose, invertPose(was.faces[faceHolding(was, inside)]!.pose));
}

/** The engine, counting the folds a preparation asks of it. */
function countingFolds(e: Engine): { engine: Engine; folds: () => number } {
  let folds = 0;
  const step: Engine['step'] = (state, op, choices) => {
    folds++;
    return e.step(state, op, choices);
  };
  return { engine: { ...e, step }, folds: () => folds };
}

/** `op`, a fold along an axiom's line, folded on `state` with the root it gives first, as the tool stores it: a source step. */
function foldAlongAxiom(e: Engine, state: number, op: PlainFold, id: string): RepeatSourceStep {
  if (op.line.via !== 'axiom') throw new Error(JSON.stringify(op.line));
  const roots = e.axiomCandidates(state, op.line);
  if (roots.status !== 'ok') throw new Error(JSON.stringify(roots));
  const choices = { root: roots.candidates[0]!.line };
  const landed = e.step(state, op, choices);
  if (landed.status !== 'ok') throw new Error(`${id}: ${JSON.stringify(landed.refusal)}`);
  return { id, before: state, after: landed.state, op, choices };
}

/** The engine, every fold a preparation tries changed by `change`: what a wrong mirror would land. */
function folding(e: Engine, change: (op: PlainFold) => FoldOp): Engine {
  // Repeat asks for ops on the sheet, never a tool's model line.
  return {
    ...e,
    step: (state, op, choices) =>
      e.step(
        state,
        op.kind === 'valley' || op.kind === 'mountain' ? change(op as PlainFold) : op,
        choices
      ),
  };
}
const otherLetter = (op: PlainFold): PlainFold => ({
  ...op,
  kind: op.kind === 'valley' ? 'mountain' : 'valley',
});

/** The units of the crease along x = `x` at `state`, 1e-7° each. */
function creaseUnitsAt(e: Engine, state: number, x: number): number | null {
  const crease = posesRepeatState(e.poses(state)).creases.find(
    (c) => Math.abs(c.a.x - x) < 1e-9 && Math.abs(c.b.x - x) < 1e-9 && !c.border
  );
  return crease?.units ?? null;
}

describe('Repeat on 3D folded figures (fold-3d-repeat Cases)', () => {
  it('mirrors the pick and viewed side of a squash onto the opposite upright pocket', async () => {
    const e = await engine();
    const pocket = (right: boolean) => {
      const point = (x: number, y: number): SheetPoint => [right ? 1 - x : x, y];
      const face = point(0.43, 0.77);
      return fold(e, sheet(e), [
        valley(point(0.2, 0), point(0.2, 1), point(0.1, 0.8)),
        valley(point(0.21, 0.5), point(0.99, 0.5), point(0.5, 0.1), { kind: 'mountain' }),
        valley(point(0.96, 0.6), point(0.96, 0.9), face, { angle: 90, on: face }),
      ]).end;
    };
    const left = pocket(false);
    const right = pocket(true);
    const flap: SheetPoint = [0.1, 0.9];
    const squash = {
      kind: 'squash',
      flap,
      plane: { on: flap, seen: 'back' },
      direction: 'valley',
    } as const;
    const mirrored = mirrorOperation(
      squash,
      undefined,
      posesRepeatState(e.poses(left)),
      posesRepeatState(e.poses(right)),
      reflection(X_HALF),
      'same',
      undefined,
      { placed: true }
    );
    const on: SheetPoint = [0.9, 0.9];
    expect(mirrored.op).toMatchObject({ flap: on, plane: { on, seen: 'back' } });
    const manual = e.step(right, { ...squash, flap: on, plane: { on, seen: 'back' } });
    expect(manual.status).toBe('ok');
    expect(e.step(right, mirrored.op, mirrored.choices)).toMatchObject({
      status: 'ok',
      fingerprint: manual.status === 'ok' && manual.fingerprint,
    });
  });

  it('T1: raises the other wing on its own paper, as folded by hand; a wing at 80°, as a mountain or at 180° is not its mirror', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [raise(0.75, [0.9, 0.5], 90)]);
    const prepared = prepareRepeat(e, repeatOf(run, X_HALF));
    const op = ready(prepared);
    expect(prepared).toMatchObject({ matched: [0] });
    expect(op.side).toBeUndefined();
    expect(op.steps).toHaveLength(1);
    const entry = plain(op.steps[0]!.op);
    expect(entry).toMatchObject({
      kind: 'valley',
      angle: 90,
      line: {
        via: 'free',
        through: [
          [0.25, 0],
          [0.25, 1],
        ],
      },
    });
    expect(entry.moving![0]).toBeCloseTo(0.1, 12);
    expect(entry.on![0]).toBeCloseTo(0.1, 12);
    const landed = lands(e, run.end, op);
    expect(landed.summary.spatial).toBe(true);
    expect(landed.rebase).toBeUndefined();
    byHand(e, run.end, op);
    expect(offered(e, landed.state, X_HALF)).toBe('same');
    for (const wrong of [
      (o: PlainFold) => ({ ...o, angle: 80 }),
      otherLetter,
      (o: PlainFold) => ({ ...o, angle: 180 }),
    ])
      expect(prepareRepeat(folding(e, wrong), repeatOf(run, X_HALF))).toMatchObject({
        status: 'blocked',
        step: 0,
        code: 'repeat_material',
      });
  });

  it("T2, T3: stands a box's four walls from one wall and three Repeats; the wall is its own mirror across its diagonal", async () => {
    const e = await engine();
    const blintz = fold(e, sheet(e), BLINTZ, 'b');
    const first = fold(e, blintz.end, [wall([0.75, 0.75], [0.9, 0.9])], 'w');
    expect(e.summary(first.end).spatial).toBe(true);
    // T3: across y = x the wall maps onto itself. Offered, and refused as changing nothing before anything is
    // folded, with no engine refusal: at the range's end, where a range of precreases along the axis is refused.
    expect(offered(e, first.end, DIAG)).toBe('same');
    const counted = countingFolds(e);
    const own = prepareRepeat(counted.engine, repeatOf(first, DIAG));
    expect(own).toEqual({ status: 'blocked', step: 1, code: 'repeat_nothing' });
    expect(counted.folds()).toBe(0);
    // T2: across x + y = 1, then the same range across x = ½ and y = ½, each onto the walls the last one stood.
    let parent = first.end;
    for (const axis of [ANTI, X_HALF, Y_HALF]) {
      expect(offered(e, blintz.end, axis)).toBe('same');
      const op = ready(prepareRepeat(e, repeatOf(first, axis, parent)));
      expect(op.steps).toHaveLength(1);
      parent = lands(e, parent, op).state;
    }
    for (const axis of [X_HALF, Y_HALF, ANTI, DIAG]) expect(offered(e, parent, axis)).toBe('same');
  });

  it("T3b: T1's raise is its own mirror across y = ½, left out before folding; after it, a corner repeats alone", async () => {
    // The axis crosses the raise's free line at a right angle: the line, the wing it moves, the letter on the wing
    // and the angle are all their own mirror. Folded again, a free line turns its paper on by its angle — the wing
    // to 180° — so no engine answer stands for "changes nothing": the preparation never folds it.
    const e = await engine();
    const run = fold(e, sheet(e), [raise(0.75, [0.9, 0.5], 90)]);
    expect(offered(e, run.end, Y_HALF)).toBe('same');
    const counted = countingFolds(e);
    expect(prepareRepeat(counted.engine, repeatOf(run, Y_HALF))).toEqual({
      status: 'blocked',
      step: 1,
      code: 'repeat_nothing',
    });
    expect(counted.folds()).toBe(0);
    // Its line tilted within Repeat's tolerance, the wing it moves is its own mirror to the same tolerance.
    const tilted = fold(e, sheet(e), [
      {
        ...raise(0.75, [0.9, 0.5], 90),
        line: {
          via: 'free',
          through: [
            [0.75, 0],
            [0.75 + 1e-7, 1],
          ],
        },
      },
    ]);
    expect(prepareRepeat(e, repeatOf(tilted, Y_HALF))).toEqual({
      status: 'blocked',
      step: 1,
      code: 'repeat_nothing',
    });
    // With a corner folded after it, the corner is the one step that repeats; the raise is left out.
    const corner = fold(
      e,
      run.end,
      [valley([0, 0.2], [0.2, 0], [0.05, 0.05], { on: [0.05, 0.05] })],
      'c'
    );
    const both: Run = { steps: [...run.steps, ...corner.steps], end: corner.end };
    const prepared = prepareRepeat(e, repeatOf(both, Y_HALF));
    const op = ready(prepared);
    expect(prepared).toMatchObject({ matched: [0, 0] });
    expect(op.steps.map(({ sourceStep }) => sourceStep)).toEqual(['c0']);
    const entry = plain(op.steps[0]!.op);
    expect(entry.line).toMatchObject({ via: 'free' });
    expect(entry.on![0]).toBeCloseTo(0.05, 12);
    expect(entry.on![1]).toBeCloseTo(0.95, 12);
    const end = lands(e, both.end, op).state;
    byHand(e, both.end, op);
    expect(offered(e, end, Y_HALF)).toBe('same');
  });

  it('T3c: behind, a fold turning both layers of a book is never its own mirror, whatever turns the paper at its mirrored `on`', async () => {
    // Across the spine the mirror takes each layer onto the other, which faces the other way: the same letter turns
    // the strip down where the source turned it up. A corner turned over at the mirrored `on` after the strip makes
    // the two `on` faces read alike where the Repeat folds, never where the strip was folded; turned over before
    // it, they read alike there too, while the strip's two layers still face opposite ways.
    const e = await engine();
    const book = fold(e, sheet(e), [valley([0.5, 0], [0.5, 1], [0.75, 0.5])], 'b');
    expect(offered(e, book.end, X_HALF)).toBe('behind');
    const strip: PlainFold = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.1, 0.75],
          [0.4, 0.75],
        ],
      },
      moving: [0.05, 0.95],
      seed: { scope: 'all' },
      angle: 90,
      on: [0.05, 0.95],
    };
    const corner: PlainFold = {
      kind: 'mountain',
      line: {
        via: 'free',
        through: [
          [0.85, 1],
          [1, 0.85],
        ],
      },
      moving: [0.95, 0.95],
      seed: { scope: 'flaps', at: [[0.95, 0.95]] },
      angle: 180,
      on: [0.95, 0.95],
    };
    const stripFirst = fold(e, book.end, [strip, corner], 'r');
    expect(prepareRepeat(e, repeatOf(stripFirst, X_HALF))).toMatchObject({
      status: 'blocked',
      step: 0,
      code: 'repeat_material',
    });
    expect(prepareRepeat(e, repeatOf(stripFirst, X_HALF, stripFirst.end, 0, 0))).toMatchObject({
      status: 'blocked',
      step: 0,
      code: 'repeat_material',
    });
    const cornerFirst = fold(e, book.end, [corner, strip], 'g');
    expect(prepareRepeat(e, repeatOf(cornerFirst, X_HALF))).toMatchObject({
      status: 'blocked',
      step: 1,
      code: 'repeat_material',
    });
  });

  it('T3d: a raise its own mirror, laid flat again before the step the Repeat is added after, is folded again', async () => {
    // The paper the Repeat folds no longer holds the raise, so leaving it out would land the model flat where the
    // mirrored steps folded by hand stand the wing up again.
    const e = await engine();
    const run = fold(e, sheet(e), [
      raise(0.75, [0.9, 0.5], 90),
      valley([0, 0.2], [0.2, 0], [0.05, 0.05], { on: [0.05, 0.05] }),
      {
        kind: 'valley',
        line: { via: 'crease', at: [0.75, 0.5] },
        moving: [0.9, 0.5],
        seed: { scope: 'all' },
        angle: 0,
        on: [0.9, 0.5],
      },
    ]);
    expect(e.summary(run.end).spatial).toBeFalsy();
    const op = ready(prepareRepeat(e, repeatOf(run, Y_HALF, run.end, 0, 1)));
    expect(op.steps.map(({ sourceStep }) => sourceStep)).toEqual(['s0', 's1']);
    const landed = lands(e, run.end, op);
    byHand(e, run.end, op);
    const hand = fold(
      e,
      run.end,
      [raise(0.75, [0.9, 0.5], 90), valley([0, 0.8], [0.2, 1], [0.05, 0.95], { on: [0.05, 0.95] })],
      'h'
    );
    expect(landed.summary.spatial).toBe(true);
    expect(landed.fingerprint).toBe(e.fingerprint(hand.end));
  });

  it('a flat fold its own mirror, repeated onto a 3D parent, gains a face and is left out: its letter read as its viewer saw it', async () => {
    // The fold along x = ¾ names no face; its mirror onto the raised strip gains one (R7), the letter on that
    // face's front. Read on the flat sheet it was folded from, it turns the strip as the source's viewer saw it.
    const e = await engine();
    const run = fold(e, sheet(e), [
      valley([0.75, 0], [0.75, 1], [0.9, 0.5]),
      {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0, 0.2],
            [0.4, 0.2],
          ],
        },
        moving: [0.2, 0.1],
        seed: { scope: 'all' },
        angle: 90,
        on: [0.2, 0.1],
      },
    ]);
    const prepared = prepareRepeat(e, repeatOf(run, Y_HALF));
    const op = ready(prepared);
    expect(prepared).toMatchObject({ matched: [0, 0] });
    expect(op.steps.map(({ sourceStep }) => sourceStep)).toEqual(['s1']);
    const end = lands(e, run.end, op).state;
    byHand(e, run.end, op);
    expect(offered(e, end, Y_HALF)).toBe('same');
  });

  it("a fold along an axiom's line is its own mirror where the line it gave is: left out across y = ½, folded across x = ½", async () => {
    const e = await engine();
    const step = foldAlongAxiom(
      e,
      sheet(e),
      {
        kind: 'valley',
        line: {
          via: 'axiom',
          axiom: 1,
          inputs: [
            { kind: 'point', at: [0.75, 0] },
            { kind: 'point', at: [0.75, 1] },
          ],
        },
        moving: [0.9, 0.5],
        seed: { scope: 'all' },
        angle: 90,
        on: [0.9, 0.5],
      },
      'a'
    );
    const run: Run = { steps: [step], end: step.after };
    const counted = countingFolds(e);
    expect(prepareRepeat(counted.engine, repeatOf(run, Y_HALF))).toEqual({
      status: 'blocked',
      step: 1,
      code: 'repeat_nothing',
    });
    expect(counted.folds()).toBe(0);
    const other = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
    expect(other.steps).toHaveLength(1);
    expect(offered(e, lands(e, run.end, other).state, X_HALF)).toBe('same');
  });

  it("T4: folds the opposite wall's tip on its wall; the tip folded the other way is out of order", async () => {
    const e = await engine();
    const blintz = fold(e, sheet(e), BLINTZ, 'b');
    const first = fold(e, blintz.end, [wall([0.75, 0.75], [0.9, 0.9])], 'w');
    const walls = lands(e, first.end, ready(prepareRepeat(e, repeatOf(first, ANTI)))).state;
    const tip = fold(
      e,
      walls,
      [valley([0.85, 1], [1, 0.85], [0.97, 0.97], { on: [0.97, 0.97], angle: 180 })],
      't'
    );
    const op = ready(prepareRepeat(e, repeatOf(tip, ANTI)));
    expect(op.steps).toHaveLength(1);
    const entry = plain(op.steps[0]!.op);
    expect(entry.on![0]).toBeCloseTo(0.03, 12);
    expect(entry.on![1]).toBeCloseTo(0.03, 12);
    const end = lands(e, tip.end, op).state;
    expect(offered(e, end, ANTI)).toBe('same');
    expect(prepareRepeat(folding(e, otherLetter), repeatOf(tip, ANTI))).toMatchObject({
      status: 'blocked',
      step: 0,
      code: 'repeat_order',
    });
  });

  it('T5: through 3D and back flat, two entries, ending where two flat valleys do', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [
      raise(0.75, [0.9, 0.5], 90),
      {
        kind: 'valley',
        line: { via: 'crease', at: [0.75, 0.5] },
        moving: [0.9, 0.5],
        seed: { scope: 'all' },
        angle: 180,
        on: [0.9, 0.5],
      },
    ]);
    expect(e.summary(run.end).spatial).toBeFalsy();
    const op = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
    expect(op.steps).toHaveLength(2);
    const end = lands(e, run.end, op);
    byHand(e, run.end, op);
    const direct = fold(e, sheet(e), [
      valley([0.75, 0], [0.75, 1], [0.9, 0.5]),
      valley([0.25, 0], [0.25, 1], [0.1, 0.5]),
    ]);
    expect(end.fingerprint).toBe(e.fingerprint(direct.end));
  });

  it.each(['front', 'back'] as const)(
    'T6: back flat through a re-base, up %s kept, its re-bases undone, the composed one reported',
    async (up) => {
      const e = await engine();
      const run = fold(e, sheet(e), [
        raise(0.75, [0.9, 0.5], 90),
        {
          kind: 'valley',
          line: { via: 'crease', at: [0.75, 0.5] },
          moving: [0.3, 0.5],
          seed: { scope: 'all' },
          angle: 180,
          on: [0.3, 0.5],
          up,
        },
      ]);
      const folded = run.steps[1]!;
      expect(folded.rebase).toBeDefined();
      expect(
        samePose(rootMotion(e, folded.before, folded.after), poseOfMotion(folded.rebase!))
      ).toBe(true);
      const op = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
      expect(op.steps).toHaveLength(2);
      expect(plain(op.steps[1]!.op).up).toBe(up);
      const landed = lands(e, run.end, op);
      const hand = byHand(e, run.end, op);
      // The Repeat reports its entries' re-bases composed, as the pane composes a run of steps'.
      if (hand.frame === IDENTITY_POSE) expect(landed.rebase).toBeUndefined();
      else expect(landed.rebase).toEqual(motionOfPose(hand.frame));
      // Each entry that moved the frame moved it as its root moved.
      let current = run.end;
      for (const [i, entry] of op.steps.entries()) {
        const step = e.step(current, entry.op, entry.choices);
        if (step.status !== 'ok') throw new Error(JSON.stringify(step));
        if (hand.rebases[i])
          expect(samePose(rootMotion(e, current, step.state), poseOfMotion(hand.rebases[i]!))).toBe(
            true
          );
        current = step.state;
      }
      if (up === 'front') {
        const cupboard = fold(e, sheet(e), [
          valley([0.75, 0], [0.75, 1], [0.9, 0.5]),
          valley([0.25, 0], [0.25, 1], [0.1, 0.5]),
        ]);
        expect(landed.fingerprint).toBe(e.fingerprint(cupboard.end));
      }
    }
  );

  it('T7: the 45° L repeats a corner across a tilted mirror, stored with no side; the other letter and a turn over are refused', async () => {
    const e = await engine();
    const l = fold(e, sheet(e), [raise(0.5, [0.75, 0.5], 90)], 'l');
    // The half on the table and the half standing are one mirror's: a tilted one, offered as the same side.
    expect(offered(e, l.end, X_HALF)).toBe('same');
    const corner = fold(
      e,
      l.end,
      [valley([0, 0.2], [0.2, 0], [0.05, 0.05], { on: [0.05, 0.05] })],
      'c'
    );
    const op = ready(prepareRepeat(e, repeatOf(corner, X_HALF)));
    expect(op.side).toBeUndefined();
    const entry = plain(op.steps[0]!.op);
    expect(entry.on![0]).toBeCloseTo(0.95, 12);
    const end = lands(e, corner.end, op).state;
    expect(offered(e, end, X_HALF)).toBe('same');
    expect(prepareRepeat(folding(e, otherLetter), repeatOf(corner, X_HALF))).toMatchObject({
      status: 'blocked',
      step: 0,
      code: 'repeat_order',
    });
    const turned = fold(e, l.end, [{ kind: 'turn', axis: 'vertical' }], 'v');
    expect(prepareRepeat(e, repeatOf(turned, X_HALF))).toMatchObject({
      status: 'blocked',
      step: 0,
      code: 'repeat_view_axis',
    });
  });

  it.each([
    ['the right wall', 0.6, [0.9, 0.5], 90],
    ['the left wall', 0.4, [0.1, 0.5], 90],
    ['the right half, to 60°,', 0.5, [0.75, 0.5], 60],
  ] as const)(
    "a Turn over after %s is raised repeats as the same turn, read through the range's mirror",
    async (_, c, p, angle) => {
      // The turn turns the whole model, so its mirror is the range's own, carried to the two states. Beside a
      // wall, paper on the table has a mirror the range stood up; every face of the half raised to 60° has one
      // the range folded on one side only: no face's frame stands for the model's.
      const e = await engine();
      const run = fold(e, sheet(e), [raise(c, [...p], angle), { kind: 'turn', axis: 'vertical' }]);
      const op = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
      expect(op.steps).toHaveLength(2);
      expect(plain(op.steps[0]!.op).line).toMatchObject({
        via: 'free',
        through: [
          [1 - c, 0],
          [1 - c, 1],
        ],
      });
      expect(op.steps[1]!.op).toEqual({ kind: 'turn', axis: 'vertical' });
      const end = lands(e, run.end, op).state;
      byHand(e, run.end, op);
      expect(offered(e, end, X_HALF)).toBe('same');
    }
  );

  it('a view operation on 3D paper is read through the frame the preparation carries, whatever face a state lists first', async () => {
    // Read at the face listed first, a turn's mirror took the frame of whatever paper that face held. Listed the
    // other way round, that is the table beside the raised wall, whose mirror the range itself stood up: a
    // tilted frame, and the turn refused as having no mirror.
    const e = await engine();
    const run = fold(e, sheet(e), [raise(0.6, [0.9, 0.5], 90), { kind: 'turn', axis: 'vertical' }]);
    const first = ready(prepareRepeat(e, repeatOf(run, X_HALF))).steps[0]!;
    const once = e.step(run.end, first.op, first.choices);
    if (once.status !== 'ok') throw new Error(JSON.stringify(once));
    const source = posesRepeatState(e.poses(run.steps[1]!.before));
    const target = posesRepeatState(e.poses(once.state));
    // No step of either run re-bases: the frame carried is the range's mirror at its start.
    const view = verifiedSymmetryFrame(
      posesRepeatState(e.poses(run.steps[0]!.before)),
      X_HALF
    )!.frame;
    const turn: FoldOp = { kind: 'turn', axis: 'vertical' };
    const map = reflection(X_HALF);
    const listed = mirrorOperation(turn, undefined, source, target, map, 'same', undefined, {
      view,
    });
    const reversed = { ...source, faces: [...source.faces].reverse() };
    expect(listed).toEqual({ op: turn });
    expect(
      mirrorOperation(turn, undefined, reversed, target, map, 'same', undefined, { view })
    ).toEqual(listed);
    // With none carried, the faces' frames disagree, so none is the model's: it has no mirror.
    expect(() => mirrorOperation(turn, undefined, source, target, map, 'same')).toThrow(
      'repeat_view_axis'
    );
    expect(() => mirrorOperation(turn, undefined, reversed, target, map, 'same')).toThrow(
      'repeat_view_axis'
    );
  });

  it('a Turn over repeated onto a state after its range is read through the frame carried, which its paper confirms', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [
      raise(0.6, [0.9, 0.5], 90),
      { kind: 'turn', axis: 'vertical' },
      { kind: 'turn', axis: 'vertical' },
    ]);
    const op = ready(prepareRepeat(e, repeatOf(run, X_HALF, run.end, 0, 1)));
    expect(op.steps[1]!.op).toEqual({ kind: 'turn', axis: 'vertical' });
    byHand(e, run.end, op);
  });

  it('a Turn over after a fold that lays the model flat off the table is read through the frame all its paper agrees on', async () => {
    // The re-base laid the model on paper the range had raised, so the range's mirror carried by the re-bases
    // places no paper; every face of the flat model reads one frame, which keeps the line of sight.
    const e = await engine();
    const run = fold(e, sheet(e), [
      raise(0.75, [0.9, 0.5], 90),
      {
        kind: 'valley',
        line: { via: 'crease', at: [0.75, 0.5] },
        moving: [0.3, 0.5],
        seed: { scope: 'all' },
        angle: 180,
        on: [0.3, 0.5],
        up: 'front',
      },
      { kind: 'turn', axis: 'vertical' },
    ]);
    expect(run.steps[1]!.rebase).toBeDefined();
    const op = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
    expect(op.steps).toHaveLength(3);
    expect(op.steps[2]!.op).toEqual({ kind: 'turn', axis: 'vertical' });
    lands(e, run.end, op);
    byHand(e, run.end, op);
  });

  it("T8: behind in 3D, the bottom layer's corner folds down, its letter kept on its paper", async () => {
    const e = await engine();
    const book = fold(e, sheet(e), [valley([0.5, 0], [0.5, 1], [0.75, 0.5])], 'b');
    const corner = fold(
      e,
      book.end,
      [
        {
          kind: 'mountain',
          line: {
            via: 'free',
            through: [
              [0.8, 0],
              [1, 0.2],
            ],
          },
          moving: [0.95, 0.05],
          seed: { scope: 'flaps', at: [[0.95, 0.05]] },
          angle: 90,
          on: [0.95, 0.05],
        },
      ],
      'c'
    );
    expect(e.summary(corner.end).spatial).toBe(true);
    const op = ready(prepareRepeat(e, repeatOf(corner, X_HALF)));
    expect(op.side).toBe('behind');
    const entry = plain(op.steps[0]!.op);
    expect(entry.kind).toBe('mountain');
    expect(entry.on![0]).toBeCloseTo(0.05, 12);
    const end = lands(e, corner.end, op).state;
    expect(offered(e, end, X_HALF)).toBe('behind');
  });

  it('T9: carries the raised corner with the wing that raises it', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [
      valley([0.9, 1], [1, 0.9], [0.97, 0.97], { on: [0.97, 0.97], angle: 90 }),
      raise(0.75, [0.8, 0.5], 90),
    ]);
    const op = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
    expect(op.steps).toHaveLength(2);
    const once = e.step(run.end, op.steps[0]!.op, op.steps[0]!.choices);
    if (once.status !== 'ok') throw new Error(JSON.stringify(once));
    const twice = e.step(once.state, op.steps[1]!.op, op.steps[1]!.choices);
    if (twice.status !== 'ok') throw new Error(JSON.stringify(twice));
    const [before, after] = [
      posesRepeatState(e.poses(once.state)),
      posesRepeatState(e.poses(twice.state)),
    ];
    expect(changedFaces(before, after)).toContain(faceHolding(after, [0.03, 0.97]));
    expect(offered(e, lands(e, run.end, op).state, X_HALF)).toBe('same');
  });

  it('T10: a fold along the axis turns the other half as far: 60° to 120°; at 90° it lands flat, re-based; along a crease it ends at 120°', async () => {
    const e = await engine();
    const sixty = fold(e, sheet(e), [raise(0.5, [0.75, 0.5], 60)]);
    expect(creaseUnitsAt(e, sixty.end, 0.5)).toBe(600_000_000);
    const op = ready(prepareRepeat(e, repeatOf(sixty, X_HALF)));
    expect(plain(op.steps[0]!.op)).toMatchObject({ kind: 'valley', angle: 60 });
    const end = lands(e, sixty.end, op).state;
    expect(creaseUnitsAt(e, end, 0.5)).toBe(1_200_000_000);
    expect(offered(e, end, X_HALF)).toBe('same');

    const ninety = fold(e, sheet(e), [raise(0.5, [0.75, 0.5], 90)]);
    // The engine asks which side lies up. Repeat answers with the side of the face it folds that the parent's
    // card camera sees once it lands (D5): the camera leans toward −x, where the half stands with its back out.
    const eye = foldDefaultEye(e.scene(ninety.end))!;
    const flat = ready(prepareRepeat(e, { ...repeatOf(ninety, X_HALF), eye }));
    const entry = plain(flat.steps[0]!.op);
    expect(entry.up).toBe('back');
    const landed = lands(e, ninety.end, flat);
    expect(landed.summary.spatial).toBeFalsy();
    expect(landed.rebase).toBeDefined();
    expect(samePose(rootMotion(e, ninety.end, landed.state), poseOfMotion(landed.rebase!))).toBe(
      true
    );
    // The camera, following the re-base, stays above the table, looking at the side sent up.
    expect(turnVector(poseOfMotion(landed.rebase!), eye)[2]).toBeGreaterThan(0.3);
    // Sent no camera, the eye straight down the view meets the folded half edge on, and reads its front.
    expect(plain(ready(prepareRepeat(e, repeatOf(ninety, X_HALF))).steps[0]!.op).up).toBe('front');

    const creased = fold(e, sheet(e), [
      {
        kind: 'precrease',
        direction: 'valley',
        line: {
          via: 'free',
          through: [
            [0.5, 0],
            [0.5, 1],
          ],
        },
        moving: [0.75, 0.5],
        seed: { scope: 'all' },
      },
      {
        kind: 'valley',
        line: { via: 'crease', at: [0.5, 0.5] },
        moving: [0.75, 0.5],
        seed: { scope: 'all' },
        angle: 60,
        on: [0.75, 0.5],
      },
    ]);
    const along = ready(prepareRepeat(e, repeatOf(creased, X_HALF, creased.end, 1, 1)));
    const crease = plain(along.steps[0]!.op);
    expect(crease).toMatchObject({ line: { via: 'crease' }, angle: 120 });
    expect(creaseUnitsAt(e, lands(e, creased.end, along).state, 0.5)).toBe(1_200_000_000);
    expect(e.step(creased.end, { ...crease, angle: 60 })).toMatchObject({
      status: 'refused',
      refusal: { code: 'invalid_turn' },
    });
  });

  it('T11: a wall stopped where its edge meets the base repeats to the same stop, with no stop fix', async () => {
    const e = await engine();
    // Walls a quarter wide, each with its outer sixteenth folded in: the edge meets the base at 180° − atan(1/3).
    const walls = fold(
      e,
      sheet(e),
      [
        raise(0.9375, [0.97, 0.5], 90),
        raise(0.0625, [0.03, 0.5], 90),
        raise(0.75, [0.85, 0.5], 90),
        raise(0.25, [0.15, 0.5], 90),
      ],
      'w'
    );
    const on: PlainFold = {
      kind: 'valley',
      line: { via: 'crease', at: [0.75, 0.5] },
      moving: [0.85, 0.5],
      seed: { scope: 'flaps', at: [[0.85, 0.5]] },
      angle: 180,
      on: [0.85, 0.5],
    };
    const refused = e.step(walls.end, on);
    if (refused.status !== 'refused') throw new Error(JSON.stringify(refused));
    expect(refused.refusal.code).toBe('fold_sweeps_through_paper');
    const fix = refused.fixes.find((f) => f.fix === 'stop_at');
    if (!fix || fix.fix !== 'stop_at' || !fix.to) throw new Error(JSON.stringify(refused.fixes));
    expect(fix.to.angle).toBeCloseTo(180 - (Math.atan(1 / 3) * 180) / Math.PI, 5);
    const stopped = fold(e, walls.end, [{ ...on, kind: fix.to.kind, angle: fix.to.angle }], 'x');
    const prepared = prepareRepeat(e, repeatOf(stopped, X_HALF));
    const op = ready(prepared);
    expect(plain(op.steps[0]!.op).angle).toBe(fix.to.angle);
    const end = lands(e, stopped.end, op).state;
    expect(offered(e, end, X_HALF)).toBe('same');
  });

  it('T12: a flat op repeated onto a 3D parent gains its face and its paper letter', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [
      valley([0.6, 1], [1, 0.6], [0.95, 0.95]),
      raise(0.5, [0.25, 0.5], 90),
    ]);
    const op = ready(prepareRepeat(e, repeatOf(run, Y_HALF, run.end, 0, 0)));
    const entry = plain(op.steps[0]!.op);
    expect(entry.kind).toBe('valley');
    expect(entry.on).toBeDefined();
    expect(entry.on![0] - entry.on![1]).toBeGreaterThan(0.6);
    expect(lands(e, run.end, op).summary.spatial).toBe(true);
  });

  it('T13: a saved 3D Repeat replays every expect; changed upstream it is stale, and its source steps rebuild it', async () => {
    const e = await engine();
    const blintz = fold(e, sheet(e), BLINTZ, 'b');
    const first = fold(e, blintz.end, [wall([0.75, 0.75], [0.9, 0.9])], 'w');
    const op = ready(prepareRepeat(e, repeatOf(first, ANTI)));
    const ops: FoldOp[] = [...BLINTZ, first.steps[0]!.op, op];
    const document = {
      formatVersion: 1 as const,
      id: 'repeat-3d',
      title: '',
      paper: { shape: { kind: 'square' as const }, startSide: 'front' as const },
      steps: ops.map((each, i) => ({ id: `n${i}`, parent: i ? `n${i - 1}` : null, op: each })),
    };
    const read = readFoldSequence(
      JSON.parse(JSON.stringify(writeFoldSequence({ document, readOnlyRaw: null })))
    );
    if (!read) throw new Error('read');
    const replay = (fresh: Engine, change: (op: FoldOp, i: number) => FoldOp) => {
      let current = sheet(fresh);
      const states = [current];
      for (const [i, node] of read.document.steps.entries()) {
        if (!node.op) throw new Error('locked step');
        const landed = fresh.step(current, change(node.op, i), node.choices);
        if (landed.status !== 'ok') return { refused: landed, states };
        current = landed.state;
        states.push(current);
      }
      return { refused: null, states };
    };
    const fresh = await engine();
    const same = replay(fresh, (each) => each);
    expect(same.refused).toBeNull();
    expect(fresh.fingerprint(same.states.at(-1)!)).toBe(op.steps.at(-1)!.expect);
    // The first wall at 80° upstream: the Repeat's parent is another state.
    const lower = (each: FoldOp, i: number): FoldOp =>
      i === BLINTZ.length ? { ...plain(each), angle: 80 } : each;
    const changed = replay(fresh, lower);
    expect(changed.refused).toMatchObject({
      status: 'refused',
      refusal: { code: 'repeat_failed', reason: 'repeat_parent_changed' },
    });
    // Update from source steps: the range re-read from the changed wall, the Repeat prepared again from its 3D parent.
    const wallAt80 = changed.states.at(-1)!;
    const rebuilt = ready(
      prepareRepeat(fresh, {
        parent: wallAt80,
        axis: ANTI,
        steps: [
          {
            id: 'w0',
            before: changed.states.at(-2)!,
            after: wallAt80,
            op: lower(first.steps[0]!.op, BLINTZ.length),
          },
        ],
        source: { first: 'w0', last: 'w0', revision: 'test' },
      })
    );
    expect(plain(rebuilt.steps[0]!.op).angle).toBe(80);
    lands(fresh, wallAt80, rebuilt);
  });

  it('T14: T1 on a sheet held by another face — the cupboard held at its left flap — repeats as it does held at its middle', async () => {
    const e = await engine();
    // Valleys at x = ¼ and x = ¾, both folded flat, imported into an empty sequence.
    const text = JSON.stringify({
      file_spec: 1.1,
      frame_classes: ['creasePattern'],
      vertices_coords: [
        [0, 0],
        [0.25, 0],
        [0.75, 0],
        [1, 0],
        [1, 1],
        [0.75, 1],
        [0.25, 1],
        [0, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 6],
        [6, 7],
        [7, 0],
        [1, 6],
        [2, 5],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'V', 'V'],
    });
    const imported = (held?: readonly [number, number]) => {
      const opened = e.io.importCp(
        { format: 'fold', text },
        { kind: 'empty', ...(held ? { held } : {}) }
      );
      if (opened.status !== 'ok') throw new Error(JSON.stringify(opened));
      const picked = e.io.importPick(
        opened.import,
        opened.components.map(() => 0)
      );
      if (picked.status !== 'ok') throw new Error(JSON.stringify(picked));
      return picked.state;
    };
    const middle = imported();
    // A spot on the left half, in the pattern's box (y down): the left flap holds still, the paper shows its other side.
    const left = imported([0.1, 0.5]);
    expect(e.fingerprint(left)).not.toBe(e.fingerprint(middle));
    const rootAt = (state: number) => {
      const read = posesRepeatState(e.poses(state));
      return toPair(polygonCentroid(read.faces[read.root!]!.ring));
    };
    expect(rootAt(middle)[0]).toBeCloseTo(0.5, 12);
    expect(rootAt(left)[0]).toBeCloseTo(0.125, 12);
    const entries = [middle, left].map((start) => {
      const run = fold(e, start, [wall([0.75, 0.5], [0.9, 0.5])]);
      const prepared = prepareRepeat(e, repeatOf(run, X_HALF));
      const op = ready(prepared);
      expect(prepared).toMatchObject({ matched: [0] });
      const end = lands(e, run.end, op).state;
      byHand(e, run.end, op);
      expect(offered(e, end, X_HALF)).toBe('same');
      return op.steps.map(({ op: each }) => each);
    });
    expect(entries[1]).toEqual(entries[0]);
    expect(plain(entries[0]![0]!)).toMatchObject({
      kind: 'valley',
      angle: 90,
      line: { via: 'crease' },
    });
  });

  it('mirrors a reverse onto an upright panel and replays its material plane', async () => {
    const e = await engine();
    const book = fold(e, sheet(e), [valley([0, 0.5], [1, 0.5], [0.5, 0.75])]);
    const run = fold(e, book.end, [
      {
        kind: 'inside-reverse',
        line: {
          via: 'free',
          through: [
            [0, 0.2],
            [0.3, 0.5],
          ],
        },
        moving: [0.05, 0.45],
        seed: { scope: 'all' },
      },
      raise(0.6, [0.9, 0.25], 90, 'valley', [0, 0.5]),
    ]);
    const repeated = ready(prepareRepeat(e, repeatOf(run, X_HALF, run.end, 0, 0)));
    expect(repeated.steps[0]?.op).toMatchObject({
      kind: 'inside-reverse',
      plane: { on: expect.any(Array) },
    });
    const end = lands(e, run.end, repeated);
    expect(e.poses(end.state)).toEqual(e.poses(byHand(e, run.end, repeated).state));
  });

  it('checks the mirrored reverse on its panel and refuses a line that spans panels', async () => {
    const e = await engine();
    const book = fold(e, sheet(e), [valley([0, 0.5], [1, 0.5], [0.5, 0.75])], 'b');
    const run = fold(e, book.end, [
      {
        kind: 'inside-reverse',
        line: {
          via: 'free',
          through: [
            [0, 0.2],
            [0.3, 0.5],
          ],
        },
        moving: [0.05, 0.45],
        seed: { scope: 'all' },
      },
      raise(0.75, [0.9, 0.25], 90, 'valley', [0, 0.5]),
    ]);
    const live = e.live();
    expect(prepareRepeat(e, repeatOf(run, X_HALF))).toMatchObject({
      status: 'blocked',
      step: 0,
      refusal: { code: 'point_off_paper' },
    });
    expect(e.live()).toBe(live);

    const corners = fold(
      e,
      sheet(e),
      [valley([0.6, 1], [1, 0.6], [0.95, 0.95]), valley([0, 0.6], [0.4, 1], [0.05, 0.95])],
      'c'
    );
    const unfolded = fold(
      e,
      corners.end,
      [
        {
          kind: 'unfold',
          crease: [0.8, 0.8],
          direction: 'valley',
          seed: { scope: 'flaps', at: [[0.95, 0.95]] },
        },
        valley([0, 0.2], [1, 0.2], [0.5, 0.1], { on: [0.5, 0.1], angle: 90 }),
      ],
      'u'
    );
    expect(prepareRepeat(e, repeatOf(unfolded, X_HALF, unfolded.end, 0, 0))).toMatchObject({
      status: 'blocked',
      step: 0,
      refusal: { code: 'placed_parent', op: 'unfold' },
    });
  });

  it.each([
    ['X2: the mirror sweeps through the wing it mirrors', 0.6, [0.9, 0.5] as const, null],
    ['X4: past flat on the axis, stopped at a 45° turn', 0.5, [0.75, 0.5] as const, 450_000_000],
  ] as const)('%s', async (_, c, p, turn) => {
    const e = await engine();
    const run = fold(e, sheet(e), [raise(c, p, 135)]);
    const prepared = prepareRepeat(e, repeatOf(run, X_HALF));
    expect(prepared).toMatchObject({
      status: 'blocked',
      step: 0,
      refusal: { code: 'fold_sweeps_through_paper' },
    });
    expect(prepared).not.toHaveProperty('fixes');
    if (turn !== null && prepared.status === 'blocked') {
      const at = (prepared.refusal as { turn?: number } | undefined)?.turn;
      expect(Math.abs(at! - turn)).toBeLessThanOrEqual(2);
    }
  });

  it('X3: no axis is offered where the letters would flip', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [
      raise(0.75, [0.9, 0.5], 90),
      raise(0.25, [0.1, 0.5], 90, 'mountain'),
    ]);
    expect(offered(e, run.end, X_HALF)).toBeNull();
  });

  it('reads sides against the mirror: a kite flap repeated over the other kite flap, read through the poses, is in order', async () => {
    // The other flap lands over the first, which shows its back where the mirror of the paper the source landed
    // on shows its front: the seen order is kept, so the side, read on the first flap's front, is reversed. The
    // flat range read through its poses, as the harness's shadow reads it, answers as its scene does.
    const e = await engine();
    const kite = fold(e, sheet(e), [valley([0, 0], [1, Math.SQRT2 - 1], [0.9, 0.05])]);
    const scene = ready(prepareRepeat(e, repeatOf(kite, Y_HALF)));
    const poses = ready(prepareRepeat(e, repeatOf(kite, Y_HALF), { reader: 'poses' }));
    expect(poses.steps.map(({ expect: landed }) => landed)).toEqual(
      scene.steps.map(({ expect: landed }) => landed)
    );
  });

  it('names a face to read a fold along a crease on the axis in, where it gains an angle its source had none of', async () => {
    // Folded along the diagonal crease and opened again, as its viewer saw it: no `on`; then a corner. Read
    // through the poses, the first step's mirror ends at the crease's angle in the parent plus the source's turn
    // (R9), and an angle is read in the plane of a face: the one beside the crease that turns. With none, the
    // engine takes the op as bad input, which answers no preparation.
    const e = await engine();
    const creased = fold(e, sheet(e), [
      {
        kind: 'precrease',
        direction: 'valley',
        line: {
          via: 'free',
          through: [
            [0, 0],
            [1, 1],
          ],
        },
        moving: [0.9, 0.1],
        seed: { scope: 'all' },
      },
    ]);
    const run = fold(e, creased.end, [
      {
        kind: 'valley',
        line: { via: 'crease', at: [0.3, 0.3] },
        moving: [0.9, 0.1],
        seed: { scope: 'all' },
      },
      {
        kind: 'unfold',
        crease: [0.3, 0.3],
        direction: 'valley',
        seed: { scope: 'flaps', at: [[0.9, 0.1]] },
      },
      valley([0.5, 0], [1, 0.5], [0.95, 0.05]),
    ]);
    const scene = ready(prepareRepeat(e, repeatOf(run, DIAG)));
    const poses = ready(prepareRepeat(e, repeatOf(run, DIAG), { reader: 'poses' }));
    expect(poses.steps[0]!.op).toMatchObject({
      kind: 'valley',
      angle: 180,
      on: [expect.closeTo(1 / 3), expect.closeTo(2 / 3)],
    });
    expect(poses.steps.map(({ expect: landed }) => landed)).toEqual(
      scene.steps.map(({ expect: landed }) => landed)
    );
    lands(e, run.end, poses);
  });

  it('X6: a Repeat inside the range is unsupported', async () => {
    const e = await engine();
    const run = fold(e, sheet(e), [raise(0.75, [0.9, 0.5], 90)]);
    const op = ready(prepareRepeat(e, repeatOf(run, X_HALF)));
    const repeated = lands(e, run.end, op);
    const steps: RepeatSourceStep[] = [
      ...run.steps,
      { id: 'r', before: run.end, after: repeated.state, op },
    ];
    expect(
      prepareRepeat(e, {
        parent: repeated.state,
        axis: Y_HALF,
        steps,
        source: { first: 's0', last: 'r', revision: 'test' },
      })
    ).toMatchObject({
      status: 'blocked',
      code: 'repeat_unsupported',
    });
  });
});

// Deep stacks (Validation 6): a grid of precreases folded in half, so every
// face lies on another, then its right end raised to stand. Not a check of
// the answers, which the cases above hold; of the 5 s budget on a 3D range.
const TIMING = process.env.REPEAT_3D_TIMING === '1';
describe.skipIf(!TIMING)('Repeat on deep 3D stacks (opt-in: REPEAT_3D_TIMING=1)', () => {
  it.each([
    [7, 15],
    [15, 15],
  ] as const)(
    'a %i × %i grid of precreases, folded in half and raised: prepared within 5 s or too long',
    { timeout: 120_000 },
    async (h, v) => {
      const e = await engine();
      const lines: FoldOp[] = [
        ...Array.from({ length: h }, (_, k): FoldOp => {
          const y = (k + 1) / (h + 1);
          return {
            kind: 'precrease',
            direction: 'valley',
            line: {
              via: 'free',
              through: [
                [0, y],
                [1, y],
              ],
            },
            moving: [0.5, y / 2],
            seed: { scope: 'all' },
          };
        }),
        ...Array.from({ length: v }, (_, k): FoldOp => {
          const x = (k + 1) / (v + 1);
          return {
            kind: 'precrease',
            direction: 'valley',
            line: {
              via: 'free',
              through: [
                [x, 0],
                [x, 1],
              ],
            },
            moving: [x / 2, 0.5],
            seed: { scope: 'all' },
          };
        }),
        valley([0, 0.5], [1, 0.5], [0.5, 0.9]),
      ];
      const base = fold(e, sheet(e), lines, 'g');
      const faces = e.summary(base.end).faces;
      // Its face read off every precrease: x = 0.9 and y = 0.22 lie on none of them.
      const run = fold(e, base.end, [raise(0.75, [0.9, 0.22], 90, 'valley', [0, 0.5])]);
      const t = performance.now();
      const prepared = prepareRepeat(e, repeatOf(run, X_HALF));
      const ms = performance.now() - t;
      console.log(
        `REPEAT 3D DEEP ${h}x${v} (${faces} faces): ${ms.toFixed(0)} ms → ${prepared.status}${prepared.status === 'blocked' ? ` ${prepared.code}` : ''}`
      );
      if (prepared.status === 'blocked' && prepared.code === 'repeat_limit') return;
      expect(prepared.status).toBe('ready');
      expect(ms).toBeLessThan(5000);
    }
  );
});
