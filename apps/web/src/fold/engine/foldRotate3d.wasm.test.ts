import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import {
  foldHomeRotation,
  foldUntiltedHomeRotation,
  rotationAbout,
} from '../canvas/placed/foldPlacedCamera';
import { createFoldReplayer, type FoldNodeReplay } from '../document/foldReplay';
import type {
  FoldOp,
  FoldPaper,
  FoldPlainOp,
  FoldSequenceDocument,
  FoldTurn3d,
} from '../document/foldSequenceDocument';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import { readFoldSequence, writeFoldSequence } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import {
  createFoldEnginePort,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from './foldEnginePort';
import {
  isPlacedFoldScene,
  isPlacedFoldState,
  type FoldEngineOp,
  type FoldEngineOutcome,
  type FoldEngineRefused,
  type FoldView,
} from './foldEngineWire';

/**
 * A 3D turn (`rotate-3d`) as a document stores it, replayed over the real
 * bridge (`implementation-plans/fold-3d-hold-still.md`, section 4): written
 * to a file and read back, then handed to the engine as replay hands any
 * stored step over. The crate's own tests prove the tilt natively; this
 * proves the op crosses the wasm boundary, that a turned state's scene and
 * summary carry its tilt and nothing else changes, that the client's home
 * camera (`foldHomeRotation`) is the engine's — the rotation `fs1`'s `v:` key
 * spells — and that flat paper refuses the turn.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

/** The book fold: x = 0.5, the right half over the left. */
const BOOK: FoldPlainOp = {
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
  landing: { kind: 'outer' },
};

/** The book fold's right half raised to stand at 90°, read on the half it raises. */
const RAISE: FoldPlainOp = { ...BOOK, angle: 90, on: [0.75, 0.5] };

/** The book fold's crease set to 180°: the raised half folded down flat. */
const FLATTEN: FoldPlainOp = { ...RAISE, line: { via: 'crease', at: [0.5, 0.5] }, angle: 180 };

/**
 * Stage 4's {20, −35.5, 50} and {−170, 12.5, 180}, re-expressed in the table's
 * axes (`implementation-plans/fold-3d-hold-still.md`, section 15): the same
 * rotations, kept to a millionth of a degree as a file keeps them.
 */
const FIRST: FoldTurn3d = { frontBack: 54.685359, leftRight: 38.583072, spin: 47.976247 };
const SECOND: FoldTurn3d = { frontBack: 10, leftRight: 0, spin: -167.5 };

const turnBy = (turn: FoldTurn3d): FoldOp => ({ kind: 'rotate-3d', turn });

async function engine(): Promise<{
  calls: FoldEngineCalls;
  keys: (state: number) => string[];
  version: number;
}> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    keys: (state) => fold.canonical_keys(state),
    version: wasm.fold_engine_version(),
  };
}

function sourceOf(calls: FoldEngineCalls): FoldEngineSource {
  return {
    generation: () => 0,
    sheet: async (paper) => calls.sheet(paper),
    step: async (state, op, choices) => calls.step(state, op, choices),
    release: async (states) => calls.release(states),
  };
}

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

function refused<T>(outcome: FoldEngineOutcome<T>): FoldEngineRefused {
  if (outcome.status !== 'refused') throw new Error('landed');
  return outcome;
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('did not throw');
}

/** A document as a file holds it: written, serialised, and read back. */
function stored(document: FoldSequenceDocument): FoldSequenceDocument {
  const written = writeFoldSequence({ document, readOnlyRaw: null });
  const read = readFoldSequence(JSON.parse(JSON.stringify(written)));
  if (!read) throw new Error('the file did not read');
  expect(read.readOnlyRaw).toBeNull();
  return read.document;
}

async function replay(calls: FoldEngineCalls, version: number, document: FoldSequenceDocument) {
  const done = await createFoldReplayer(createFoldEnginePort(sourceOf(calls), version)).run({
    loadId: 1,
    sequence: document,
  });
  if (!done) throw new Error('replay did not finish');
  return done.steps;
}

function stateOf(node: FoldNodeReplay<FoldEngineStateHandle> | undefined): number {
  if (node?.status !== 'ok' || !node.state)
    throw new Error(`not landed: ${JSON.stringify(node?.refusal)}`);
  return node.state.id;
}

