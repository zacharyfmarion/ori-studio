import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { SQUARE_PAPER } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import type { FoldActionGeometry, FoldScene } from '../../fold/engine/foldEngineWire';
import {
  withFlatScenes,
  type FlatFoldEngineCalls,
} from '../../fold/engine/foldFlatScenes.fixtures';
import {
  createOverlayProjector,
  pathArrowBack,
  pathArrowFromTail,
  pathArrowPath,
  type DiagramCubic,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { compiledAnnotation } from '../annotate/annotationPrimitives';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * Fold-and-unfold arrows drawn from the real engine's pictures of precreases
 * of the square: a corner precreased along the middle of its angle loops over
 * its tip with its own loop, its return coming back up beside it; a corner
 * precreased onto a crease already made turns 1.5 mm short of that crease; two
 * precreases mirrored across the diagonal, which would share the corner they
 * move, run each in its own half; and a point precreased onto another, both
 * circled, starts on its circle and stays there. Skipped when the bridge has
 * not been built.
 */
const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = existsSync(WASM);

async function engine(): Promise<FlatFoldEngineCalls> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return withFlatScenes(createFoldEngineCalls(new wasm.FoldEngine()));
}

function landed<T extends { status: string }>(outcome: T): Extract<T, { status: 'ok' }> {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome as Extract<T, { status: 'ok' }>;
}

type Pair = readonly [number, number];

const mm = mmInPictureUnits;
/** How far a plain arc's tail is set in from a corner or an edge. */
const SET_IN = mm(3);
/** Where a picture of the flat unit square, front up and unturned, draws a sheet point: y down. */
const onSquare = (x: number, y: number): [number, number] => [x, 1 - y];
const apart = (a: Pair, b: Pair) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const minus = (a: Pair, b: Pair): Pair => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Pair, b: Pair) => a[0] * b[0] + a[1] * b[1];

/**
 * That a fold-and-unfold arrow's tail, set in at `setIn`, went on in along
 * the arrow, toward its head, as its return's head keeps clear of the lines
 * beside it: by whole 0.25 mm steps, 4 mm at most.
 */
function expectWentOnIn(arrow: { from: Pair; to: Pair }, setIn: Pair) {
  const chord = minus(arrow.to, setIn);
  const length = Math.hypot(...chord);
  const went = minus(arrow.from, setIn);
  const along = dot(went, chord) / length;
  expect(Math.abs(went[0] * chord[1] - went[1] * chord[0]) / length).toBeLessThan(1e-9);
  expect(along).toBeGreaterThan(0);
  expect(along).toBeLessThanOrEqual(mm(4) + 1e-9);
  expect(Math.abs(along / mm(0.25) - Math.round(along / mm(0.25)))).toBeLessThan(1e-6);
}

/** A valley precrease along the line through `through`, the paper at `moving` folding and unfolding. */
const precrease = (through: readonly [Pair, Pair], moving: Pair): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'free', through: [[...through[0]], [...through[1]]] },
  moving: [...moving],
  seed: { scope: 'all' },
});

/** A valley precrease of one sheet point onto another, both of which its picture circles. */
const precreaseOnto = (from: Pair, to: Pair): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'axiom',
    axiom: 2,
    inputs: [
      { kind: 'point', at: [...from] },
      { kind: 'point', at: [...to] },
    ],
  },
  seed: { scope: 'all' },
});

/** A valley precrease that brings one edge of the sheet to another, which its picture circles no points for. */
const precreaseEdges = (from: readonly [Pair, Pair], to: readonly [Pair, Pair]): FoldOp => {
  const edge = ([a, b]: readonly [Pair, Pair]) => ({ kind: 'edge', a: [...a], b: [...b] }) as const;
  return {
    kind: 'precrease',
    direction: 'valley',
    line: { via: 'axiom', axiom: 3, inputs: [edge(from), edge(to)] },
    seed: { scope: 'all' },
  };
};

