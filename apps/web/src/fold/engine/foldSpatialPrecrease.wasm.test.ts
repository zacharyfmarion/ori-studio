import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFoldReplayer, type FoldNodeReplay } from '../document/foldReplay';
import type {
  FoldPaper,
  FoldPlainOp,
  FoldPrecreaseOp,
  FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import { readFoldSequence, writeFoldSequence } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import { createFoldEnginePlaneCalls, type FoldEnginePlaneCalls } from './foldEnginePlaneCalls';
import {
  createFoldEnginePort,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from './foldEnginePort';
import {
  isPlacedFoldScene,
  isPlacedFoldState,
  type FoldEngineOutcome,
  type FoldEngineRefused,
} from './foldEngineWire';

/**
 * Precrease and Divide line on a 3D parent, over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints":
 * "Precrease and Divide line need the plane view"; D4, D6): a precrease on a
 * standing flap's plane, written to a file, read back and replayed as replay
 * hands any stored step over, lands the 3D state the engine lands for the
 * op directly, its crease at 0° or its marks; a pick off the plane is
 * refused; and a plane's landmarks, which Divide line picks an edge among,
 * come back as the client's wire types say. The crate's own tests prove the
 * geometry natively.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

/** The square's right half raised to stand at 90°, read on the half it raises: its front faces the base. */
const RAISE: FoldPlainOp = {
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
  angle: 90,
  on: [0.75, 0.5],
};

/** A precrease across the standing half at sheet x = 0.8, its outer part moving, read on the standing half. */
const ACROSS: FoldPrecreaseOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0.8, 0],
      [0.8, 1],
    ],
  },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
  direction: 'valley',
  on: [0.75, 0.5],
};

/** The same precrease, a pinch at the middle of its line. */
const PINCH: FoldPrecreaseOp = {
  ...ACROSS,
  extent: { kind: 'pinch', at: { kind: 'point', at: [0.8, 0.5] }, length: 0.1 },
};

async function engine(): Promise<{
  calls: FoldEngineCalls;
  plane: FoldEnginePlaneCalls;
  version: number;
}> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    plane: createFoldEnginePlaneCalls(fold),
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

describe.skipIf(!available)('Precrease on a 3D parent over the real bridge', () => {
  it('replays a precrease of a standing flap, stored and read back, to the 3D state the engine lands', async () => {
    const { calls, version } = await engine();
    const document = stored(
      sequenceOf([
        step('fstep-1', null, RAISE),
        step('fstep-2', 'fstep-1', ACROSS),
        step('fstep-3', 'fstep-1', PINCH),
      ])
    );
    // The file holds the reference face and the extent as the steps stored them.
    expect(document.steps[1]?.op).toMatchObject({ kind: 'precrease', on: [0.75, 0.5] });
    expect(document.steps[2]?.op).toMatchObject({ extent: { kind: 'pinch', length: 0.1 } });

    const steps = await replay(calls, version, document);
    const raised = stateOf(steps.get('fstep-1'));
    const creased = stateOf(steps.get('fstep-2'));
    const pinched = stateOf(steps.get('fstep-3'));

    // Still 3D, the half still standing at 90°: one more crease, at 0°.
    const summary = calls.summary(creased);
    expect(isPlacedFoldState(summary)).toBe(true);
    expect(summary.open).toEqual(calls.summary(raised).open);
    expect(summary.creases.flat).toBe(1);
    expect(summary.faces).toBe(3);
    const scene = calls.scene(creased);
    expect(isPlacedFoldScene(scene)).toBe(true);
    // The step's summary adds the crease; a 3D parent's step has no flat picture.
    const summarised = landed(calls.stepSummary(creased));
    expect(summarised.summary?.diff.added).toHaveLength(1);
    expect(landed(calls.stepAction(creased)).action).toBeNull();

    // The pinch: marks, no new crease.
    const marked = calls.summary(pinched);
    expect(isPlacedFoldState(marked)).toBe(true);
    expect(marked.crease_marks).toBe(1);
    expect(marked.creases.flat).toBe(0);

    // Replayed, each lands what the engine lands for the op directly.
    const direct = landed(calls.step(raised, ACROSS));
    expect(direct.spatial?.hinges).toEqual([]);
    expect(steps.get('fstep-2')?.fingerprint).toBe(direct.fingerprint);
    expect(steps.get('fstep-3')?.fingerprint).toBe(landed(calls.step(raised, PINCH)).fingerprint);
    // Not the raised state's own, nor the mountain's.
    expect(direct.fingerprint).not.toBe(steps.get('fstep-1')?.fingerprint);
    expect(landed(calls.step(raised, { ...ACROSS, direction: 'mountain' })).fingerprint).not.toBe(
      direct.fingerprint
    );
  });

  it('refuses a pick off the plane, and a precrease spelled for flat paper', async () => {
    const { calls } = await engine();
    const raised = landed(calls.step(landed(calls.sheet(SQUARE)).state, RAISE)).state;
    // The moving side named on the base, off the standing half's plane.
    expect(refused(calls.step(raised, { ...ACROSS, moving: [0.25, 0.5] })).refusal.code).toBe(
      'not_in_plane'
    );
    // Without a reference face the direction is as seen, which 3D paper has not.
    const { on: _on, ...seen } = ACROSS;
    expect(refused(calls.step(raised, seen)).refusal).toMatchObject({
      code: 'placed_parent',
      op: 'precrease',
    });
  });

  it('answers a plane’s landmarks with the Divide-line marks on its paper, and none of a flat state', async () => {
    const { calls, plane } = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE)).state;
    // A mark on the standing half's top edge, and one on the base's.
    const found = plane.planeLandmarks(raised, [0.75, 0.5], 'front', [
      [0.75, 1],
      [0.25, 1],
    ]);
    expect(found.frame.up).not.toEqual([0, 0, 1]);
    expect(found.segments).toHaveLength(4);
    expect(found.segments.filter((segment) => segment.kind === 'bend')).toHaveLength(1);
    const marks = found.points
      .flatMap((point) => point.sources)
      .filter((source) => source.kind === 'mark');
    expect(marks).toEqual([expect.objectContaining({ kind: 'mark', mark: 0, sheet: [0.75, 1] })]);
    // Every segment is the standing half's paper.
    for (const segment of found.segments) {
      expect(Math.min(segment.sheet.a[0], segment.sheet.b[0])).toBeGreaterThanOrEqual(0.5 - 1e-12);
    }
    // A flat state's landmarks are `landmarks`'; today's call still has none of a 3D state.
    expect(thrown(() => plane.planeLandmarks(sheet, [0.5, 0.5], 'front', []))).toMatchObject({
      code: 'invalid_input',
    });
    expect(thrown(() => calls.landmarks(raised, []))).toMatchObject({ code: 'placed_parent' });
    // The boundary checks its arguments before the engine sees them.
    expect(
      thrown(() => plane.planeLandmarks(raised, [0.75, 0.5], 'up' as never, []))
    ).toMatchObject({ code: 'invalid_input' });
  });
});