/** G = Rz(spin)·Ry(leftRight)·Rx(frontBack), in the table's axes, as section 15 reads a turn (L1). */
function turnRotation({ frontBack, leftRight, spin }: FoldTurn3d): Mat3 {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  return multiplyMat3(
    rotationAbout([0, 0, 1], radians(spin)),
    multiplyMat3(
      rotationAbout([0, 1, 0], radians(leftRight)),
      rotationAbout([1, 0, 0], radians(frontBack))
    )
  );
}

/** The rotation a state's `v:` key spells, row by row, in units of 1e-9. */
function viewKey(keys: readonly string[]): Mat3 {
  const key = keys.find((k) => k.startsWith('v:'));
  if (!key) throw new Error('no v: key');
  const entries = key.slice(2).split(',').map(Number);
  expect(entries).toHaveLength(9);
  return entries.map((nanos) => nanos / 1e9) as unknown as Mat3;
}

function expectClose(actual: Mat3, expected: Mat3, tolerance: number, label: string) {
  for (let k = 0; k < 9; k += 1) {
    expect(Math.abs(actual[k]! - expected[k]!), `${label}: entry ${k}`).toBeLessThanOrEqual(
      tolerance
    );
  }
}

describe.skipIf(!available)('a 3D turn replayed over the real bridge', () => {
  it('replays a turn from a file: the scene and summary carry its tilt, and nothing else changes', async () => {
    const { calls, version } = await engine();
    const document = stored(
      sequenceOf([step('fstep-1', null, RAISE), step('fstep-2', 'fstep-1', turnBy(FIRST))])
    );
    expect(document.steps[1]?.op).toEqual({ kind: 'rotate-3d', turn: FIRST });

    const steps = await replay(calls, version, document);
    const raised = stateOf(steps.get('fstep-1'));
    const turned = stateOf(steps.get('fstep-2'));
    // A state never turned in 3D has no tilt: its view is spelled as it always was.
    expect(Object.keys(calls.summary(raised).view)).toEqual(['flipped', 'rotation']);
    const summary = calls.summary(turned);
    expect(isPlacedFoldState(summary)).toBe(true);
    const tilt = summary.view.tilt;
    if (!tilt) throw new Error('no tilt');
    expect(tilt.flat()).toHaveLength(9);
    expect(tilt.flat().every(Number.isFinite)).toBe(true);

    const before = calls.scene(raised);
    const after = calls.scene(turned);
    if (!isPlacedFoldScene(before) || !isPlacedFoldScene(after)) throw new Error('flat scene');
    expect(after.view).toEqual(summary.view);
    // The view the step's parent had, its flat reading, and the paper in the model frame are the parent's.
    expect({ ...after.view, tilt: undefined }).toEqual({ ...before.view, tilt: undefined });
    expect(after.flipped).toBe(before.flipped);
    expect(after.view_transform).toEqual(before.view_transform);
    expect(after.spatial).toEqual(before.spatial);
    // Another view of the paper is another state.
    expect(steps.get('fstep-2')?.fingerprint).not.toBe(steps.get('fstep-1')?.fingerprint);
  });

  it('turns the home camera by G, as the engine’s `v:` reads it, through rotations, turn overs and turns', async () => {
    const { calls, keys, version } = await engine();
    const document = stored(
      sequenceOf([
        step('fstep-1', null, RAISE),
        step('fstep-2', 'fstep-1', {
          kind: 'rotate',
          rotate: { amount: 'quarter', direction: 'ccw' },
        }),
        step('fstep-3', 'fstep-2', turnBy(FIRST)),
        step('fstep-4', 'fstep-3', { kind: 'turn', axis: 'vertical' }),
        step('fstep-5', 'fstep-4', turnBy(SECOND)),
      ])
    );
    const steps = await replay(calls, version, document);
    const state = (id: string) => stateOf(steps.get(id));
    const view = (id: string): FoldView => calls.scene(state(id)).view;

    // The raised book is seen from its home, the identity: its `v:` is the reference face's pose.
    const raisedView = view('fstep-1');
    expect(raisedView).toEqual({ flipped: false, rotation: 0 });
    const pose = viewKey(keys(state('fstep-1')));
    for (const id of ['fstep-1', 'fstep-2', 'fstep-3', 'fstep-4', 'fstep-5']) {
      // No pose moves, so each `v:` is the client's home camera after that pose, to the key's 1e-9.
      expectClose(
        viewKey(keys(state(id))),
        multiplyMat3(foldHomeRotation(view(id)), pose),
        2e-9,
        id
      );
    }
    // A turn is G after the parent's home; the untilted home is the parent's view's alone.
    expectClose(
      foldHomeRotation(view('fstep-3')),
      multiplyMat3(turnRotation(FIRST), foldHomeRotation(view('fstep-2'))),
      1e-12,
      'G₁'
    );
    expect(foldUntiltedHomeRotation(view('fstep-3'))).toEqual(foldHomeRotation(view('fstep-2')));
    expectClose(
      foldHomeRotation(view('fstep-5')),
      multiplyMat3(turnRotation(SECOND), foldHomeRotation(view('fstep-4'))),
      1e-12,
      'G₂'
    );
    // Turn over after a tilt keeps it, and turns the view the tilt is seen from.
    expect(view('fstep-4').tilt).toEqual(view('fstep-3').tilt);
    expect(view('fstep-4').flipped).toBe(!view('fstep-3').flipped);
  });

  it('lays a turned model back face on when it lands flat: the flat state has no tilt', async () => {
    const { calls, version } = await engine();
    const document = stored(
      sequenceOf([
        step('fstep-1', null, RAISE),
        step('fstep-2', 'fstep-1', turnBy({ frontBack: 30, leftRight: 0, spin: 0 })),
        step('fstep-3', 'fstep-2', FLATTEN),
      ])
    );
    const steps = await replay(calls, version, document);
    const flat = stateOf(steps.get('fstep-3'));
    const summary = calls.summary(flat);
    expect(isPlacedFoldState(summary)).toBe(false);
    expect(Object.keys(summary.view)).toEqual(['flipped', 'rotation']);
    expect(Object.keys(calls.scene(flat).view)).toEqual(['flipped', 'rotation']);
    // Tipped 30° toward the front, the paper is still nearer face up: the view it lands with is the parent's.
    const raisedThenFlat = landed(calls.step(stateOf(steps.get('fstep-1')), FLATTEN));
    expect(steps.get('fstep-3')?.fingerprint).toBe(raisedThenFlat.fingerprint);
  });

  it('refuses a turn of flat paper, and a turn whose angles are not a turn’s', async () => {
    const { calls, version } = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    expect(refused(calls.step(sheet, turnBy(FIRST))).refusal.code).toBe('flat_parent');
    const book = landed(calls.step(sheet, BOOK)).state;
    expect(refused(calls.step(book, turnBy(FIRST))).refusal.code).toBe('flat_parent');
    const steps = await replay(calls, version, sequenceOf([step('fstep-1', null, turnBy(FIRST))]));
    expect(steps.get('fstep-1')).toMatchObject({
      status: 'broken',
      refusal: { at: 'fstep-1', code: 'flat_parent' },
    });

    // An angle out of range, or a key the turn or the op does not take, is the caller's mistake.
    const raised = landed(calls.step(sheet, RAISE)).state;
    const wrong = [
      turnBy({ ...FIRST, spin: -180 }),
      turnBy({ ...FIRST, frontBack: 180.5 }),
      { kind: 'rotate-3d', turn: { ...FIRST, roll: 0 } },
      { kind: 'rotate-3d', turn: { frontBack: 20, leftRight: -35.5 } },
      { kind: 'rotate-3d', turn: FIRST, axis: 'vertical' },
    ] as unknown as FoldEngineOp[];
    for (const op of wrong)
      expect(
        thrown(() => calls.step(raised, op)),
        JSON.stringify(op)
      ).toMatchObject({ code: 'invalid_input' });
    // Flat paper's own check comes after the angles': a bad angle is the caller's mistake there too.
    expect(thrown(() => calls.step(sheet, turnBy({ ...FIRST, spin: -180 })))).toMatchObject({
      code: 'invalid_input',
    });
  });
});
