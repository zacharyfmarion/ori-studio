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
import { mmInPictureUnits } from '../annotate/canvasInk';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * Where a step's fold arrows are placed, from the real engine's pictures of
 * folds of the square (round 6):
 *
 * - room before removal: an arrow too short to draw where it was placed is
 *   drawn where its paper gives it the most room on its line — along a whole
 *   edge, from the edge itself to where that edge lands — and left out only
 *   when it is too short there too;
 * - too short is measured as drawn: an arrow whose whole path, its ends set in
 *   and every move made, is under 1.5 of its head is left out, however long
 *   it was before its set-in — none is laid again to keep it drawn (round 7)
 *   — and one over that is drawn, though under 1.75 of it, the higher cut
 *   round 7 tried and put back;
 * - mirrored folds draw mirror-image arrows: two folds of one step that
 *   mirror each other, whose arrows would each be placed a little differently
 *   alone, are drawn as one arrow and its mirror image.
 *
 * Skipped when the bridge has not been built.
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
/** The shortest arrow a step draws: 1.5 of its 2.81 mm head, 4.22 mm (kept in round 7). */
const SHORTEST = mm(1.5 * 2.81);
/** The higher cut round 7 tried and put back: 1.75 of the head, 4.92 mm. */
const HIGHER_CUT = mm(1.75 * 2.81);
/** Where a picture of the flat unit square, front up and unturned, draws a sheet point: y down. */
const onSquare = (x: number, y: number): [number, number] => [x, 1 - y];
const apart = (a: Pair, b: Pair) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A valley fold along the line through `through`, the paper at `moving` turning. */
const valley = (through: readonly [Pair, Pair], moving: Pair): FoldOp => ({
  kind: 'valley',
  line: { via: 'free', through: [[...through[0]], [...through[1]]] },
  moving: [...moving],
  seed: { scope: 'all' },
});

/** A valley precrease along the line through `through`, the paper at `moving` folding and unfolding. */
const precrease = (through: readonly [Pair, Pair], moving: Pair): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'free', through: [[...through[0]], [...through[1]]] },
  moving: [...moving],
  seed: { scope: 'all' },
});

/** The top edge of the square folded down by `depth`: a strip that whole edge bounds. */
const topStrip = (depth: number) =>
  valley(
    [
      [0, 1 - depth],
      [1, 1 - depth],
    ],
    [0.5, 1 - depth / 2]
  );

/** The bottom edge of the square folded up by `depth`. */
const bottomStrip = (depth: number) =>
  valley(
    [
      [0, depth],
      [1, depth],
    ],
    [0.5, depth / 2]
  );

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

/**
 * The arrows of `kind` among a step's marks, with their ends, bend, and how
 * long their whole path is as drawn — what an arrow too short to draw is
 * measured by.
 */
function arrowsOf(marks: ReturnType<typeof marksOf>, kind: string) {
  return marks.flatMap((mark) => {
    if (mark.kind !== kind || !('from' in mark) || !('to' in mark)) return [];
    const path = arrowPolyline(mark);
    const length = path.slice(1).reduce((sum, point, k) => sum + apart(path[k]!, point), 0);
    return [{ from: mark.from, to: mark.to, bend: 'bend' in mark ? (mark.bend ?? 0) : 0, length }];
  });
}

