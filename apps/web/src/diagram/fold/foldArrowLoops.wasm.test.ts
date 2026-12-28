import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldOp, FoldPointRef, FoldSeed } from '../../fold/document/foldSequenceDocument';
import { SQUARE_PAPER } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import type { FoldActionGeometry, FoldScene } from '../../fold/engine/foldEngineWire';
import {
  withFlatScenes,
  type FlatFoldEngineCalls,
} from '../../fold/engine/foldFlatScenes.fixtures';
import { mmInPictureUnits } from '../annotate/canvasInk';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * Which valley arrows loop, and where a plain arc's ends go
 * (`foldArrowLooks.ts`, rule 1), drawn from the real engine's pictures of
 * folds of the square: a corner folded in along the middle of its angle loops
 * from the corner; folded off it, or the model folded in half, the arrow is a
 * plain arc whose ends are set in from the corners it runs between; and four
 * flaps whose tips meet at the middle, folded back out, run each from that
 * point, set in along its own flap, a pinwheel. Skipped when the bridge has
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

const pt = (x: number, y: number): FoldPointRef => ({ kind: 'point', at: [x, y] });

/** How far a plain arc's ends are set in from a corner or an edge. */
const SET_IN = mmInPictureUnits(3);

/** Where a picture of the flat unit square, front up and unturned, draws a sheet point: y down. */
const onSquare = (x: number, y: number): [number, number] => [x, 1 - y];
const apart = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A valley fold along the line through `through`, the paper at `moving` turning, every layer or as `seed` says. */
const valley = (
  through: [[number, number], [number, number]],
  moving: [number, number],
  seed: FoldSeed = { scope: 'all' }
) => ({ kind: 'valley', line: { via: 'free', through }, moving, seed }) satisfies FoldOp;

/** `op` folded from `state`, placed as the Diagram places it. */
function folded(calls: FlatFoldEngineCalls, state: number, op: FoldOp) {
  const parent = calls.scene(state);
  const child = landed(calls.step(state, op));
  const action = landed(calls.stepAction(child.state)).action as FoldActionGeometry;
  const scene = calls.scene(child.state);
  return {
    state: child.state,
    child: scene,
    summary: child.summary,
    placed: foldStepAction(action, { op, parent, child: scene }),
  };
}

/** The valley arrows of a run of folds drawn as one step, on the picture of the state before the first. */
function arrowsOf(shown: FoldScene, steps: readonly ReturnType<typeof folded>[]) {
  const last = steps[steps.length - 1]!;
  const [first, ...rest] = steps.map((step) => step.placed);
  const { marks } = foldStepPicture(
    {
      shown,
      own: { scene: last.child, step: last.summary.step, sheet: last.summary.sheet },
      moment: 'before',
      action: first!,
      merged: rest,
    },
    FOLD_PULL_RENDER
  );
  return marks.filter((mark) => mark.kind === 'valley-arrow');
}

/** The square with its four corners folded to its middle, one after another: a smaller square, on its point. */
function cornersToTheMiddle(calls: FlatFoldEngineCalls): number {
  let state = landed(calls.sheet(SQUARE_PAPER)).state;
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const) {
    const op = {
      kind: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(x, y), pt(0.5, 0.5)] },
      seed: { scope: 'all' },
    } satisfies FoldOp;
    // Axiom 2 has the one line: the perpendicular bisector of the corner and the middle.
    const [root] = landed(calls.axiomCandidates(state, op.line)).candidates;
    state = landed(calls.step(state, op, { root: root!.line })).state;
  }
  return state;
}