/** `op` folded from `state`, along the first line its axiom gives where it has one, placed as the Diagram places it. */
function folded(calls: FlatFoldEngineCalls, state: number, op: FoldOp) {
  const parent = calls.scene(state);
  const [root] =
    op.kind === 'precrease' && op.line.via === 'axiom'
      ? landed(calls.axiomCandidates(state, op.line)).candidates
      : [];
  const child = landed(calls.step(state, op, root && { root: root.line }));
  const action = landed(calls.stepAction(child.state)).action as FoldActionGeometry;
  const scene = calls.scene(child.state);
  return {
    state: child.state,
    child: scene,
    summary: child.summary,
    placed: foldStepAction(action, { op, parent, child: scene }),
  };
}

/** The marks of a run of folds drawn as one step, on the picture of the state before the first. */
function marksOf(shown: FoldScene, steps: readonly ReturnType<typeof folded>[]) {
  const last = steps[steps.length - 1]!;
  const [first, ...rest] = steps.map((step) => step.placed);
  return foldStepPicture(
    {
      shown,
      own: { scene: last.child, step: last.summary.step, sheet: last.summary.sheet },
      moment: 'before',
      action: first!,
      merged: rest,
    },
    FOLD_PULL_RENDER
  ).marks;
}

/** The fold-and-unfold arrows among {@link marksOf}. */
const unfoldArrowsOf = (shown: FoldScene, steps: readonly ReturnType<typeof folded>[]) =>
  marksOf(shown, steps).filter((mark) => mark.kind === 'fold-unfold-arrow');

/** A cubic's points, `count` steps along it. */
function cubicPoints([a, b, c, d]: DiagramCubic, count = 32): Pair[] {
  return Array.from({ length: count + 1 }, (_, k) => {
    const t = k / count;
    const [p, q, r, s] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
    return [
      p * a[0] + q * b[0] + r * c[0] + s * d[0],
      p * a[1] + q * b[1] + r * c[1] + s * d[1],
    ] as const;
  });
}