describe.skipIf(!available)('room before removal, from the real engine', () => {
  it('draws a narrow strip’s arrow from its edge, where the engine’s grip leaves it too short', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The top 2.75 mm of a 50 mm square folded down: at the engine's grip, 70% of the way out to the edge, its arc
    // would run 3.85 mm across, 4.03 mm along it, under the shortest a step draws. Set in, a strip's arrow from its edge
    // is barely longer than at its grip: no strip leaves both farther from the cut than this one, about 0.2 mm each way.
    const depth = 0.055;
    const [arrow, ...others] = arrowsOf(
      marksOf(calls.scene(sheet), [folded(calls, sheet, topStrip(depth))]),
      'valley-arrow'
    );
    expect(others).toHaveLength(0);
    // From the edge, set in, to where the edge lands: long enough there, its whole path as drawn 4.4 mm. Its tail goes
    // on in off the edge (rule 1, round 6), which leaves its chord a hair under the shortest, but not its path.
    expect(apart(arrow!.to, onSquare(0.5, 1 - 2 * depth))).toBeLessThan(1e-6);
    expect(arrow!.from[0]).toBeCloseTo(0.5, 9);
    expect(arrow!.from[1]).toBeGreaterThan(0);
    expect(arrow!.from[1]).toBeLessThan(depth);
    expect(arrow!.length).toBeGreaterThanOrEqual(SHORTEST);
  });

  it('keeps a strip’s arrow at the engine’s grip where it is long enough there', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const depth = 0.07;
    const [arrow] = arrowsOf(
      marksOf(calls.scene(sheet), [folded(calls, sheet, topStrip(depth))]),
      'valley-arrow'
    );
    // Its head lands short of where the edge lands: it was not moved to the edge. 4.9 mm across, its whole path is
    // long enough.
    expect(arrow!.to[1]).toBeLessThan(2 * depth - mm(0.5));
    expect(arrow!.length).toBeGreaterThanOrEqual(SHORTEST);
  });

  it('draws a fold-and-unfold of a narrow strip from its edge too, where the engine’s grip leaves it too short', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // At the grip 4.03 mm, from the edge 4.4 mm, as the valley fold's above.
    const depth = 0.055;
    const [arrow, ...others] = arrowsOf(
      marksOf(calls.scene(sheet), [
        folded(
          calls,
          sheet,
          precrease(
            [
              [0, depth],
              [1, depth],
            ],
            [0.5, depth / 2]
          )
        ),
      ]),
      'fold-unfold-arrow'
    );
    expect(others).toHaveLength(0);
    expect(apart(arrow!.to, onSquare(0.5, 2 * depth))).toBeLessThan(1e-6);
    expect(arrow!.from[1]).toBeGreaterThan(1 - depth);
    expect(arrow!.from[1]).toBeLessThan(1);
    expect(arrow!.length).toBeGreaterThanOrEqual(SHORTEST);
  });

  it('leaves out an arrow its whole set-in leaves too short, though from the edge it was long enough before it', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // 2.5 mm folded down: at the engine's grip 3.67 mm, too short. From the edge to where it lands it is 5 mm across,
    // its path 5.24 mm, long enough to draw; its tail set in a fifth of that and on in toward clear of the edge, it is
    // drawn 3.98 mm, under 4.22 mm. No arrow is laid again, set in less to keep it drawn as round 6b did (rule 1,
    // round 7): its line says the fold alone.
    const marks = marksOf(calls.scene(sheet), [folded(calls, sheet, topStrip(0.05))]);
    expect(arrowsOf(marks, 'valley-arrow')).toHaveLength(0);
    expect(marks.some((mark) => mark.kind === 'valley-line')).toBe(true);
  });

  it('draws an arrow over 1.5 of its head though under 1.75 of it, where it was placed (round 7)', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // 3.125 mm folded down: at the engine's grip its arc runs 4.38 mm across, 4.58 mm along it — over the 4.22 mm a
    // step draws, and under the 4.92 mm of the higher cut round 7 tried and put back.
    const depth = 0.0625;
    const [arrow, ...others] = arrowsOf(
      marksOf(calls.scene(sheet), [folded(calls, sheet, topStrip(depth))]),
      'valley-arrow'
    );
    expect(others).toHaveLength(0);
    // Drawn at the grip, its head short of where the edge lands.
    expect(arrow!.to[1]).toBeLessThan(2 * depth - mm(0.5));
    expect(arrow!.length).toBeGreaterThanOrEqual(SHORTEST);
    expect(arrow!.length).toBeLessThan(HIGHER_CUT);
  });

  it('still leaves out an arrow too short even from the edge, its line saying the fold alone', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // 0.75 mm folded down: from the edge to where it lands is 1.5 mm, too short with no set-in, and still too short
    // with its head moved off the lines its barbs near (rule 11), 2.5 mm at most.
    const marks = marksOf(calls.scene(sheet), [folded(calls, sheet, topStrip(0.015))]);
    expect(arrowsOf(marks, 'valley-arrow')).toHaveLength(0);
    expect(marks.some((mark) => mark.kind === 'valley-line')).toBe(true);
  });

  it('leaves out two mirrored strips’ arrows together, each too short from its edge', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // Each 3.98 mm from its edge, set in, as the one strip's above.
    const depth = 0.05;
    const top = folded(calls, sheet, topStrip(depth));
    const bottom = folded(calls, top.state, bottomStrip(depth));
    const marks = marksOf(calls.scene(sheet), [top, bottom]);
    expect(arrowsOf(marks, 'valley-arrow')).toHaveLength(0);
    expect(marks.filter((mark) => mark.kind === 'valley-line')).toHaveLength(2);
  });

  it('draws two mirrored strips, each too short at the engine’s grip, from their edges as mirror images', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // Each 4.03 mm at its grip, 4.4 mm from its edge.
    const depth = 0.055;
    const top = folded(calls, sheet, topStrip(depth));
    const bottom = folded(calls, top.state, bottomStrip(depth));
    const arrows = arrowsOf(marksOf(calls.scene(sheet), [top, bottom]), 'valley-arrow');
    expect(arrows).toHaveLength(2);
    const [upper, lower] = [...arrows].sort((a, b) => a.from[1] - b.from[1]);
    const mirrored = ([x, y]: Pair): Pair => [x, 1 - y];
    expect(apart(mirrored(upper!.from), lower!.from)).toBeLessThan(1e-6);
    expect(apart(mirrored(upper!.to), lower!.to)).toBeLessThan(1e-6);
    expect(apart(upper!.to, onSquare(0.5, 1 - 2 * depth))).toBeLessThan(1e-6);
    expect(Math.sign(upper!.bend)).toBe(-Math.sign(lower!.bend));
  });
});

