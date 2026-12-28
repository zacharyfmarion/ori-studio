import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldOp, FoldPointRef } from '../../fold/document/foldSequenceDocument';
import { SQUARE_PAPER } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import type { FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import {
  withFlatScenes,
  type FlatFoldEngineCalls,
} from '../../fold/engine/foldFlatScenes.fixtures';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * A run of folds that are one fold turned, drawn as one step from the real
 * engine's pictures of them: four corners of the square folded to its middle
 * bow the same way round, a pinwheel (`foldArrowLooks.ts`, rule 3), while two
 * of them mirror each other. Its own engine, rather than the marks test's, so
 * each file folds only what it reads. Skipped when the bridge has not been
 * built.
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

/** A corner of the square folded onto its middle. */
const cornerToMiddle = (x: number, y: number) =>
  ({
    kind: 'valley',
    line: { via: 'axiom', axiom: 2, inputs: [pt(x, y), pt(0.5, 0.5)] },
    seed: { scope: 'all' },
  }) satisfies FoldOp;

/**
 * `corners` folded onto the middle one after another from the bare square, and
 * the fold arrows of the run drawn as one step on the square before the first.
 */
function cornersFoldedIn(calls: FlatFoldEngineCalls, corners: readonly [number, number][]) {
  let state = landed(calls.sheet(SQUARE_PAPER)).state;
  const shown = calls.scene(state);
  const steps = corners.map(([x, y]) => {
    const op = cornerToMiddle(x, y);
    const parent = calls.scene(state);
    // Axiom 2 has the one line: the perpendicular bisector of the corner and the middle.
    const [root] = landed(calls.axiomCandidates(state, op.line)).candidates;
    const child = landed(calls.step(state, op, { root: root!.line }));
    state = child.state;
    const action = landed(calls.stepAction(child.state)).action as FoldActionGeometry;
    // Each folds from a state drawn in the frame the first is: the square is never turned.
    expect(parent.view_transform).toEqual(shown.view_transform);
    return {
      placed: foldStepAction(action, { op, parent, child: calls.scene(child.state) }),
      summary: child.summary,
      scene: calls.scene(child.state),
    };
  });
  const last = steps[steps.length - 1]!;
  const [first, ...rest] = steps.map((step) => step.placed);
  const { marks } = foldStepPicture(
    {
      shown,
      own: { scene: last.scene, step: last.summary.step, sheet: last.summary.sheet },
      moment: 'before',
      action: first!,
      merged: rest,
    },
    FOLD_PULL_RENDER
  );
  return marks.filter((mark) => mark.kind === 'valley-arrow');
}

describe.skipIf(!available)('a Fold run of one fold turned, drawn as one step', () => {
  it('bows four corners folded to the middle the same way round, a pinwheel', async () => {
    const calls = await engine();
    const arrows = cornersFoldedIn(calls, [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
    expect(arrows).toHaveLength(4);
    // From the corners, circled: plain arcs, every two of which mirror each other across one line or another.
    expect(arrows.every((arrow) => arrow.hook === undefined)).toBe(true);
    const sides = arrows.map((arrow) => Math.sign(arrow.bend!));
    expect(new Set(sides).size).toBe(1);
  });

  it('bows three corners of the four the same way round too', async () => {
    const calls = await engine();
    const arrows = cornersFoldedIn(calls, [
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(new Set(arrows.map((arrow) => Math.sign(arrow.bend!))).size).toBe(1);
  });

  it('mirrors two of them, beside each other or opposite: two make no turn', async () => {
    const calls = await engine();
    for (const corners of [
      [
        [0, 0],
        [1, 0],
      ],
      [
        [0, 0],
        [1, 1],
      ],
    ] as [number, number][][]) {
      const [a, b] = cornersFoldedIn(calls, corners);
      expect(Math.sign(a!.bend!)).toBe(-Math.sign(b!.bend!));
    }
  });
});