/** Whether two segments cross, each strictly between its ends. */
function segmentsCross(a: Pair, b: Pair, c: Pair, d: Pair): boolean {
  const turn = (p: Pair, q: Pair, r: Pair) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

/** The corner at (1, 0) of the square folded onto (0.7, 0.5): the line that does it, through two edges. */
const CORNER_ONTO_THE_MIDDLE_LINE: readonly [Pair, Pair] = [
  [1.3 / 3, 0],
  [1, 0.34],
];

describe.skipIf(!available)('fold-and-unfold arrows, from the real engine', () => {
  it('loops a corner precreased along the middle of its angle over its tip, its return back up beside the loop', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const arrows = unfoldArrowsOf(calls.scene(sheet), [
      folded(
        calls,
        sheet,
        precrease(
          [
            [0.6, 0],
            [1, 0.4],
          ],
          [0.95, 0.05]
        )
      ),
    ]);
    expect(arrows).toHaveLength(1);
    const [arrow] = arrows;
    // Hooked with its kind's own loop over the tip (round 7): from the corner itself to where the fold lands it.
    expect(arrow!.hook).toBe(true);
    expect(apart(arrow!.from, onSquare(1, 0))).toBeLessThan(1e-6);
    expect(apart(arrow!.to, onSquare(0.6, 0.4))).toBeLessThan(1e-6);

    // Drawn as a page draws it, in the picture's units at its ink: its line starts at the corner itself.
    const compiled = compiledAnnotation(arrow!);
    if (compiled?.kind !== 'mark' || compiled.primitive.kind !== 'path-arrow')
      throw new Error(`not a path arrow: ${JSON.stringify(compiled)}`);
    const primitive = compiled.primitive;
    expect(primitive.hook?.look).toBe('unfold');
    expect(pathArrowFromTail(primitive)).toBe(true);
    const project = createOverlayProjector({ origin: [0, 0], ex: [1, 0], ey: [0, -1] }, INK_UNITS);
    const loop = pathArrowPath(primitive, project);
    const [back] = pathArrowBack(primitive, project) ?? [];
    if (!back) throw new Error('no return');
    const [tail, head] = [primitive.hook!.from, primitive.hook!.to];
    expect(apart(loop[0]![0], tail)).toBeLessThan(1e-9);
    expect(apart(loop[loop.length - 1]![3], head)).toBeLessThan(1e-9);
    // Its return starts where the loop turns, at the head.
    expect(apart(back[0], head)).toBeLessThan(1e-9);

    // The loop's frame: along the arrow from its tail, and out to the side its loop curls to.
    const length = apart(head, tail);
    const along: Pair = [(head[0] - tail[0]) / length, (head[1] - tail[1]) / length];
    const loopPoints = loop.flatMap((cubic) => cubicPoints(cubic));
    const firstQuarter = loopPoints.filter((p) => dot(minus(p, tail), along) <= length / 4);
    const left: Pair = [-along[1], along[0]];
    const widest = firstQuarter.reduce((most, p) =>
      Math.abs(dot(minus(p, tail), left)) > Math.abs(dot(minus(most, tail), left)) ? p : most
    );
    const out: Pair = dot(minus(widest, tail), left) > 0 ? left : [-left[0], -left[1]];
    // Its head's tip ends beside the tail, 5.6 mm out on the loop's side and 1.8 mm back past it, as diagrams end it
    // (round 7) — the arrow is longer than 13 mm — and no stretch of it comes back round farther than that.
    expect(length).toBeGreaterThan(mm(13));
    const end = minus(back[3], tail);
    expect(dot(end, out)).toBeCloseTo(mm(5.6), 9);
    expect(dot(end, along)).toBeCloseTo(-mm(1.8), 9);
    const returnPoints = cubicPoints(back, 64);
    for (const p of returnPoints)
      expect(dot(minus(p, tail), along)).toBeGreaterThan(-mm(1.8) - 1e-9);
    // Bowed out away from the arrow 0.11 of its chord, its head coming in pointing back along the arrow.
    const chord = minus(back[3], back[0]);
    const span = Math.hypot(...chord);
    const away: Pair = [chord[1] / span, -chord[0] / span];
    const outward: Pair = dot(away, out) > 0 ? away : [-away[0], -away[1]];
    const bow = Math.max(...returnPoints.map((p) => dot(minus(p, back[0]), outward)));
    expect(bow / span).toBeCloseTo(0.11, 2);
    const arrives = minus(back[3], back[2]);
    expect(dot(arrives, along) / Math.hypot(...arrives)).toBeLessThan(
      -Math.cos((20 * Math.PI) / 180)
    );
    // On the loop's outer side all the way, and never back over the loop.
    for (const p of returnPoints.slice(1)) expect(dot(minus(p, tail), out)).toBeGreaterThan(0);
    for (const [i, p] of returnPoints.slice(1).entries()) {
      for (const [j, q] of loopPoints.slice(1).entries())
        expect(segmentsCross(returnPoints[i]!, p, loopPoints[j]!, q)).toBe(false);
    }
  });

  it('turns a corner precreased onto a crease already made 1.5 mm short of that crease, on its own side', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // On the bare sheet, where no line is drawn there, it turns on the point the corner lands on.
    const [bare] = unfoldArrowsOf(calls.scene(sheet), [
      folded(calls, sheet, precrease(CORNER_ONTO_THE_MIDDLE_LINE, [0.95, 0.05])),
    ]);
    expect(bare!.hook).toBeUndefined();
    expect(apart(bare!.to, onSquare(0.7, 0.5))).toBeLessThan(1e-6);

    // The sheet's middle precreased first: the corner lands on that crease, and the arrow turns short of it, on the
    // side its tail is on.
    const middle = folded(
      calls,
      sheet,
      precrease(
        [
          [0, 0.5],
          [1, 0.5],
        ],
        [0.5, 0.1]
      )
    );
    const [arrow] = unfoldArrowsOf(middle.child, [
      folded(calls, middle.state, precrease(CORNER_ONTO_THE_MIDDLE_LINE, [0.95, 0.05])),
    ]);
    expect(arrow!.hook).toBeUndefined();
    // A plain arc, running more than 10° off the middle of the corner's angle: its tail set in 3 mm along that middle,
    // then on in along the arrow, where its return's head, beside the tail, would lie on the corner's edges.
    const setIn = SET_IN * Math.SQRT1_2;
    expectWentOnIn(arrow!, onSquare(1 - setIn, setIn));
    expect(apart(arrow!.to, onSquare(0.7, 0.5 - mm(1.5)))).toBeLessThan(1e-6);
  });

  /** Precreases of the bare sheet drawn as one step: its circles and its arrows, in the order made. */
  const drawnAsOneStep = async (ops: readonly FoldOp[]) => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    let state = sheet;
    const marks = marksOf(
      calls.scene(sheet),
      ops.map((op) => {
        const step = folded(calls, state, op);
        state = step.state;
        return step;
      })
    );
    const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
    const arrows = marks.filter((mark) => mark.kind === 'fold-unfold-arrow');
    expect(arrows).toHaveLength(ops.length);
    return { circles, arrows };
  };

  /** How far each arrow of points precreased onto points starts and turns from its own two circles. */
  const offItsCircles = async (pairs: readonly (readonly [Pair, Pair])[]) => {
    const { circles, arrows } = await drawnAsOneStep(
      pairs.map(([from, to]) => precreaseOnto(from, to))
    );
    expect(circles).toHaveLength(2 * pairs.length);
    return arrows.map((arrow, k) => ({
      tail: apart(arrow.from, circles[2 * k]!),
      turn: apart(arrow.to, circles[2 * k + 1]!),
    }));
  };

  it('starts a point’s arrow on its circle where it is precreased onto another point, wherever its return’s head then lies', async () => {
    // Both bottom corners onto the middle, then each onto the corner across from it. Bowed over the paper from a
    // corner, a return comes back outside its edge, its head beside the corner.
    const toTheMiddle = await offItsCircles([
      [
        [0, 0],
        [0.5, 0.5],
      ],
      [
        [1, 0],
        [0.5, 0.5],
      ],
    ]);
    const acrossTheSquare = await offItsCircles([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ]);
    // The middles of the top and bottom edges onto the middle. Level with a point on an edge, a return's head would be
    // on the edge: the tail is a little way in, inside the circle, which the stroke starts on still.
    const fromTheEdges = await offItsCircles([
      [
        [0.5, 0],
        [0.5, 0.5],
      ],
      [
        [0.5, 1],
        [0.5, 0.5],
      ],
    ]);
    for (const { tail } of [...toTheMiddle, ...acrossTheSquare]) expect(tail).toBeLessThan(1e-9);
    for (const { tail } of fromTheEdges) {
      expect(tail).toBeGreaterThan(mm(0.5));
      expect(tail).toBeLessThan(mm(1));
    }
    for (const { turn } of acrossTheSquare) expect(turn).toBeLessThan(1e-9);
    // Two that turn on one point stop short of it, within its circle, so they do not meet.
    for (const { turn } of [...toTheMiddle, ...fromTheEdges]) expect(turn).toBeLessThan(mm(1));
  });

  it('keeps two arrows on the points they were precreased by where those are no mirror images', async () => {
    // The square's diagonals, one creased by its corners and one by points short of them; then its middle lines, one
    // point the corner the other lands on.
    const diagonals = await offItsCircles([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [0.75, 0],
        [0, 0.75],
      ],
    ]);
    const middles = await offItsCircles([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 0],
        [1, 1],
      ],
    ]);
    for (const { tail, turn } of [...diagonals, ...middles]) {
      expect(tail).toBeLessThan(1e-9);
      expect(turn).toBeLessThan(1e-9);
    }
  });

  it('draws an arrow with no circles as the mirror image of one that starts on its circle, not the other way about', async () => {
    // In either of the square's middle lines: the diagonals mirror each other in both.
    const mirrors = [([x, y]: Pair): Pair => [1 - x, y], ([x, y]: Pair): Pair => [x, 1 - y]];
    const cases: readonly { byPoints: readonly [Pair, Pair]; other: FoldOp }[] = [
      // The diagonals, one by its corners and one by bringing the bottom edge to the left edge: from the edges'
      // middles, a shorter arrow.
      {
        byPoints: [
          [0, 0],
          [1, 1],
        ],
        other: precreaseEdges(
          [
            [0, 0],
            [1, 0],
          ],
          [
            [0, 0],
            [0, 1],
          ]
        ),
      },
      // The bottom corners to the middle, one by a line through two edges: a loop from its corner.
      {
        byPoints: [
          [0, 0],
          [0.5, 0.5],
        ],
        other: precrease(
          [
            [0.5, 0],
            [1, 0.5],
          ],
          [0.95, 0.05]
        ),
      },
    ];
    for (const { byPoints, other } of cases) {
      const { circles, arrows } = await drawnAsOneStep([precreaseOnto(...byPoints), other]);
      const [own, copy] = arrows;
      expect(apart(own!.from, circles[0]!)).toBeLessThan(1e-9);
      expect(apart(own!.to, circles[1]!)).toBeLessThan(mm(1));
      expect(own!.hook).toBeUndefined();
      const mirrored = mirrors.map((image) =>
        Math.max(apart(image(copy!.from), own!.from), apart(image(copy!.to), own!.to))
      );
      expect(Math.min(...mirrored)).toBeLessThan(1e-9);
      expect(copy!.bend).toBeCloseTo(-own!.bend!, 12);
      expect(copy!.hook).toBeUndefined();
    }
  });

  it('runs two precreases mirrored across the diagonal, which would share the corner they move, each in its own half', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The bottom-left corner precreased along two lines that are each other's mirror image in the diagonal.
    const first = folded(
      calls,
      sheet,
      precrease(
        [
          [0.6, 0],
          [0, 0.3],
        ],
        [0.05, 0.05]
      )
    );
    const second = folded(
      calls,
      first.state,
      precrease(
        [
          [0, 0.6],
          [0.3, 0],
        ],
        [0.05, 0.05]
      )
    );

    // Alone, one runs from the corner it moves, set in along the middle of its angle and on in along the arrow as its
    // return's head keeps clear of the corner's edges, to where the fold lands it.
    const [alone] = unfoldArrowsOf(calls.scene(sheet), [first]);
    const setIn = SET_IN * Math.SQRT1_2;
    expectWentOnIn(alone!, onSquare(setIn, setIn));
    expect(apart(alone!.to, onSquare(0.24, 0.48))).toBeLessThan(1e-6);

    // Together, each runs in its own half of the diagonal: from the edge of its own flap, set in 3 mm square from
    // it, across its own line, its tail and head both 1.5 mm or more clear of the diagonal.
    const arrows = unfoldArrowsOf(calls.scene(sheet), [first, second]);
    expect(arrows).toHaveLength(2);
    const [below, above] = arrows;
    // Across the diagonal, as a picture y down draws it: a point's way off it, toward its lower-right half.
    const offTheDiagonal = ([x, y]: Pair) => (x + y - 1) / Math.SQRT2;
    for (const end of [below!.from, below!.to])
      expect(offTheDiagonal(end)).toBeGreaterThanOrEqual(mm(1.5) - 1e-9);
    for (const end of [above!.from, above!.to])
      expect(-offTheDiagonal(end)).toBeGreaterThanOrEqual(mm(1.5) - 1e-9);
    expect(below!.from[1]).toBeCloseTo(onSquare(0, SET_IN)[1], 9);
    expect(above!.from[0]).toBeCloseTo(SET_IN, 9);
    // Each across its own line.
    const sideOf = (line: readonly [Pair, Pair], [x, y]: Pair) => {
      const [[ax, ay], [bx, by]] = line.map(([u, v]) => onSquare(u, v));
      return Math.sign((bx! - ax!) * (y - ay!) - (by! - ay!) * (x - ax!));
    };
    const [firstLine, secondLine]: (readonly [Pair, Pair])[] = [
      [
        [0.6, 0],
        [0, 0.3],
      ],
      [
        [0, 0.6],
        [0.3, 0],
      ],
    ];
    expect(sideOf(firstLine!, below!.from)).toBe(-sideOf(firstLine!, below!.to));
    expect(sideOf(secondLine!, above!.from)).toBe(-sideOf(secondLine!, above!.to));
    // The two are mirror images to within a hundredth of the picture, as a mirrored pair is read.
    const mirrored = ([x, y]: Pair): Pair => [1 - y, 1 - x];
    expect(apart(mirrored(below!.from), above!.from)).toBeLessThan(0.01);
    expect(apart(mirrored(below!.to), above!.to)).toBeLessThan(0.01);
    expect(Math.sign(below!.bend!)).toBe(-Math.sign(above!.bend!));
  });
});
