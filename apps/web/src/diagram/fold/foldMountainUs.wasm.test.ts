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
import { arrowPolyline } from '../annotate/annotationHit';
import { CANVAS_SIZES, underPaper } from '../annotate/markUnder';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepAction } from './foldStepMarkPlan';
import { foldStepPicture, pictureLayers } from './foldStepPicture';

/**
 * Mountain folds' Us drawn from the real engine's pictures of folds of the
 * square (`foldArrowLooks.ts`, rule 4): a U's head tucks under the edge it
 * goes round, never under a flap beside it; and the corner that travels farthest, where no U stands on
 * it, is looped over only where it lands clear of the paper that stays — on
 * that paper's outline, as folding in half lands it, the arrow keeps the U
 * round its edge. Skipped when the bridge has not been built.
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

/** Where a picture of the unit square, front up and unturned, draws a sheet point: y down. */
const onSquare = (x: number, y: number): [number, number] => [x, 1 - y];
const apart = (a: Pair, b: Pair) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A fold along the line through `through`, the paper at `moving` turning, every layer. */
const fold = (
  kind: 'valley' | 'mountain',
  through: readonly [Pair, Pair],
  moving: Pair
): FoldOp => ({
  kind,
  line: { via: 'free', through: [[...through[0]], [...through[1]]] },
  moving: [...moving],
  seed: { scope: 'all' },
});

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

/** A step's mountain arrows, on the picture of the state before it, each with what of it is under the paper. */
function mountainArrowsOf(shown: FoldScene, step: ReturnType<typeof folded>) {
  const { captured, marks } = foldStepPicture(
    {
      shown,
      own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
      moment: 'before',
      action: step.placed,
    },
    FOLD_PULL_RENDER
  );
  const on = { layers: pictureLayers(captured, FOLD_PULL_RENDER)!, marks, ...CANVAS_SIZES };
  return marks
    .filter((mark) => mark.kind === 'mountain-arrow')
    .map((arrow) => ({ ...arrow, below: underPaper(arrow, on)! }));
}

/** Whether a point lies inside a ring, by the even-odd rule. */
function inside([x, y]: Pair, ring: readonly Pair[]): boolean {
  let within = false;
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k, k += 1) {
    const [ax, ay] = ring[k]!;
    const [bx, by] = ring[j]!;
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) within = !within;
  }
  return within;
}

/** How far along itself an arrow round the square's right edge comes back over that edge, as a share of it. */
function shareToEdge(arrow: Parameters<typeof arrowPolyline>[0]): number {
  const line = arrowPolyline(arrow);
  let [walked, over] = [0, 0];
  for (const [i, b] of line.slice(1).entries()) {
    const a = line[i]!;
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (a[0] > 1 && b[0] <= 1) over = walked + (run * (a[0] - 1)) / (a[0] - b[0]);
    walked += run;
  }
  return over / walked;
}

describe.skipIf(!available)('mountain folds’ Us, from the real engine', () => {
  it('tucks a U’s head under the edge it goes round, and under no flap beside it', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // Two corners folded in, each a flap that stays: the bottom-left one small, the top-left one larger.
    const small = folded(
      calls,
      sheet,
      fold(
        'valley',
        [
          [0.25, 0],
          [0, 0.25],
        ],
        [0.05, 0.05]
      )
    );
    const large = folded(
      calls,
      small.state,
      fold(
        'valley',
        [
          [0, 0.625],
          [0.375, 1],
        ],
        [0.05, 0.95]
      )
    );
    // The right of the model folded behind: it lands behind the larger flap's paper, and nowhere near the small one.
    const behind = folded(
      calls,
      large.state,
      fold(
        'mountain',
        [
          [0.625, 0],
          [0.625, 1],
        ],
        [0.9, 0.5]
      )
    );
    const arrows = mountainArrowsOf(large.child, behind);
    expect(arrows).toHaveLength(1);
    const [u] = arrows;
    // A U round the right edge, its head out of sight from there.
    expect(u!.hook).toBe(true);
    expect(u!.under).toEqual({ to: 1, hidden: true });
    const { stretches, cover } = u!.below;
    expect(stretches).toEqual([[expect.closeTo(shareToEdge(u!), 3), 1]]);
    // Under the sheet, whose edge that is; not under the small flap or the larger one, each its own corner's paper.
    expect(cover).toHaveLength(1);
    const under = (point: Pair) => cover.some(({ ring }) => inside(point, ring));
    expect(under(onSquare(0.8, 0.5))).toBe(true);
    expect(under(onSquare(0.02, 0.5))).toBe(true);
  });

  it('keeps the U round its edge where the corner that travels farthest lands on the outline of the paper that stays, and loops over it where it lands clear', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The square folded in half along its diagonal: a triangle, its right angle at (1, 0).
    const triangle = folded(
      calls,
      sheet,
      fold(
        'valley',
        [
          [0, 0],
          [1, 1],
        ],
        [0.1, 0.9]
      )
    );
    // Folded behind from its right angle to a point of its long edge, the half with the corner at (0, 0) moving. That
    // corner travels farthest; its foot on the fold line is the fold's end, or past it, so no U stands on it.
    const behindTo = (a: number) =>
      folded(
        calls,
        triangle.state,
        fold(
          'mountain',
          [
            [1, 0],
            [a, a],
          ],
          [0.3, 0.1]
        )
      );

    // To the middle of the long edge: the corner lands on the long edge's other end, on the outline of the paper
    // that stays. The U round the bottom edge, its head behind.
    const [u] = mountainArrowsOf(triangle.child, behindTo(0.5));
    expect(u!.hook).toBe(true);
    expect(u!.standsOn).toBeUndefined();
    expect(u!.under).toEqual({ to: 1, hidden: true });

    // Short of the middle: the corner lands 6 mm clear of that paper, and the arrow loops over it to where it lands.
    const [loop] = mountainArrowsOf(triangle.child, behindTo(0.45));
    expect(loop!.hook).toBe('tip');
    expect(apart(loop!.from, onSquare(0, 0))).toBeLessThan(1e-6);
    // The corner reflected in the fold line: across the long edge, clear of the triangle.
    const [fx, fy] = [1 - 0.55 * (0.55 / 0.505), 0.45 * (0.55 / 0.505)];
    expect(apart(loop!.to, onSquare(2 * fx, 2 * fy))).toBeLessThan(1e-6);
  });
});
