import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFoldReplayer, type FoldNodeReplay } from '../document/foldReplay';
import type {
  FoldPaper,
  FoldPlainOp,
  FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import { readFoldSequence, writeFoldSequence } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import {
  createFoldEngineCompoundCalls,
  type FoldEngineCompoundCalls,
} from './foldEngineCompoundCalls';
import {
  createFoldEnginePort,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from './foldEnginePort';
import { orderResolvedStep } from './foldEnginePreview';
import {
  isPlacedFoldState,
  type FoldEngineOutcome,
  type FoldEngineRefused,
} from './foldEngineWire';

/**
 * The order chooser on a 3D parent over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "Tucks and the order chooser"):
 * the chooser asked of a 3D state, each order resolved into the step the tool
 * stores (`orderResolvedStep`), the step written to a file and read back,
 * and replayed as replay hands any stored step over. The crate's own tests
 * prove the search natively; this proves the chooser's answer and the stored
 * landing cross the wasm boundary and land as offered.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

/** A fold of every layer along the horizontal line `y`, moving the side `moving` is on. */
function across(
  y: number,
  moving: [number, number],
  extra: Partial<FoldPlainOp> = {}
): FoldPlainOp {
  return {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [0, y],
        [1, y],
      ],
    },
    moving,
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
    ...extra,
  };
}

/** The bottom strip folded up over the base. */
const STRIP_UP = across(0.35, [0.5, 0.1]);
/** The stack's bottom raised to stand at 90°: a raised flap beside a flat stack of two layers. */
const BOTTOM_RAISED = across(0.45, [0.5, 0.4], { angle: 90, on: [0.5, 0.4] });
/** The base's top folded flat over the strip, a valley on its front, in its own plane. */
const TOP_DOWN = across(0.8, [0.5, 0.9], { on: [0.5, 0.9] });

async function engine(): Promise<{
  calls: FoldEngineCalls;
  compound: FoldEngineCompoundCalls;
  version: number;
}> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    compound: createFoldEngineCompoundCalls(fold),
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

describe.skipIf(!available)('the order chooser on a 3D parent over the real bridge', () => {
  it('offers two orders that each land, stored in a file and replayed, as offered', async () => {
    const { calls, compound, version } = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const parent = landed(
      calls.step(landed(calls.step(sheet, STRIP_UP)).state, BOTTOM_RAISED)
    ).state;
    expect(isPlacedFoldState(calls.summary(parent))).toBe(true);

    const offered = [0, 1].map((index) => {
      const selection = landed(compound.orderSelection(parent, TOP_DOWN, undefined, { index }));
      expect(selection.count).toEqual({ orders: 2, exact: true });
      // The tuck on a plane's view leaves nothing to complete.
      expect(selection.completion).toBeNull();
      const resolved = orderResolvedStep(TOP_DOWN, undefined, selection);
      if (!resolved) throw new Error('no step resolved');
      return resolved;
    });
    // Outer first, as on flat paper; then tucked against the strip.
    expect(offered.map((resolved) => resolved.op.landing?.kind)).toEqual(['outer', 'against']);
    expect(offered.every((resolved) => resolved.choices === undefined)).toBe(true);

    const fingerprints = await Promise.all(
      offered.map(async (resolved) => {
        const document = stored(
          sequenceOf([
            step('fstep-1', null, STRIP_UP),
            step('fstep-2', 'fstep-1', BOTTOM_RAISED),
            step('fstep-3', 'fstep-2', resolved.op),
          ])
        );
        expect(document.steps[2]?.op).toMatchObject({
          on: [0.5, 0.9],
          landing: { kind: resolved.op.landing?.kind },
        });
        const steps = await replay(calls, version, document);
        const replayed = stateOf(steps.get('fstep-3'));
        expect(isPlacedFoldState(calls.summary(replayed))).toBe(true);
        // Replayed from the file, the order lands as the chooser's pick lands now.
        const direct = landed(calls.step(parent, resolved.op, resolved.choices));
        expect(steps.get('fstep-3')?.fingerprint).toBe(direct.fingerprint);
        return direct.fingerprint;
      })
    );
    expect(fingerprints[0]).not.toBe(fingerprints[1]);

    // A target picked by hand is refused as flat paper's tuck refuses it: the face the fold folds is no
    // target. A tuck short of a full turn is no fold.
    const tucked = offered[1]?.op;
    if (!tucked) throw new Error('no tucked order');
    expect(
      refused(
        calls.step(parent, { ...tucked, landing: { kind: 'against', targets: [[0.5, 0.6]] } })
      ).refusal.code
    ).toBe('tuck_target_moves');
    expect(refused(calls.step(parent, { ...tucked, angle: 90 })).refusal.code).toBe(
      'tuck_needs_full_turn'
    );

    // The top-right corner lands on the base alone: one order, and a tuck under the strip it does not reach
    // is refused as flat paper refuses it, with no other target to offer.
    const corner: FoldPlainOp = {
      ...TOP_DOWN,
      line: {
        via: 'free',
        through: [
          [0.8, 1],
          [1, 0.8],
        ],
      },
      moving: [0.95, 0.95],
      on: [0.95, 0.95],
    };
    const alone = landed(compound.orderSelection(parent, corner, undefined, { index: 0 }));
    expect(alone.count).toEqual({ orders: 1, exact: true });
    expect(alone.landing).toEqual({ kind: 'outer' });
    const missed = refused(
      calls.step(parent, { ...corner, landing: { kind: 'against', targets: [[0.5, 0.05]] } })
    );
    expect(missed.refusal.code).toBe('tuck_infeasible');
    expect(missed.fixes).toEqual([]);
  });

  it('answers one order for a fold short of flat on a 3D parent', async () => {
    const { calls, compound } = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const parent = landed(
      calls.step(landed(calls.step(sheet, STRIP_UP)).state, BOTTOM_RAISED)
    ).state;
    const selection = landed(
      compound.orderSelection(parent, { ...TOP_DOWN, angle: 90 }, undefined, { index: 0 })
    );
    expect(selection.count).toEqual({ orders: 1, exact: true });
    expect(selection.landing).toBeUndefined();
    expect(orderResolvedStep({ ...TOP_DOWN, angle: 90 }, undefined, selection)?.op.landing).toEqual(
      { kind: 'outer' }
    );
  });
});
