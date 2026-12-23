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
import type { PicturePoint } from '../annotate/annotationModel';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * Where a precrease of a segment of its line draws its arrow, from the real
 * engine's pictures of folds of the square (round 6b): across the line within
 * the segment it creases — bowed to the side that crosses within, where its
 * way from the corner crosses at the segment's end, and kept each to its own
 * half, across its own segment, where two such precreases' corners that
 * travel farthest are one tip.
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

/** Where a picture of the unit square, or of what folds within it unturned, draws a sheet point: y down. */
const onSquare = ([x, y]: Pair): PicturePoint => [x, 1 - y];

/** A valley precrease along the line through `through`, creasing it from `from` to `to`, the paper at `moving` folding. */
const segmentPrecrease = (
  through: readonly [Pair, Pair],
  [from, to]: readonly [Pair, Pair],
  moving: Pair
): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'free', through: [[...through[0]], [...through[1]]] },
  moving: [...moving],
  seed: { scope: 'all' },
  extent: {
    kind: 'segment',
    from: { kind: 'point', at: [...from] },
    to: { kind: 'point', at: [...to] },
  },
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

/** The fold-and-unfold arrows of a run of folds drawn as one step, on the picture of the state before the first. */
function unfoldArrows(shown: FoldScene, steps: readonly ReturnType<typeof folded>[]) {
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
  return marks.filter((mark) => mark.kind === 'fold-unfold-arrow');
}

/**
 * Where an arrow's drawn path crosses the line through `a` and `b`: each
 * crossing as a share of the way from `a` to `b`, 0 to 1 within.
 */
function crossings(
  arrow: KnownDiagramAnnotation,
  [a, b]: readonly [PicturePoint, PicturePoint]
): number[] {
  const path = arrowPolyline(arrow);
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const across = ([x, y]: PicturePoint) => (x - a[0]) * dy - (y - a[1]) * dx;
  return path.slice(1).flatMap((point, k) => {
    const before = path[k]!;
    const [s, t] = [across(before), across(point)];
    if (s * t > 0 || s === t) return [];
    const share = s / (s - t);
    const [x, y] = [
      before[0] + (point[0] - before[0]) * share,
      before[1] + (point[1] - before[1]) * share,
    ];
    return [((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)];
  });
}

const within = (share: number) => share >= 0 && share <= 1;
const apart = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe.skipIf(!available)('a segment’s arrow, from the real engine', () => {
  it('bows across the creased half of a diagonal, its corner’s way crossing at the half’s end', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const diagonal: readonly [Pair, Pair] = [
      [0, 0],
      [1, 1],
    ];
    // Creased from the middle to (1, 1): the bottom-right corner, the one corner that moves, crosses at the middle.
    const half: readonly [Pair, Pair] = [
      [0.5, 0.5],
      [1, 1],
    ];
    const [arrow, ...others] = unfoldArrows(calls.scene(sheet), [
      folded(calls, sheet, segmentPrecrease(diagonal, half, [0.9, 0.1])),
    ]);
    expect(others).toHaveLength(0);
    // From that corner, to where it lands: its tail on the corner's way there, set in, and taken on in along it by
    // rule 12 to keep its return's head, beside the tail, clear of the corner's edges — at most a quarter of the way.
    const [corner, lands] = [onSquare([1, 0]), onSquare([0, 1])];
    const way = apart(corner, lands);
    const ahead = apart(corner, arrow!.from) + apart(arrow!.from, lands);
    expect(ahead - way).toBeLessThan(1e-6);
    expect(apart(arrow!.from, corner)).toBeLessThanOrEqual(way / 4 + 1e-9);
    expect(apart(arrow!.to, lands)).toBeLessThan(0.1);
    const crossed = crossings(arrow!, [onSquare(half[0]), onSquare(half[1])]);
    expect(crossed).toHaveLength(1);
    expect(within(crossed[0]!)).toBe(true);
  });

  it('keeps two mirrored segments’ arrows each in its own half and across its own segment, where both would run from one tip', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The square folded in half along its diagonal from (1, 0) to (0, 1), the top right onto the bottom left.
    const half = folded(calls, sheet, {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [1, 0],
          [0, 1],
        ],
      },
      moving: [0.9, 0.9],
      seed: { scope: 'all' },
    });
    // The bottom edge folded to the long edge along the half of the angle at (1, 0), and the left edge along the half
    // of the angle at (0, 1): each creased only near its own corner, 0.45 of the way along its line, so the corner
    // both move farthest, (0, 0), crosses outside either segment.
    const reach = 0.45;
    const [cos, sin] = [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)];
    const bottom: readonly [Pair, Pair] = [
      [1, 0],
      [1 - reach * cos, reach * sin],
    ];
    const left: readonly [Pair, Pair] = [
      [0, 1],
      [reach * sin, 1 - reach * cos],
    ];
    const first = folded(calls, half.state, segmentPrecrease(bottom, bottom, [0.6, 0.05]));
    const second = folded(calls, first.state, segmentPrecrease(left, left, [0.05, 0.6]));
    expect(first.placed.creasesSegment).toBe(true);
    expect(second.placed.creasesSegment).toBe(true);
    const arrows = unfoldArrows(half.child, [first, second]);
    expect(arrows).toHaveLength(2);
    const segments = [bottom, left].map(([a, b]) => [onSquare(a), onSquare(b)] as const);
    // Each crosses one segment within it, and the two cross different ones.
    const crossed = arrows.map((arrow) =>
      segments.findIndex((segment) => crossings(arrow, segment).some(within))
    );
    expect([...crossed].sort()).toEqual([0, 1]);
    // Each in its own half of the mirror between the lines, the line y = x: tail to head, on one side of it.
    const side = ([u, v]: PicturePoint) => Math.sign(u + v - 1);
    for (const arrow of arrows) {
      const sides = new Set(arrowPolyline(arrow).map(side));
      sides.delete(0);
      expect(sides.size).toBe(1);
    }
    // From the edge of its own flap, the most room its own half gives: longer than its arrow from the engine's grip.
    const fromGrip = Math.max(
      ...[first, second].map(({ placed }) =>
        apart(
          onSquare([placed.grip!.at.x, placed.grip!.at.y]),
          onSquare([placed.grip!.image.x, placed.grip!.image.y])
        )
      )
    );
    for (const arrow of arrows) expect(apart(arrow.from, arrow.to)).toBeGreaterThan(fromGrip);
  });
});