describe.skipIf(!available)('which valley arrows loop, from the real engine', () => {
  it('loops a corner of the square folded in along the middle of its angle, from the corner', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const [arrow] = arrowsOf(calls.scene(sheet), [
      folded(
        calls,
        sheet,
        valley(
          [
            [0.6, 0],
            [1, 0.4],
          ],
          [0.95, 0.05]
        )
      ),
    ]);
    expect(arrow!.hook).toBe(true);
    // A loop keeps its tail on the tip, and runs to where the fold lands it.
    expect(apart(arrow!.from, onSquare(1, 0))).toBeLessThan(1e-6);
    expect(apart(arrow!.to, onSquare(0.6, 0.4))).toBeLessThan(1e-6);
  });

  it('draws the corner folded off the middle of its angle as a plain arc, its tail set in along that middle', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The corner swung up across the bottom edge, 18° off the middle of its angle.
    const [arrow] = arrowsOf(calls.scene(sheet), [
      folded(
        calls,
        sheet,
        valley(
          [
            [0.6, 0],
            [1, 0.2],
          ],
          [0.95, 0.05]
        )
      ),
    ]);
    expect(arrow!.hook).toBeUndefined();
    const along = SET_IN * Math.SQRT1_2;
    expect(apart(arrow!.from, onSquare(1 - along, along))).toBeLessThan(1e-6);
    // Its head lands inside the paper: left where it lands.
    expect(apart(arrow!.to, onSquare(0.84, 0.32))).toBeLessThan(1e-6);
  });

  it('draws the model folded in half as a plain arc, its ends set in, and loops the same tip folded in a little', async () => {
    const calls = await engine();
    const state = cornersToTheMiddle(calls);
    const shown = calls.scene(state);
    // Its right point onto its left one: the half that moves half the paper the picture draws.
    const [half] = arrowsOf(shown, [
      folded(
        calls,
        state,
        valley(
          [
            [0.5, 0],
            [0.5, 1],
          ],
          [0.9, 0.5]
        )
      ),
    ]);
    expect(half!.hook).toBeUndefined();
    // 3 mm in from the point along the middle of its angle, and 3 mm short of the point it lands on — but those
    // lie on the crease the two points share, which a plain arc never runs along: both ends 1.5 mm off it, to the
    // side the arc bows. Its head, then, 1.5 mm clear of the edges that meet at the point it lands on; its tail on
    // along the middle of its point, in 0.1 mm steps, till it is as clear of the point's edges (round 6): 0.7 mm.
    const offTheCrease = 0.5 - mmInPictureUnits(1.5);
    const onTillClear = mmInPictureUnits(0.7);
    expect(apart(half!.from, onSquare(1 - SET_IN - onTillClear, offTheCrease))).toBeLessThan(1e-6);
    expect(half!.to[1]).toBeCloseTo(onSquare(0, offTheCrease)[1], 6);
    expect(half!.to[0]).toBeGreaterThan(SET_IN);
    expect(half!.to[0]).toBeLessThan(SET_IN + mmInPictureUnits(2.5));
    // The same point folded in to the middle: an eighth of the paper. (A free line runs through two sheet points,
    // read where the folded paper carries them: these two lie on the layer under the flaps, which has not moved.)
    const [tip] = arrowsOf(shown, [
      folded(
        calls,
        state,
        valley(
          [
            [0.75, 0.3],
            [0.75, 0.7],
          ],
          [0.9, 0.5]
        )
      ),
    ]);
    expect(tip!.hook).toBe(true);
    expect(apart(tip!.from, onSquare(1, 0.5))).toBeLessThan(1e-6);
  });

  it('runs four flaps whose tips meet at the middle, folded back out, each from that point, set in along its own flap: a pinwheel of plain arcs', async () => {
    const calls = await engine();
    let state = cornersToTheMiddle(calls);
    const shown = calls.scene(state);
    // Each flap's tip folded out to the middle of its folded edge, the flap alone: from the corner each came from,
    // the way out along its middle, `out`.
    const outs = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const;
    const steps = outs.map(([u, v]) => {
      // The line across the flap a quarter of the way out from the middle, square to the way out.
      const across = (k: number): [number, number] => [
        0.5 + 0.25 * (u * 0.5 + k * -v * 0.5),
        0.5 + 0.25 * (v * 0.5 + k * u * 0.5),
      ];
      const inside: [number, number] = [0.5 + u * 0.06, 0.5 + v * 0.06];
      const step = folded(
        calls,
        state,
        valley([across(-1), across(1)], inside, { scope: 'depth', at: inside, layers: 1 })
      );
      state = step.state;
      return step;
    });
    const arrows = arrowsOf(shown, steps);
    expect(arrows).toHaveLength(4);
    for (const [k, arrow] of arrows.entries()) {
      const [u, v] = outs[k]!;
      // A tail buried in paper never loops.
      expect(arrow.hook).toBeUndefined();
      // From the middle, 3 mm out along its own flap's middle: the tails stand apart.
      const along = SET_IN * Math.SQRT1_2;
      expect(apart(arrow.from, onSquare(0.5 + u * along, 0.5 + v * along))).toBeLessThan(1e-6);
      // To where its fold lands the tip, out at the middle of the flap's folded edge — an edge of the paper the
      // picture draws, so stopped 3 mm short of it, along the arrow.
      const lands = onSquare(0.5 + u * 0.25, 0.5 + v * 0.25);
      expect(apart(arrow.to, lands)).toBeCloseTo(SET_IN, 6);
      expect(apart(arrow.from, arrow.to) + SET_IN).toBeCloseTo(apart(arrow.from, lands), 6);
    }
    // All four bowed the same way round: the turn they make.
    expect(new Set(arrows.map((arrow) => Math.sign(arrow.bend!))).size).toBe(1);
  });
});
