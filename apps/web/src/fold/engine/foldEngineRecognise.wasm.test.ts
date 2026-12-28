/**
 * What drawn steps did to the paper, over the real bridge: what goes in crosses
 * as the engine reads it, and each fold that comes back is a step like any
 * other, which can be made again and moves. What is recognised, and as what, is
 * the engine's own to test (`oristudio-fold/tests/recognise.rs`).
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFoldEngineCalls } from './foldEngineCalls';
import { createFoldEngineMotionCalls } from './foldEngineMotionCalls';
import { createFoldEngineRecogniseCalls } from './foldEngineRecogniseCalls';
import {
  FOLD_DRAWN_LINE,
  type FoldDrawnStep,
  type FoldRecognised,
} from './foldEngineRecogniseWire';
import type { FoldEngineOutcome } from './foldEngineWire';

const WASM = resolve('src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

type Line = readonly [x0: number, y0: number, x1: number, y1: number];
type Face = readonly [x: number, y: number, turn: number, level: number, front: number];

/** A square 400 across, as a step draws it: a line down it, and the faces its picture shows. */
function drawn(creases: readonly [Line, number][], faces: readonly Face[]): FoldDrawnStep {
  const edges: Line[] = [
    [-200, -200, 200, -200],
    [200, -200, 200, 200],
    [200, 200, -200, 200],
    [-200, 200, -200, -200],
  ];
  return {
    lines: Float64Array.from([...edges, ...creases.map(([line]) => line)].flat()),
    kinds: Uint8Array.from([...edges.map(() => 0), ...creases.map(([, kind]) => kind)]),
    faces: Float64Array.from(faces.flat()),
    painted: new Float64Array(),
    paintedEnds: new Uint32Array(),
    over: new Uint32Array(),
  };
}

const QUARTER: Line = [100, -200, 100, 200];
const BLANK = drawn([], [[0, 0, 0, 0, 1]]);
/** Its right quarter folded over to the left, on top. */
const FOLDED = drawn(
  [[QUARTER, FOLD_DRAWN_LINE.valley]],
  [
    [0, 0, 0, 1, 1],
    [150, 0, Math.PI, 0, 0],
  ]
);
const CREASED = drawn(
  [[QUARTER, FOLD_DRAWN_LINE.crease]],
  [
    [0, 0, 0, 0, 1],
    [150, 0, 0, 0, 1],
  ]
);

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  const calls = createFoldEngineCalls(raw);
  return {
    ...calls,
    ...createFoldEngineMotionCalls(raw, calls.foldsMade),
    ...createFoldEngineRecogniseCalls(raw),
  };
}

function recognised(outcome: FoldEngineOutcome<FoldRecognised>): FoldRecognised {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

describe.skipIf(!existsSync(WASM))('what a drawn step did', () => {
  it('is a fold that can be made again, and moves', async () => {
    const calls = await engine();
    const blank = recognised(calls.recognise(null, BLANK, null));
    expect(blank).toMatchObject({ done: 'nothing', start: null, folds: [] });

    const step = recognised(calls.recognise(blank.state, FOLDED, null));
    expect(step).toMatchObject({
      done: 'folded',
      start: null,
      folds: [{ op: { kind: 'valley' } }],
    });
    const [fold] = step.folds;
    const again = calls.step(blank.state, fold!.op, fold!.choices);
    if (again.status !== 'ok') throw new Error('refused');
    expect(calls.scene(again.state)).toEqual(calls.scene(fold!.state));

    const moves = calls.motion(fold!.state);
    expect(moves).toEqual([calls.motionBetween(blank.state, fold!.state)]);
    // To the step's own paper as well, which is told by itself.
    for (const leg of [...moves, calls.motionBetween(blank.state, step.state)])
      expect(leg).toMatchObject({ cut: null, paper: { moving: [expect.anything()] } });
  });

  it('is a crease folded and unfolded, where its paper has not moved', async () => {
    const calls = await engine();
    const blank = recognised(calls.recognise(null, BLANK, null));
    const step = recognised(calls.recognise(blank.state, CREASED, null));
    expect(step).toMatchObject({ done: 'creased', folds: [{ op: { kind: 'precrease' } }] });
    const [over, back] = calls.motion(step.folds[0]!.state);
    expect([over!.cut, back!.cut]).toEqual([null, null]);
  });

  it('is without the creases it is yet to make, until it is told with them made', async () => {
    const calls = await engine();
    const yet = drawn(
      [[QUARTER, FOLD_DRAWN_LINE.toMake]],
      [
        [0, 0, 0, 0, 1],
        [150, 0, 0, 0, 1],
      ]
    );
    const blank = recognised(calls.recognise(null, BLANK, null));
    const step = recognised(calls.recognise(blank.state, yet, null));
    expect(step).toMatchObject({ done: 'nothing', folds: [] });
    const made = recognised(calls.recognise(step.state, CREASED, null));
    expect(made).toMatchObject({ done: 'creased', folds: [{ op: { kind: 'precrease' } }] });
    // Paper that was creased there before has them all along.
    const again = recognised(calls.recognise(made.state, yet, null));
    expect(calls.still(again.state)).toEqual(calls.still(made.state));
    expect(calls.still(again.state)).not.toEqual(calls.still(step.state));
  });

  it('is on the sheet where `laid` has the pattern', async () => {
    const calls = await engine();
    const { laid } = recognised(calls.recognise(null, FOLDED, null));
    const [a, b, c, d, e, f] = laid;
    // The sheet has its corner at the origin and its longer side 1, y up.
    for (const [x, y, u, v] of [
      [-200, 200, 0, 0],
      [100, -200, 0.75, 1],
    ] as const) {
      expect(a * x + b * y + c).toBeCloseTo(u, 12);
      expect(d * x + e * y + f).toBeCloseTo(v, 12);
    }
  });

  it('is told of the paper as it was turned before it', async () => {
    const calls = await engine();
    const { state } = recognised(calls.recognise(null, BLANK, null));
    // A picture that does not say which way up its paper lies.
    const plain = { ...CREASED, faces: new Float64Array() };
    for (const before of [null, { flipped: true, rotation: 0.5 }]) {
      const step = recognised(calls.recognise(state, plain, before));
      expect(calls.scene(step.state).view).toEqual(before ?? { flipped: false, rotation: 0 });
    }
  });

  it('is refused where its pattern does not fold flat, and holds nothing', async () => {
    const calls = await engine();
    const star = drawn(
      [
        [[0, 0, 200, -200], FOLD_DRAWN_LINE.valley],
        [[0, 0, 200, 200], FOLD_DRAWN_LINE.valley],
        [[0, 0, -200, 200], FOLD_DRAWN_LINE.valley],
      ],
      []
    );
    const { state } = recognised(calls.recognise(null, BLANK, null));
    const held = calls.live();
    expect(calls.recognise(state, star, null)).toMatchObject({
      status: 'refused',
      refusal: { code: 'import_not_flat_foldable' },
    });
    expect(calls.live()).toBe(held);
    calls.release([state]);
    expect(calls.live()).toBe(held - 1);
  });

  it('is not asked with rows of another shape, which leave the engine sound', async () => {
    const calls = await engine();
    const lines = [0, 0, 1, 1] as unknown as Float64Array;
    const half = { ...FOLDED, lines: FOLDED.lines.subarray(1) };
    for (const step of [{ ...BLANK, lines }, half])
      expect(() => calls.recognise(null, step, null)).toThrow(
        expect.objectContaining({ code: expect.any(String) })
      );
    expect(recognised(calls.recognise(null, BLANK, null)).done).toBe('nothing');
  });
});
