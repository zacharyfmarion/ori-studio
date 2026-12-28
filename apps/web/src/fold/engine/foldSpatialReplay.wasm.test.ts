import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFoldReplayer, type FoldNodeReplay } from '../document/foldReplay';
import type {
  FoldOp,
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
import { createFoldEngineIoCalls, type FoldEngineIoCalls } from './foldEngineIoCalls';
import {
  createFoldEnginePort,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from './foldEnginePort';
import { orderResolvedStep } from './foldEnginePreview';
import {
  isPlacedFoldScene,
  isPlacedFoldState,
  type FoldEngineOp,
  type FoldEngineOutcome,
  type FoldEngineRefused,
} from './foldEngineWire';

/**
 * 3D folds as a document stores them, replayed over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints"):
 * the steps written to a file and read back, then handed to the engine as
 * replay hands any stored step over, with their angle, reference face and
 * up as they were stored. The crate's own tests prove the routing natively;
 * this proves the fields cross the wasm boundary and that a 3D state comes
 * back as the client's wire types say: a summary that says so, a scene with
 * its `spatial` block and no flat picture. A fold that stands, set all the
 * way, replays at the landing its order chooser offered, as the tool stores
 * it (`orderResolvedStep`), from 0° on a flat parent and from 90° on a 3D
 * one, where the chooser offers what the flat parent offers.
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

/**
 * The book fold's crease set to `angle`: the fold that stands, changed,
 * turning the flap at `on` and read on its front. Along a crease with every
 * layer the document stores the moving side too, which is that flap.
 */
function setCrease(
  angle: number,
  on: readonly [number, number],
  extra: Partial<FoldPlainOp> = {}
): FoldPlainOp {
  return {
    kind: 'valley',
    line: { via: 'crease', at: [0.5, 0.5] },
    moving: on,
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
    angle,
    on,
    ...extra,
  };
}

async function engine(): Promise<{
  calls: FoldEngineCalls;
  compound: FoldEngineCompoundCalls;
  io: FoldEngineIoCalls;
  version: number;
}> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    compound: createFoldEngineCompoundCalls(fold),
    io: createFoldEngineIoCalls(fold),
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

describe.skipIf(!available)('3D folds replayed over the real bridge', () => {
  it('replays a valley at 90° to a 3D state, then the same crease at 180° to flat', async () => {
    const { calls, version } = await engine();
    const document = stored(
      sequenceOf([
        step('fstep-1', null, RAISE),
        step('fstep-2', 'fstep-1', setCrease(180, [0.75, 0.5])),
      ])
    );
    // The file holds the angle and the reference face as the step stored them.
    expect(document.steps[0]?.op).toMatchObject({ angle: 90, on: [0.75, 0.5] });
    expect(document.steps[1]?.op).toMatchObject({
      angle: 180,
      on: [0.75, 0.5],
      line: { via: 'crease' },
    });

    const steps = await replay(calls, version, document);
    const raised = stateOf(steps.get('fstep-1'));
    const summary = calls.summary(raised);
    expect(isPlacedFoldState(summary)).toBe(true);
    expect(summary.open).toEqual({ mountain: 0, valley: 1, planes: 2 });
    const scene = calls.scene(raised);
    expect(isPlacedFoldScene(scene)).toBe(true);
    if (!isPlacedFoldScene(scene)) throw new Error('flat scene');
    expect(scene.spatial.render.face_count).toBe(2);
    expect(scene.spatial.face_ids).toHaveLength(2);
    // A 3D state's fs1 is its own: not the flat sheet's, not the folded book's.
    const book = landed(calls.step(landed(calls.sheet(SQUARE)).state, BOOK));
    expect(steps.get('fstep-1')?.fingerprint).not.toBe(book.fingerprint);

    // Back to flat: what folding the book flat at once lands, fs1 and all.
    const finished = stateOf(steps.get('fstep-2'));
    const flat = calls.summary(finished);
    expect(isPlacedFoldState(flat)).toBe(false);
    expect('spatial' in flat || 'open' in flat).toBe(false);
    expect(isPlacedFoldScene(calls.scene(finished))).toBe(false);
    expect(steps.get('fstep-2')?.fingerprint).toBe(book.fingerprint);
  });

  it('hands a step’s up to the engine: a fold that leaves the paper flat off the table lands with it and needs it without', async () => {
    const { calls, version } = await engine();
    // The half on the table folded onto the standing half: flat, in the standing half's plane.
    const onto = (extra: Partial<FoldPlainOp>) => setCrease(180, [0.25, 0.5], extra);
    const document = stored(
      sequenceOf([
        step('fstep-1', null, RAISE),
        step('fstep-2', 'fstep-1', onto({ up: 'front' })),
        step('fstep-3', 'fstep-1', onto({})),
      ])
    );
    expect(document.steps[1]?.op).toMatchObject({ up: 'front' });

    const steps = await replay(calls, version, document);
    const based = stateOf(steps.get('fstep-2'));
    expect(isPlacedFoldState(calls.summary(based))).toBe(false);
    expect(steps.get('fstep-3')).toMatchObject({
      status: 'broken',
      refusal: { at: 'fstep-3', code: 'needs_up' },
    });

    // An up with no reference face is the caller's mistake, which the engine can only say if it was handed over.
    const sheet = landed(calls.sheet(SQUARE)).state;
    expect(thrown(() => calls.step(sheet, { ...BOOK, up: 'front' }))).toMatchObject({
      code: 'invalid_input',
    });
  });

  it('refuses an op with a key it does not read, thrown to the calls and a broken step to replay', async () => {
    const { calls, version } = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const twisted = { ...BOOK, twist: 3 } as unknown as FoldEngineOp;
    expect(thrown(() => calls.step(sheet, twisted))).toMatchObject({ code: 'invalid_input' });
    // Every op is checked, not only the plain folds'.
    expect(
      thrown(() =>
        calls.step(sheet, {
          kind: 'turn',
          axis: 'vertical',
          on: [0.5, 0.5],
        } as unknown as FoldEngineOp)
      )
    ).toMatchObject({
      code: 'invalid_input',
    });
    // A key spelled as undefined is no key, as JSON would never write it.
    landed(calls.step(sheet, { ...BOOK, angle: undefined }));

    const steps = await replay(
      calls,
      version,
      sequenceOf([step('fstep-1', null, twisted as unknown as FoldOp)])
    );
    expect(steps.get('fstep-1')).toMatchObject({
      status: 'broken',
      refusal: { at: 'fstep-1', code: 'invalid_input' },
    });
  });

  it('replays a fold that stands, set to 180°, at the tucked landing its order chooser offered', async () => {
    const { calls, compound, version } = await engine();
    // The bottom strip folded over at y = 0.35, and y = 0.8 creased: the top
    // strip lands outside that flap or between it and the base.
    const across = (y: number, moving: [number, number]): FoldPlainOp => ({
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
    });
    const { landing: _landing, kind: _kind, ...crease } = across(0.8, [0.5, 0.9]);
    const creasing: FoldOp = { ...crease, kind: 'precrease', direction: 'valley' };
    const sheet = landed(calls.sheet(SQUARE)).state;
    const creased = landed(
      calls.step(landed(calls.step(sheet, across(0.35, [0.5, 0.1]))).state, creasing)
    ).state;
    const set: FoldPlainOp = {
      kind: 'valley',
      line: { via: 'crease', at: [0.5, 0.8] },
      moving: [0.5, 0.9],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle: 180,
      on: [0.5, 0.9],
    };
    const offered = [0, 1].map((index) => {
      const selection = landed(compound.orderSelection(creased, set, undefined, { index }));
      expect(selection.count).toEqual({ orders: 2, exact: true });
      const resolved = orderResolvedStep(set, undefined, selection);
      if (!resolved) throw new Error('no step resolved');
      return resolved;
    });
    const tucked = offered.find((resolved) => resolved.op.landing?.kind === 'against');
    if (!tucked) throw new Error('no tucked order');
    // Stored in a file and replayed, the tucked order lands as the same tuck along the line lands today.
    const document = stored(
      sequenceOf([
        step('fstep-1', null, across(0.35, [0.5, 0.1])),
        step('fstep-2', 'fstep-1', creasing),
        step('fstep-3', 'fstep-2', tucked.op, tucked.choices ? { choices: tucked.choices } : {}),
      ])
    );
    expect(document.steps[2]?.op).toMatchObject({
      angle: 180,
      landing: { kind: 'against' },
      line: { via: 'crease' },
    });
    const steps = await replay(calls, version, document);
    const along = landed(
      calls.step(
        creased,
        { ...across(0.8, [0.5, 0.9]), landing: tucked.op.landing },
        tucked.choices
      )
    );
    expect(steps.get('fstep-3')?.fingerprint).toBe(along.fingerprint);
    // Not the outer order, which the other pick lands.
    const outer = offered.find((resolved) => resolved !== tucked);
    if (!outer) throw new Error('no outer order');
    expect(landed(calls.step(creased, outer.op, outer.choices)).fingerprint).not.toBe(
      along.fingerprint
    );
  });

  it('offers a crease standing at 90°, set to 180°, the orders a flat parent offers, each replayed as stored', async () => {
    const { calls, compound, version } = await engine();
    const across = (
      y: number,
      moving: [number, number],
      extra: Partial<FoldPlainOp> = {}
    ): FoldPlainOp => ({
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
    });
    const strip = across(0.35, [0.5, 0.1]);
    // The top beyond y = 0.8 standing at 90° on a 3D parent; on the flat
    // parent the same line creased instead.
    const raise = across(0.8, [0.5, 0.9], { angle: 90, on: [0.5, 0.9] });
    const { landing: _landing, kind: _kind, ...crease } = across(0.8, [0.5, 0.9]);
    const creasing: FoldOp = { ...crease, kind: 'precrease', direction: 'valley' };
    const sheet = landed(calls.sheet(SQUARE)).state;
    const folded = landed(calls.step(sheet, strip)).state;
    const standing = landed(calls.step(folded, raise)).state;
    expect(isPlacedFoldState(calls.summary(standing))).toBe(true);
    const creased = landed(calls.step(folded, creasing)).state;
    const set: FoldPlainOp = {
      kind: 'valley',
      line: { via: 'crease', at: [0.5, 0.8] },
      moving: [0.5, 0.9],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle: 180,
      on: [0.5, 0.9],
    };
    const fingerprints = new Set<unknown>();
    for (const index of [0, 1]) {
      const resolvedOn = (parent: number) => {
        const selection = landed(compound.orderSelection(parent, set, undefined, { index }));
        expect(selection.count).toEqual({ orders: 2, exact: true });
        const resolved = orderResolvedStep(set, undefined, selection);
        if (!resolved) throw new Error('no step resolved');
        return resolved;
      };
      const offered = resolvedOn(standing);
      const onFlat = resolvedOn(creased);
      expect(offered.op.landing?.kind).toBe(index === 0 ? 'outer' : 'against');
      // Stored in a file and replayed, it lands where the flat parent's
      // order with the same index lands, fs1 and all.
      const document = stored(
        sequenceOf([
          step('fstep-1', null, strip),
          step('fstep-2', 'fstep-1', raise),
          step(
            'fstep-3',
            'fstep-2',
            offered.op,
            offered.choices ? { choices: offered.choices } : {}
          ),
        ])
      );
      expect(document.steps[2]?.op).toMatchObject({
        angle: 180,
        line: { via: 'crease' },
        landing: { kind: offered.op.landing?.kind },
      });
      const steps = await replay(calls, version, document);
      const flat = landed(calls.step(creased, onFlat.op, onFlat.choices));
      expect(steps.get('fstep-3')?.fingerprint).toBe(flat.fingerprint);
      expect(isPlacedFoldState(calls.summary(stateOf(steps.get('fstep-3'))))).toBe(false);
      fingerprints.add(flat.fingerprint);
    }
    expect(fingerprints.size).toBe(2);
    // Part way, one order.
    const partial = { ...set, angle: 150 };
    expect(
      landed(compound.orderSelection(standing, partial, undefined, { index: 0 })).count
    ).toEqual({ orders: 1, exact: true });
  });

  it('imports a crease pattern after a 3D state whose root stands off the table with the up its step stores', async () => {
    const { calls, io } = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE)).state;
    // The half on the table folded part way up toward the standing half: the
    // half that stayed, which holds the root, stands off the table.
    const lifted = landed(
      calls.step(raised, { ...BOOK, moving: [0.25, 0.5], angle: 45, on: [0.25, 0.5] })
    ).state;
    expect(isPlacedFoldState(calls.summary(lifted))).toBe(true);
    const source = { format: 'fold' as const, text: io.sendToEdit(sheet).text };
    expect(refused(io.importCp(source, { kind: 'after', state: lifted })).refusal.code).toBe(
      'import_needs_up'
    );
    const opened = landed(io.importCp(source, { kind: 'after', state: lifted, up: 'front' }));
    const picked = landed(
      io.importPick(
        opened.import,
        opened.components.map(() => 0)
      )
    );
    // The step stores its up, lands flat, and says how its root's plane came to the table (D5).
    expect(picked.op.up).toBe('front');
    expect(isPlacedFoldState(picked.summary)).toBe(false);
    expect(picked.rebase?.r).toHaveLength(3);
    expect(picked.rebase?.t).toHaveLength(3);
    // Stored, the op replays to the same state.
    expect(landed(calls.step(lifted, picked.op)).fingerprint).toBe(picked.fingerprint);
  });
});