describe.skipIf(!available)('mirrored folds’ arrows, from the real engine', () => {
  it('draws two folds that mirror each other as mirror images, though alone each is placed a little differently', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The top-left corner folded in first: the left edge it shortens is no longer the right edge's mirror image, so
    // alone the two edges' arrows are drawn at different heights.
    const corner = folded(
      calls,
      sheet,
      valley(
        [
          [0, 0.9],
          [0.1, 1],
        ],
        [0.025, 0.975]
      )
    );
    const leftOp = valley(
      [
        [0.25, 0],
        [0.25, 1],
      ],
      [0.1, 0.5]
    );
    const rightOp = valley(
      [
        [0.75, 0],
        [0.75, 1],
      ],
      [0.9, 0.5]
    );
    const left = folded(calls, corner.state, leftOp);
    const [leftAlone] = arrowsOf(marksOf(corner.child, [left]), 'valley-arrow');
    const [rightAlone] = arrowsOf(
      marksOf(corner.child, [folded(calls, corner.state, rightOp)]),
      'valley-arrow'
    );
    const mirrored = ([x, y]: Pair): Pair => [1 - x, y];
    expect(apart(mirrored(leftAlone!.from), rightAlone!.from)).toBeGreaterThan(mm(1));

    // Folded in one step, one arrow and its mirror image: same ends mirrored, bowing the mirrored way.
    const arrows = arrowsOf(
      marksOf(corner.child, [left, folded(calls, left.state, rightOp)]),
      'valley-arrow'
    );
    expect(arrows).toHaveLength(2);
    const [onLeft, onRight] = [...arrows].sort((a, b) => a.from[0] - b.from[0]);
    expect(apart(mirrored(onLeft!.from), onRight!.from)).toBeLessThan(1e-6);
    expect(apart(mirrored(onLeft!.to), onRight!.to)).toBeLessThan(1e-6);
    expect(Math.sign(onLeft!.bend)).toBe(-Math.sign(onRight!.bend));
    // Each still crosses its own line, in its own half.
    expect(onLeft!.from[0]).toBeLessThan(0.25);
    expect(onLeft!.to[0]).toBeGreaterThan(0.25);
    expect(onLeft!.to[0]).toBeLessThan(0.5);
  });
});
