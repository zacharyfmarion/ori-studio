/**
 * Insert as the Fold session runs it, over the fake engine and a document in
 * memory (the Fold slice for its undo steps): X folded from the step on
 * screen and put in before the next step, every step after it folded again
 * and shown at its new state at once, the replay that follows folding none of
 * them twice; the review a change asks; a failed insert, inserted anyway or
 * replaced (D8); every way of stopping one before it writes; and the
 * outcomes that write nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WasmErrorEnvelope } from '../../engine/types';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import {
  initialFoldReaderState,
  withFoldCursor,
  type FoldReaderState,
} from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type {
  FoldLockedStep,
  FoldOp,
  FoldPrecreaseOp,
  FoldRepeatOp,
  FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import type { FoldRebaseReport } from '../document/foldRebase';
import { setFoldStepNote, type FoldInsertRefusalCode } from '../document/foldSequenceEdits';
import { createFoldSession, type FoldLandedStep, type FoldSession } from './foldSession';
import {
  fakeFoldEngine,
  fakeFoldFingerprint,
  foldOpLabel,
  inProcessFoldRuntime,
  memoryFoldDocument,
  settle,
  type FakeFoldEngine,
  type FakeFoldEngineOptions,
} from './foldSession.fixtures';
import {
  createFoldInsertGate,
  createFoldInsertRun,
  foldInsertNext,
  type FoldInsertProgress,
} from './foldSessionInsert';
import type { FoldSessionSnapshot } from './foldSessionState';

const SHEET = 'sheet:square:front';

/** X: a valley precrease down the middle, every layer. The fake labels it `precrease`. */
const CREASE: FoldPrecreaseOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  direction: 'valley',
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
};

/**
 * X as a Repeat of two precreases, mirroring step a across the vertical
 * middle (fold-insert-step D7). The fake folds it as one step it labels
 * `repeat`; it reads neither its pins nor its source.
 */
const REPEAT_X: FoldRepeatOp = {
  kind: 'repeat',
  source: { first: 'a', last: 'a', revision: 'fh1:a' },
  parentState: fakeFoldFingerprint([SHEET, 'valley@0.5']),
  axis: { n: [1, 0], d: 0.5 },
  steps: [
    { op: CREASE, expect: 'fs1:x1', sourceStep: 'a' },
    { op: { ...CREASE, direction: 'mountain' }, expect: 'fs1:x2', sourceStep: 'a' },
  ],
};

/** sheet → a → b → c: one path, no forks. */
function straight(): FoldSequenceDocument {
  return sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('b', 'a', valleyAt(0.25)),
    step('c', 'b', valleyAt(0.75)),
  ]);
}

/** c no longer folds once X's crease is under it. */
const BREAKS_C: FakeFoldEngineOptions['refuse'] = (op, parent) =>
  parent.includes('precrease') && foldOpLabel(op) === 'valley@0.75' ? 'nothing_stays' : null;

/** b folds differently once X's crease is under it — its paper lies elsewhere — but it folds. */
const MOVES_B: FakeFoldEngineOptions['moved'] = (trail) =>
  trail.includes('precrease') && trail.at(-1) === 'valley@0.25';

function readerOn(document: FoldSequenceDocument, cursor: string | null): FoldReaderState {
  return withFoldCursor(initialFoldReaderState(document.id), document, cursor);
}

let sessions: FoldSession[] = [];

afterEach(() => {
  for (const session of sessions) session.dispose();
  sessions = [];
  vi.restoreAllMocks();
});

function setup({
  document = straight(),
  cursor = 'a',
  engine = {},
  reportError,
  linger,
}: {
  document?: FoldSequenceDocument;
  cursor?: string | null;
  engine?: FakeFoldEngineOptions;
  reportError?: (error: WasmErrorEnvelope) => void;
  linger?: number;
} = {}) {
  const engines: FakeFoldEngine[] = [];
  /** Each engine's releases of a state it did not hold: one of an engine that has gone, or released twice. */
  const strays = new Map<FakeFoldEngine, number[]>();
  const runtime = inProcessFoldRuntime(() => {
    const made = fakeFoldEngine({ flatPoses: true, ...engine });
    const released: number[] = [];
    const release = made.release.bind(made);
    made.release = (states) => {
      released.push(...states.filter((state) => made.trail(state) === undefined));
      return release(states);
    };
    strays.set(made, released);
    engines.push(made);
    return made;
  });
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: readerOn(document, cursor),
  });
  const session = createFoldSession({ document: source, runtime, reportError, linger });
  sessions.push(session);
  const snapshot = () => session.store.getState();
  /** The engine answering now. */
  const engineNow = () => engines[engines.length - 1]!;
  return {
    document,
    session,
    runtime,
    source,
    snapshot,
    engine: engineNow,
    /** Every engine made so far, the first one first. */
    engines: () => [...engines],
    strays: (made: FakeFoldEngine) => strays.get(made) ?? [],
    statuses: () =>
      Object.fromEntries([...snapshot().nodes].map(([id, node]) => [id, node.status])),
    /** The labels of the steps that landed step `id`'s state on screen; none for no state. */
    trailOf: (id: string, at: FoldSessionSnapshot = snapshot()) => {
      const state = at.nodes.get(id)?.state;
      return state ? engineNow().trail(state.id) : undefined;
    },
  };
}

type Setup = ReturnType<typeof setup>;

/** Once the insert under way reaches `status`. */
function until(session: FoldSession, status: FoldInsertProgress['status']): Promise<void> {
  return new Promise((resolve) => {
    if (session.store.getState().insert.status === status) {
      resolve();
      return;
    }
    const unsubscribe = session.store.subscribe((snapshot) => {
      if (snapshot.insert.status !== status) return;
      unsubscribe();
      resolve();
    });
  });
}

/** Hold every engine call from the moment the refold starts: it waits on its first. */
function holdWhenRefolding({ session, runtime }: Setup): void {
  const unsubscribe = session.store.subscribe((snapshot) => {
    if (snapshot.insert.status !== 'refolding') return;
    unsubscribe();
    runtime.hold();
  });
}

const steps = (engine: FakeFoldEngine) => engine.log.filter((call) => call.startsWith('step:'));

/**
 * What each publish from now on showed of steps `ids`: each one's trail as it
 * was published — null for no state, `released` for a state the engine no
 * longer holds — and whether the insert was written.
 */
function recordTrails(t: Setup, ids: readonly string[]) {
  const seen: { written: boolean; trails: Record<string, readonly string[] | null> }[] = [];
  t.session.store.subscribe((snapshot) => {
    seen.push({
      written: snapshot.sequence?.steps.some((node) => node.op?.kind === 'precrease') ?? false,
      trails: Object.fromEntries(
        ids.map((id) => [
          id,
          snapshot.nodes.get(id)?.state ? (t.trailOf(id, snapshot) ?? ['released']) : null,
        ])
      ),
    });
  });
  return seen;
}

/** The trail of every state the engine still holds: it numbers them from 1. */
function liveTrails(engine: FakeFoldEngine): (readonly string[])[] {
  const trails: (readonly string[])[] = [];
  for (let id = 1; trails.length < engine.live() && id < 10_000; id += 1) {
    const trail = engine.trail(id);
    if (trail) trails.push(trail);
  }
  return trails;
}

describe('insertStep', () => {
  it('puts X in before the next step, the cursor on it, every step after it folded again', async () => {
    const t = setup();
    t.session.retain();
    await settle();

    const outcome = await t.session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(outcome.report).toMatchObject({ total: 2, path: { broken: null, differs: [] } });
    expect(t.source.inserts).toHaveLength(1);
    const written = t.snapshot().sequence!;
    expect(written.steps.find((node) => node.id === outcome.stepId)).toMatchObject({
      parent: 'a',
      op: CREASE,
      expect: outcome.fingerprint,
    });
    expect(written.steps.find((node) => node.id === 'b')?.parent).toBe(outcome.stepId);
    expect(t.snapshot()).toMatchObject({ cursor: outcome.stepId, insert: { status: 'idle' } });
    expect(t.snapshot().activePath).toEqual(['a', outcome.stepId, 'b', 'c']);

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'ok' });
    expect(t.trailOf('c')).toEqual([
      SHEET,
      'valley@0.5',
      'precrease',
      'valley@0.25',
      'valley@0.75',
    ]);
  });

  it('puts a Repeat of precreases in as X, one step, every step after it folded again on top of it (D7)', async () => {
    const t = setup();
    t.session.retain();
    await settle();

    const outcome = await t.session.insertStep(REPEAT_X);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(outcome.report).toMatchObject({ total: 2, path: { broken: null, differs: [] } });
    const written = t.snapshot().sequence!;
    expect(written.steps.find((node) => node.id === outcome.stepId)).toMatchObject({
      parent: 'a',
      op: REPEAT_X,
      expect: outcome.fingerprint,
    });
    expect(written.steps.find((node) => node.id === 'b')?.parent).toBe(outcome.stepId);
    expect(t.snapshot()).toMatchObject({ cursor: outcome.stepId, insert: { status: 'idle' } });
    expect(t.snapshot().activePath).toEqual(['a', outcome.stepId, 'b', 'c']);

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'ok' });
    expect(t.trailOf('c')).toEqual([SHEET, 'valley@0.5', 'repeat', 'valley@0.25', 'valley@0.75']);
  });

  it('puts a fold in as X, as it puts a precrease in, every step after it folded again on top of it (D8)', async () => {
    const t = setup();
    t.session.retain();
    await settle();

    const fold = valleyAt(0.9);
    const outcome = await t.session.insertStep(fold);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    const written = t.snapshot().sequence!;
    expect(written.steps.find((node) => node.id === outcome.stepId)).toMatchObject({
      parent: 'a',
      op: fold,
      expect: outcome.fingerprint,
    });
    expect(written.steps.find((node) => node.id === 'b')?.parent).toBe(outcome.stepId);
    expect(t.snapshot().activePath).toEqual(['a', outcome.stepId, 'b', 'c']);
    await settle();
    expect(t.trailOf('c')).toEqual([
      SHEET,
      'valley@0.5',
      'valley@0.9',
      'valley@0.25',
      'valley@0.75',
    ]);
  });

  it('puts a Repeat of folds in as X, the one step it is saved as (D8)', async () => {
    const t = setup();
    t.session.retain();
    await settle();

    const repeatsAFold: FoldRepeatOp = {
      ...REPEAT_X,
      steps: [...REPEAT_X.steps, { op: valleyAt(0.9), expect: 'fs1:v', sourceStep: 'a' }],
    };
    const outcome = await t.session.insertStep(repeatsAFold);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(t.snapshot().sequence!.steps.find((node) => node.id === 'b')?.parent).toBe(
      outcome.stepId
    );
    await settle();
    expect(t.trailOf('c')).toEqual([SHEET, 'valley@0.5', 'repeat', 'valley@0.25', 'valley@0.75']);
  });

  it('shows every step it folded again at its new state at once, and never at a state from before it', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    const seen = recordTrails(t, ['b', 'c']);

    const outcome = await t.session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    // Before the replay the insert causes has run: the refold's states, not pending.
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'ok' });
    expect(t.trailOf(outcome.stepId)).toEqual([SHEET, 'valley@0.5', 'precrease']);
    expect(t.trailOf('b')).toEqual([SHEET, 'valley@0.5', 'precrease', 'valley@0.25']);
    expect(t.trailOf('c')).toEqual([
      SHEET,
      'valley@0.5',
      'precrease',
      'valley@0.25',
      'valley@0.75',
    ]);

    await settle();
    const afterWrite = seen.filter(({ written }) => written);
    expect(afterWrite.length).toBeGreaterThan(1);
    for (const { trails } of afterWrite) {
      expect(trails.b).toEqual([SHEET, 'valley@0.5', 'precrease', 'valley@0.25']);
      expect(trails.c).toEqual([SHEET, 'valley@0.5', 'precrease', 'valley@0.25', 'valley@0.75']);
    }
  });

  it('hands every state it landed to the replay that follows, which folds none of them again', async () => {
    const t = setup();
    t.session.retain();
    await settle();

    const outcome = await t.session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    const folded = steps(t.engine()).length;
    const shown = new Map(
      [outcome.stepId, 'b', 'c'].map((id) => [id, t.snapshot().nodes.get(id)!.state])
    );

    await settle();
    expect(t.snapshot().progress).toMatchObject({ replaying: false, done: true });
    expect(steps(t.engine())).toHaveLength(folded);
    for (const [id, state] of shown) expect(t.snapshot().nodes.get(id)!.state).toEqual(state);
  });

  it('takes the preview’s state for X rather than folding it again', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    const preview = await t.session.preview(CREASE);
    if (preview.status !== 'landed') throw new Error(preview.status);
    t.engine().log.length = 0;

    const outcome = await t.session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(t.engine().log).not.toContain('step:precrease');
    expect(t.snapshot().nodes.get(outcome.stepId)!.state).toEqual(preview.state);
    expect(t.snapshot().pending.status).toBe('idle');
    await settle();
    expect(t.snapshot().nodes.get(outcome.stepId)).toMatchObject({
      status: 'ok',
      state: preview.state,
    });
  });

  it('waits for the replay of the shown sequence to settle before it folds X', async () => {
    const t = setup();
    t.session.retain();
    // The replay has only been asked for.
    const outcome = await t.session.insertStep(CREASE);
    expect(outcome.status).toBe('inserted');
    const log = t.engine().log;
    expect(log.indexOf('step:valley@0.75')).toBeGreaterThan(-1);
    expect(log.indexOf('step:precrease')).toBeGreaterThan(log.indexOf('step:valley@0.75'));
  });

  it('is idle while it waits for the replay, yet busy for a commit and stopped by cancelInsert', async () => {
    const t = setup();
    t.session.retain();
    // The replay has only been asked for, and folds no further until the engine answers.
    t.runtime.hold();
    const inserting = t.session.insertStep(CREASE);
    await settle();
    expect(t.snapshot().progress.done).toBe(false);
    expect(t.snapshot().insert).toEqual({ status: 'idle' });
    await expect(t.session.commitStep(valleyAt(0.9))).resolves.toEqual({
      status: 'unavailable',
      reason: 'busy',
    });
    expect(t.session.cancelInsert()).toBe(true);

    await t.runtime.open();
    await expect(inserting).resolves.toEqual({
      status: 'cancelled',
      by: 'user',
      during: 'refolding',
    });
    expect(steps(t.engine())).not.toContain('step:precrease');
    expect(t.source.inserts).toHaveLength(0);
  });

  it('never shows the refolded states at the old paths when the insert is undone at once', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    const before = { b: t.trailOf('b'), c: t.trailOf('c') };
    const outcome = await t.session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));

    // The document as it was, before the replay of the insert has run.
    const seen = recordTrails(t, ['b', 'c']);
    t.source.set({
      held: { document: t.document, readOnlyRaw: null },
      reader: readerOn(t.document, 'a'),
    });
    await settle();
    expect(seen.length).toBeGreaterThan(0);
    for (const { trails } of seen) {
      for (const trail of [trails.b, trails.c]) if (trail) expect(trail).not.toContain('precrease');
    }
    expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'ok' });
    expect({ b: t.trailOf('b'), c: t.trailOf('c') }).toEqual(before);
  });

  it('never shows a step it moved at a state of its other path, undone or redone once replayed', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    const before = { b: t.trailOf('b'), c: t.trailOf('c') };
    const outcome = await t.session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    await settle();
    const inserted = t.source.read();
    const after = { b: t.trailOf('b'), c: t.trailOf('c') };

    // Undone once the replay of the insert has run: b and c fold from a again.
    const undone = recordTrails(t, ['b', 'c']);
    t.source.set({
      held: { document: t.document, readOnlyRaw: null },
      reader: readerOn(t.document, 'a'),
    });
    await settle();
    expect(undone.length).toBeGreaterThan(0);
    for (const { trails } of undone) {
      for (const trail of [trails.b, trails.c]) {
        if (trail) expect(trail).not.toContain('precrease');
        if (trail) expect(trail).not.toContain('released');
      }
    }
    expect({ b: t.trailOf('b'), c: t.trailOf('c') }).toEqual(before);

    // Redone once the replay of the undo has run: b and c fold from X again.
    const redone = recordTrails(t, ['b', 'c']);
    t.source.set({ held: inserted.held, reader: inserted.reader });
    await settle();
    expect(redone.length).toBeGreaterThan(0);
    for (const { trails } of redone) {
      for (const trail of [trails.b, trails.c]) {
        if (trail) expect(trail).toContain('precrease');
        if (trail) expect(trail).not.toContain('released');
      }
    }
    expect({ b: t.trailOf('b'), c: t.trailOf('c') }).toEqual(after);
  });
});

describe('insertStep: the review', () => {
  it('asks first when a step after X folds differently, and writes it on confirmInsert', async () => {
    const t = setup({ engine: { moved: MOVES_B } });
    t.session.retain();
    await settle();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'review');
    expect(t.snapshot().insert).toMatchObject({
      status: 'review',
      after: 'a',
      before: 'b',
      op: CREASE,
      done: 2,
      total: 2,
      report: { path: { broken: null, differs: ['b'] } },
    });
    expect(t.source.inserts).toHaveLength(0);
    // A review offers no Replace: nothing broke (D8).
    expect(t.session.replaceInsert()).toBe(false);
    expect(t.session.confirmInsert()).toBe(true);
    const outcome = await inserting;
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(t.session.confirmInsert()).toBe(false);
    expect(t.source.replaces).toHaveLength(0);

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'ok' });
  });

  it('asks first when a step after X could not be checked: neither written at once nor failed (D8)', async () => {
    // A fold X moves the paper under every later step, so each is measured from its parent; with
    // more creases than that compares, none can be checked.
    const fold = valleyAt(0.9);
    const t = setup({
      engine: { moved: (trail) => trail.includes('valley@0.9'), creases: () => 700 },
    });
    t.session.retain();
    await settle();
    const phases: string[] = [];
    t.session.store.subscribe(({ insert }) => phases.push(insert.status));

    const inserting = t.session.insertStep(fold);
    const asked = await Promise.race([
      until(t.session, 'review').then(() => 'review'),
      until(t.session, 'failed').then(() => 'failed'),
      inserting.then((outcome) => outcome.status),
    ]);
    expect(asked).toBe('review');
    expect(t.snapshot().insert).toMatchObject({
      status: 'review',
      op: fold,
      report: { path: { broken: null, differs: [], unchecked: ['b', 'c'] } },
    });
    expect(t.source.inserts).toHaveLength(0);
    // Nothing broke: there is no Replace to offer.
    expect(t.session.replaceInsert()).toBe(false);
    expect(t.session.confirmInsert()).toBe(true);
    await expect(inserting).resolves.toMatchObject({
      status: 'inserted',
      report: { path: { unchecked: ['b', 'c'] } },
    });
    expect(t.source.inserts).toHaveLength(1);
    expect(t.source.replaces).toHaveLength(0);
    expect(phases).not.toContain('failed');
  });

  it('writes a step that was OK and folds differently as it folds now, so it stays OK; a step changed before keeps its own expect (D9)', async () => {
    const landedAt = (...labels: string[]) => fakeFoldFingerprint([SHEET, ...labels]);
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25), { expect: landedAt('valley@0.5', 'valley@0.25') }),
      step('c', 'b', valleyAt(0.75), { expect: 'fs1:00000000000000ff' }),
    ]);
    const t = setup({ document, engine: { moved: MOVES_B } });
    t.session.retain();
    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'changed' });

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'review');
    expect(t.snapshot().insert).toMatchObject({ report: { path: { differs: ['b'] } } });
    t.session.confirmInsert();
    const outcome = await inserting;
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    const written = new Map(t.snapshot().sequence!.steps.map((node) => [node.id, node]));
    expect(written.get('b')).toMatchObject({
      expect: landedAt('valley@0.5', 'precrease', 'valley@0.25'),
    });
    expect(written.get('c')).toMatchObject({ expect: 'fs1:00000000000000ff' });

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'changed' });
  });

  it('writes the steps it could not check as they land now, so they stay OK (D9)', async () => {
    const landedAt = (...labels: string[]) => fakeFoldFingerprint([SHEET, ...labels]);
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25), { expect: landedAt('valley@0.5', 'valley@0.25') }),
      step('c', 'b', valleyAt(0.75), {
        expect: landedAt('valley@0.5', 'valley@0.25', 'valley@0.75'),
      }),
    ]);
    const fold = valleyAt(0.9);
    const t = setup({
      document,
      engine: { moved: (trail) => trail.includes('valley@0.9'), creases: () => 700 },
    });
    t.session.retain();
    await settle();

    const inserting = t.session.insertStep(fold);
    await until(t.session, 'review');
    expect(t.snapshot().insert).toMatchObject({ report: { path: { unchecked: ['b', 'c'] } } });
    t.session.confirmInsert();
    const outcome = await inserting;
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    const written = new Map(t.snapshot().sequence!.steps.map((node) => [node.id, node.expect]));
    expect([written.get('b'), written.get('c')]).toEqual([
      landedAt('valley@0.5', 'valley@0.9', 'valley@0.25'),
      landedAt('valley@0.5', 'valley@0.9', 'valley@0.25', 'valley@0.75'),
    ]);

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'ok' });
  });

  it('discards it on cancelInsert, releasing what it landed, the preview it came from left on screen', async () => {
    const t = setup({ engine: { moved: MOVES_B } });
    t.session.retain();
    await settle();
    const preview = await t.session.preview(CREASE);
    if (preview.status !== 'landed') throw new Error(preview.status);
    await settle();
    const live = t.engine().live();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'review');
    expect(t.engine().live()).toBeGreaterThan(live);
    expect(t.session.cancelInsert()).toBe(true);
    await expect(inserting).resolves.toEqual({
      status: 'cancelled',
      by: 'user',
      during: 'review',
    });
    expect(t.session.cancelInsert()).toBe(false);

    await settle();
    expect(t.source.inserts).toHaveLength(0);
    expect(t.snapshot().sequence).toBe(t.document);
    expect(t.snapshot()).toMatchObject({
      insert: { status: 'idle' },
      pending: { status: 'landed', state: preview.state },
    });
    expect(t.engine().live()).toBe(live);
  });
});

describe('insertStep: a failed insert (D8)', () => {
  it('fails when a step on the path no longer folds, and asks before it writes anything', async () => {
    const t = setup({ engine: { refuse: BREAKS_C } });
    t.session.retain();
    await settle();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'failed');
    expect(t.snapshot().insert).toMatchObject({
      status: 'failed',
      after: 'a',
      before: 'b',
      op: CREASE,
      done: 2,
      total: 2,
      report: { path: { broken: { id: 'c' } } },
      failure: { cause: 'broken', deletes: { path: ['b', 'c'], branches: 0 } },
    });
    expect([t.source.inserts, t.source.replaces]).toEqual([[], []]);
    expect(t.session.cancelInsert()).toBe(true);
    await expect(inserting).resolves.toEqual({ status: 'cancelled', by: 'user', during: 'failed' });
    expect([t.source.inserts, t.source.replaces]).toEqual([[], []]);
  });

  it('inserts anyway on confirmInsert, the steps before the break kept as they folded again', async () => {
    const t = setup({ engine: { refuse: BREAKS_C } });
    t.session.retain();
    await settle();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'failed');
    expect(t.session.confirmInsert()).toBe(true);
    const outcome = await inserting;
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(t.session.confirmInsert()).toBe(false);
    expect(t.source.replaces).toHaveLength(0);
    // The step that broke is no longer shown at its state from before the insert.
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'pending' });

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'broken' });
  });

  it('replaces the steps after the one on screen on replaceInsert: X the last step, the cursor on it, folded once', async () => {
    const t = setup({ engine: { refuse: BREAKS_C } });
    t.session.retain();
    await settle();
    const preview = await t.session.preview(CREASE);
    if (preview.status !== 'landed') throw new Error(preview.status);
    await settle();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'failed');
    const folded = steps(t.engine()).length;
    expect(t.session.replaceInsert()).toBe(true);
    const outcome = await inserting;
    if (outcome.status !== 'replaced') throw new Error(JSON.stringify(outcome));
    const xPrint = fakeFoldFingerprint([SHEET, 'valley@0.5', 'precrease']);
    expect(outcome).toMatchObject({
      fingerprint: xPrint,
      failure: { cause: 'broken', deletes: { path: ['b', 'c'], branches: 0 } },
    });
    expect(t.session.replaceInsert()).toBe(false);
    expect(t.source.inserts).toHaveLength(0);
    expect(t.source.replaces).toEqual([
      { draft: { after: 'a', before: 'b', op: CREASE, expect: xPrint }, id: outcome.stepId },
    ]);
    // b and c are gone; X is the last step, the cursor on it, shown at once at the state it landed.
    const shown = t.snapshot();
    expect(shown.sequence?.steps.map((node) => [node.id, node.parent])).toEqual([
      ['a', null],
      [outcome.stepId, 'a'],
    ]);
    expect([shown.cursor, shown.activePath]).toEqual([outcome.stepId, ['a', outcome.stepId]]);
    expect(shown.insert).toEqual({ status: 'idle' });
    expect(shown.nodes.get(outcome.stepId)?.state).toEqual(preview.state);
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok' });

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok' });
    // X landed once, for the preview: nothing was folded again to show it.
    expect(steps(t.engine())).toHaveLength(folded);
    // Nothing the refold landed is left: only X holds the crease.
    expect(liveTrails(t.engine()).filter((trail) => trail.includes('precrease'))).toEqual([
      [SHEET, 'valley@0.5', 'precrease'],
    ]);
    for (const engine of t.engines()) expect(t.strays(engine)).toEqual([]);
    // The next step is appended after X, at the path's tip.
    expect((await t.session.commitStep(valleyAt(0.9))).status).toBe('committed');
  });

  it('keeps the other branches at the step on screen, and deletes those leaving the steps it replaces', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
      step('s', 'b', valleyAt(0.875)),
      step('o', 'a', valleyAt(0.125)),
    ]);
    const t = setup({ document, engine: { refuse: BREAKS_C } });
    // The path a → b → c, read from a: X goes in before b.
    t.source.set({ reader: withFoldCursor(readerOn(document, 'c'), document, 'a') });
    t.session.retain();
    await settle();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'failed');
    expect(t.snapshot().insert).toMatchObject({
      failure: { cause: 'broken', deletes: { path: ['b', 'c'], branches: 1 } },
    });
    t.session.replaceInsert();
    const outcome = await inserting;
    if (outcome.status !== 'replaced') throw new Error(JSON.stringify(outcome));
    // s went with b, under it; o, another branch at a, stays. X takes b's place among a's children.
    expect(t.snapshot().sequence?.steps.map((node) => node.id)).toEqual(['a', outcome.stepId, 'o']);
    expect(t.snapshot().activePath).toEqual(['a', outcome.stepId]);
  });

  it.each([
    { x: 'the preview’s', previewed: true },
    { x: 'its own', previewed: false },
  ])(
    'fails, offering only Replace, when the refold finds a step it cannot write, and gives back $x X on Cancel',
    async ({ previewed }) => {
      // c as a tool might have handed it over, with a key the file does not write: pinned at
      // its state, it is re-pinned on top of X, and that re-pin the file would not keep.
      const unkept = { ...valleyAt(0.75), closure: 'refuse' } as unknown as FoldOp;
      const document = sequenceOf([
        step('a', null, valleyAt(0.5)),
        step('b', 'a', valleyAt(0.25)),
        step('c', 'b', unkept, {
          expect: fakeFoldFingerprint([SHEET, 'valley@0.5', 'valley@0.25', 'valley@0.75']),
        }),
      ]);
      const t = setup({ document });
      t.session.retain();
      await settle();
      expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'ok' });
      const preview = previewed ? await t.session.preview(CREASE) : null;
      if (preview && preview.status !== 'landed') throw new Error(preview.status);
      await settle();
      const live = t.engine().live();
      const published: string[][] = [];
      t.session.store.subscribe(({ insert }) => {
        if (insert.status !== 'idle') published.push([...insert.nodes.keys()]);
      });

      const inserting = t.session.insertStep(CREASE);
      await until(t.session, 'failed');
      expect(t.snapshot().insert).toMatchObject({
        status: 'failed',
        report: null,
        failure: { cause: 'refused', deletes: { path: ['b', 'c'], branches: 0 } },
      });
      // b was shown refolded before c was reached; the walk let go of it, and the failure shows none.
      expect(published.slice(-2)).toEqual([['b'], []]);
      // Nothing was folded again to write: Insert anyway is no answer, Replace and Cancel are.
      expect(t.session.confirmInsert()).toBe(false);
      expect(t.session.cancelInsert()).toBe(true);
      await expect(inserting).resolves.toEqual({
        status: 'cancelled',
        by: 'user',
        during: 'failed',
      });
      expect(t.snapshot().insert).toEqual({ status: 'idle' });
      expect([t.source.inserts, t.source.replaces]).toEqual([[], []]);

      await settle();
      // Nothing the insert landed is left but the preview's X, still on screen.
      expect(t.engine().live()).toBe(live);
      expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'ok' });
      if (preview?.status !== 'landed') return;
      expect(t.snapshot().pending).toMatchObject({ status: 'landed', state: preview.state });
      // Given back, not kept: the tool letting go of its preview lets go of X.
      t.session.cancel();
      await settle();
      expect(t.engine().trail(preview.state.id)).toBeUndefined();
      expect(t.engine().live()).toBe(live - 1);
    }
  );

  it('writes Replace where the refold could not keep X there', async () => {
    const unkept = { ...valleyAt(0.75), closure: 'refuse' } as unknown as FoldOp;
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', unkept, {
        expect: fakeFoldFingerprint([SHEET, 'valley@0.5', 'valley@0.25', 'valley@0.75']),
      }),
    ]);
    const t = setup({ document });
    t.session.retain();
    await settle();

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'failed');
    expect(t.session.replaceInsert()).toBe(true);
    const outcome = await inserting;
    expect(outcome).toMatchObject({ status: 'replaced', failure: { cause: 'refused' } });
    expect(t.snapshot().sequence?.steps.map((node) => node.parent)).toEqual([null, 'a']);
    await settle();
    expect(Object.values(t.statuses())).toEqual(['ok', 'ok']);
  });

  it('writes nothing, and lets every state go, when Replace finds the document moved on', async () => {
    const t = setup({ engine: { refuse: BREAKS_C } });
    t.session.retain();
    await settle();
    const live = t.engine().live();
    vi.spyOn(t.source, 'replace').mockReturnValue(null);

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'failed');
    t.session.replaceInsert();
    await expect(inserting).resolves.toEqual({ status: 'stale' });
    await settle();
    expect(t.engine().live()).toBe(live);
    expect(t.snapshot().sequence).toBe(t.document);
    expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'ok' });
    expect(t.snapshot().insert).toEqual({ status: 'idle' });
  });
});

describe('insertStep: stopped before it writes', () => {
  const STOPS: {
    what: string;
    by: 'user' | 'change' | 'engine';
    /** The session's linger, for a stop that keeps the engine a while. */
    linger?: number;
    /** `release` lets go of the surface's hold on the session. */
    act: (t: Setup, release: () => void) => void;
  }[] = [
    {
      what: 'a change to the document',
      by: 'change',
      act: (t) =>
        t.source.set({
          held: { document: setFoldStepNote(t.document, 'c', 'Fold it.'), readOnlyRaw: null },
        }),
    },
    {
      what: 'a move of the cursor',
      by: 'change',
      act: (t) => t.source.set({ reader: readerOn(t.document, 'b') }),
    },
    { what: 'a new load', by: 'change', act: (t) => t.source.set({ loadId: 2 }) },
    { what: 'the engine going', by: 'engine', act: (t) => t.runtime.lose('crashed') },
    { what: 'dispose', by: 'engine', act: (t) => t.session.dispose() },
    { what: 'the last surface letting go', by: 'engine', act: (_t, release) => release() },
    {
      what: 'the last surface letting go, the engine kept a while',
      by: 'engine',
      linger: 60_000,
      act: (_t, release) => release(),
    },
    { what: 'cancelInsert', by: 'user', act: (t) => void t.session.cancelInsert() },
  ];

  describe.each(['refolding', 'review', 'failed'] as const)('during %s', (during) => {
    const ENGINES = { refolding: {}, review: { moved: MOVES_B }, failed: { refuse: BREAKS_C } };
    it.each(STOPS)('stops on $what', async ({ by, linger, act }) => {
      const t = setup({ engine: ENGINES[during], linger });
      const release = t.session.retain();
      await settle();
      const live = t.engine().live();
      if (during === 'refolding') holdWhenRefolding(t);

      const inserting = t.session.insertStep(CREASE);
      await until(t.session, during);
      act(t, release);
      await t.runtime.open();
      await expect(inserting).resolves.toEqual({ status: 'cancelled', by, during });
      expect(t.source.inserts).toHaveLength(0);
      expect(t.snapshot().insert).toEqual({ status: 'idle' });

      await settle();
      // Every state it landed went back, X's and the refold's, to the engine that held it when
      // that engine is still there, and once; an engine started since is told of none of them.
      expect(liveTrails(t.engine()).filter((trail) => trail.includes('precrease'))).toEqual([]);
      for (const engine of t.engines()) expect(t.strays(engine)).toEqual([]);
      for (const node of t.snapshot().nodes.values()) {
        if (node.state) expect(t.engine().trail(node.state.id)).toBeDefined();
      }
      if (by === 'user') expect(t.engine().live()).toBe(live);
    });
  });

  it('gives X back to the preview it came from when stopped mid-refold', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    const preview = await t.session.preview(CREASE);
    if (preview.status !== 'landed') throw new Error(preview.status);
    holdWhenRefolding(t);

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'refolding');
    expect(t.snapshot().insert).toMatchObject({ stepId: expect.any(String), state: preview.state });
    t.session.cancelInsert();
    await t.runtime.open();
    await expect(inserting).resolves.toEqual({
      status: 'cancelled',
      by: 'user',
      during: 'refolding',
    });
    expect(t.snapshot().pending).toMatchObject({ status: 'landed', state: preview.state });
    expect(t.engine().trail(preview.state.id)).toEqual([SHEET, 'valley@0.5', 'precrease']);
  });

  it('stops, and reports nothing, when a query finds a state gone and the session lands every state again', async () => {
    const reportError = vi.fn();
    const t = setup({ reportError });
    t.session.retain();
    await settle();
    holdWhenRefolding(t);

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'refolding');
    // A surface asks about a state the engine says it does not hold (`reland`).
    const gone = { code: 'unknown_state', message: 'no state' };
    const asked = t.session.withState(t.snapshot().nodes.get('a')!.state!, () =>
      Promise.reject(gone)
    );
    await t.runtime.open();
    await expect(asked).resolves.toEqual({ status: 'unavailable', reason: 'no-state' });
    await expect(inserting).resolves.toEqual({
      status: 'cancelled',
      by: 'engine',
      during: 'refolding',
    });
    expect(reportError).not.toHaveBeenCalled();
    expect(t.source.inserts).toHaveLength(0);

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'ok' });
    expect(liveTrails(t.engine()).filter((trail) => trail.includes('precrease'))).toEqual([]);
  });

  it('is busy for a commit or another insert while it runs', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    // A step another tool landed after the step on screen, to commit as it landed.
    const a = t.snapshot().nodes.get('a')!.state!;
    const answer = t.engine().step(a.id, valleyAt(0.9));
    if (answer.status !== 'ok') throw new Error(answer.refusal.code);
    const landed: FoldLandedStep = {
      state: { generation: a.generation, id: answer.state },
      parent: a,
      op: valleyAt(0.9),
      fingerprint: answer.fingerprint,
      summary: answer.summary,
    };
    holdWhenRefolding(t);

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'refolding');
    const busy = { status: 'unavailable', reason: 'busy' };
    await expect(t.session.commitStep(valleyAt(0.9))).resolves.toEqual(busy);
    await expect(t.session.commitLanded(landed)).resolves.toEqual(busy);
    await expect(t.session.insertStep(CREASE)).resolves.toEqual(busy);
    await t.runtime.open();
    expect((await inserting).status).toBe('inserted');
    // The step it would not commit is let go.
    expect(t.engine().trail(answer.state)).toBeUndefined();
    // Free again: a commit at the path's tip is made (D7: only there).
    t.source.set({ reader: readerOn(t.snapshot().sequence!, t.snapshot().activePath.at(-1)!) });
    await settle();
    expect((await t.session.commitStep(valleyAt(0.9))).status).toBe('committed');
  });
});

describe('insertStep: nothing written', () => {
  it('gives a refused X as refused, shown as the preview’s refusal is', async () => {
    const t = setup({
      engine: { refuse: (op) => (op.kind === 'precrease' ? 'nothing_stays' : null) },
    });
    t.session.retain();
    await settle();
    const outcome = await t.session.insertStep(CREASE);
    expect(outcome).toMatchObject({
      status: 'refused',
      refused: { refusal: { code: 'nothing_stays' } },
    });
    expect(t.snapshot().pending.status).toBe('refused');
    expect(t.source.inserts).toHaveLength(0);
  });

  it('blocks a Repeat not yet prepared, and a cursor with no step after it', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    // Known only by its kind, its entries not prepared yet: no step at all.
    const unprepared: FoldRepeatOp = { ...REPEAT_X, steps: [] };
    await expect(t.session.insertStep(unprepared)).resolves.toEqual({
      status: 'blocked',
      code: 'insert_not_insertable',
    });
    expect(t.engine().log.filter((call) => call.startsWith('step:repeat'))).toEqual([]);
    t.source.set({ reader: readerOn(t.document, 'c') });
    await settle();
    await expect(t.session.insertStep(CREASE)).resolves.toEqual({
      status: 'blocked',
      code: 'insert_target_moved',
    });
    expect(t.source.inserts).toHaveLength(0);
  });

  it('blocks an insert before a step a newer build wrote', async () => {
    const locked: FoldLockedStep = {
      id: 'l',
      parent: 'a',
      unknown: { id: 'l', parent: 'a', op: { kind: 'sink' } },
    };
    const t = setup({ document: sequenceOf([step('a', null, valleyAt(0.5)), locked]) });
    t.session.retain();
    await settle();
    await expect(t.session.insertStep(CREASE)).resolves.toEqual({
      status: 'blocked',
      code: 'insert_locked_later',
    });
  });

  it('writes nothing, and lets every state go, when the write finds the document moved on', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    const live = t.engine().live();
    vi.spyOn(t.source, 'insert').mockReturnValue(null);

    await expect(t.session.insertStep(CREASE)).resolves.toEqual({ status: 'stale' });
    await settle();
    expect(t.engine().live()).toBe(live);
    expect(t.snapshot().sequence).toBe(t.document);
    expect(t.statuses()).toEqual({ a: 'ok', b: 'ok', c: 'ok' });
    expect(t.snapshot().insert).toEqual({ status: 'idle' });
  });

  it('gives a replay that failed as failed', async () => {
    const t = setup({
      engine: {
        fail: (op) => (foldOpLabel(op) === 'valley@0.75' ? { code: 'boom', message: 'no' } : null),
      },
    });
    t.session.retain();
    await settle();
    await expect(t.session.insertStep(CREASE)).resolves.toMatchObject({
      status: 'failed',
      error: { code: 'boom' },
    });
  });
});

describe('insertStep: the store told an insert is busy', () => {
  const ENDINGS: {
    ending: string;
    engine?: FakeFoldEngineOptions;
    /** Run the insert to its end, as far as the store is told: busy, then not. */
    run: (t: Setup) => Promise<unknown>;
  }[] = [
    { ending: 'inserted', run: (t) => t.session.insertStep(CREASE) },
    {
      ending: 'replaced',
      engine: { refuse: BREAKS_C },
      run: async (t) => {
        const inserting = t.session.insertStep(CREASE);
        await until(t.session, 'failed');
        t.session.replaceInsert();
        await expect(inserting).resolves.toMatchObject({ status: 'replaced' });
      },
    },
    {
      ending: 'cancelled while it waits for the replay',
      run: async (t) => {
        t.runtime.hold();
        const inserting = t.session.insertStep(CREASE);
        await settle();
        // Busy from the start, though the slot is still idle.
        expect(t.snapshot().insert).toEqual({ status: 'idle' });
        expect(t.source.insertBusies).toEqual([true]);
        t.session.cancelInsert();
        await t.runtime.open();
        return inserting;
      },
    },
    {
      ending: 'refused',
      engine: { refuse: (op) => (op.kind === 'precrease' ? 'nothing_stays' : null) },
      run: (t) => t.session.insertStep(CREASE),
    },
    { ending: 'blocked', run: (t) => t.session.insertStep(valleyAt(0.9)) },
    {
      ending: 'failed',
      engine: {
        fail: (op) => (foldOpLabel(op) === 'valley@0.75' ? { code: 'boom', message: 'no' } : null),
      },
      run: (t) => t.session.insertStep(CREASE),
    },
    {
      ending: 'stale',
      run: (t) => {
        vi.spyOn(t.source, 'insert').mockReturnValue(null);
        return t.session.insertStep(CREASE);
      },
    },
    {
      ending: 'thrown by its write',
      run: async (t) => {
        vi.spyOn(t.source, 'insert').mockImplementation(() => {
          throw new Error('the write failed');
        });
        await expect(t.session.insertStep(CREASE)).rejects.toThrow('the write failed');
      },
    },
  ];

  it.each(ENDINGS)('says busy as it starts, and not busy once $ending', async ({ engine, run }) => {
    const t = setup({ engine });
    t.session.retain();
    await settle();
    await run(t);
    expect(t.source.insertBusies).toEqual([true, false]);
  });

  it('says nothing when it cannot start beside a commit, nor when another insert asks while it runs', async () => {
    // A commit is made at the path's tip (D7).
    const t = setup({ cursor: 'c' });
    t.session.retain();
    await settle();
    // A commit waiting on the engine.
    t.runtime.hold();
    const committing = t.session.commitStep(valleyAt(0.9));
    await expect(t.session.insertStep(CREASE)).resolves.toEqual({
      status: 'unavailable',
      reason: 'busy',
    });
    expect(t.source.insertBusies).toEqual([]);
    await t.runtime.open();
    expect((await committing).status).toBe('committed');
    await settle();

    // A second insert while one refolds leaves the first one's flag as it is.
    t.source.set({ reader: readerOn(t.snapshot().sequence!, 'a') });
    await settle();
    holdWhenRefolding(t);
    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'refolding');
    await expect(t.session.insertStep(CREASE)).resolves.toEqual({
      status: 'unavailable',
      reason: 'busy',
    });
    expect(t.source.insertBusies).toEqual([true]);
    await t.runtime.open();
    expect((await inserting).status).toBe('inserted');
    expect(t.source.insertBusies).toEqual([true, false]);
  });

  it('says not busy even when the publish of the insert ending throws', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    holdWhenRefolding(t);
    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'refolding');
    // A listener that fails as the slot goes back to idle.
    const unsubscribe = t.session.store.subscribe(({ insert }) => {
      if (insert.status !== 'idle') return;
      unsubscribe();
      throw new Error('a listener failed');
    });
    const ended = expect(inserting).rejects.toThrow('a listener failed');
    t.session.cancelInsert();
    await t.runtime.open();
    await ended;
    expect(t.source.insertBusies).toEqual([true, false]);
  });
});

describe('insertStep over the Fold slice', () => {
  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  });

  it('writes one undo step, Insert step, the cursor on X', async () => {
    const document = straight();
    useWorkspaceStore
      .getState()
      .installFoldSequences([{ document, readOnlyRaw: null }], readerOn(document, 'a'));
    const runtime = inProcessFoldRuntime(() => fakeFoldEngine({ flatPoses: true }));
    const session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime,
    });
    sessions.push(session);
    session.retain();
    await settle();
    const before = useWorkspaceStore.getState().foldHistory.past.length;

    const outcome = await session.insertStep(CREASE);
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    const state = useWorkspaceStore.getState();
    expect(state.foldHistory.past).toHaveLength(before + 1);
    expect(state.foldHistory.past.at(-1)?.label).toBe('Insert step');
    expect(state.foldReader?.cursor).toBe(outcome.stepId);
    expect(session.store.getState().cursor).toBe(outcome.stepId);

    await settle();
    expect([...session.store.getState().nodes.values()].map((node) => node.status)).toEqual([
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('writes Replace as one undo step, Replace steps, the cursor on X; undone the steps come back, redone they go (D8)', async () => {
    const document = straight();
    useWorkspaceStore
      .getState()
      .installFoldSequences([{ document, readOnlyRaw: null }], readerOn(document, 'a'));
    const runtime = inProcessFoldRuntime(() =>
      fakeFoldEngine({ flatPoses: true, refuse: BREAKS_C })
    );
    const session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime,
    });
    sessions.push(session);
    session.retain();
    await settle();
    const before = useWorkspaceStore.getState().foldHistory.past.length;

    const inserting = session.insertStep(CREASE);
    await until(session, 'failed');
    expect(session.replaceInsert()).toBe(true);
    const outcome = await inserting;
    if (outcome.status !== 'replaced') throw new Error(JSON.stringify(outcome));
    const state = useWorkspaceStore.getState();
    expect(state.foldHistory.past).toHaveLength(before + 1);
    expect(state.foldHistory.past.at(-1)?.label).toBe('Replace steps');
    expect(state.foldReader?.cursor).toBe(outcome.stepId);
    const shown = () => {
      const snapshot = session.store.getState();
      return {
        steps: snapshot.sequence?.steps.map((node) => node.id),
        cursor: snapshot.cursor,
        statuses: [...snapshot.nodes.values()].map((node) => node.status),
      };
    };
    await settle();
    expect(shown()).toEqual({
      steps: ['a', outcome.stepId],
      cursor: outcome.stepId,
      statuses: ['ok', 'ok'],
    });

    expect(useWorkspaceStore.getState().undoFold()).toBe(true);
    await settle();
    expect(shown()).toEqual({ steps: ['a', 'b', 'c'], cursor: 'a', statuses: ['ok', 'ok', 'ok'] });

    expect(useWorkspaceStore.getState().redoFold()).toBe(true);
    await settle();
    expect(shown()).toEqual({
      steps: ['a', outcome.stepId],
      cursor: outcome.stepId,
      statuses: ['ok', 'ok'],
    });
  });
});

describe('the insert gate and run', () => {
  it('settles once', async () => {
    const gate = createFoldInsertGate();
    expect(gate.settle('confirm')).toBe(true);
    expect(gate.settle('cancel')).toBe(false);
    await expect(gate.wait()).resolves.toBe('confirm');
  });

  it('wakes what the run waits on when it is stopped, and stops once', async () => {
    const run = createFoldInsertRun();
    const listeners = new Set<() => void>();
    const waiting = run.until(
      () => false,
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }
    );
    const stopped = vi.fn();
    run.onCancel(stopped);
    expect(run.cancel('change')).toBe(true);
    expect(run.cancel('user')).toBe(false);
    await expect(waiting).resolves.toBe(false);
    expect(listeners.size).toBe(0);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(run).toMatchObject({ cancelled: 'change', during: 'refolding' });
    await expect(run.ask('review', ['confirm'])).resolves.toBe('cancel');
    expect(run.answer('confirm')).toBe(false);
  });

  it('answers its review with confirm, once', async () => {
    const run = createFoldInsertRun();
    expect(run.answer('confirm')).toBe(false);
    const answer = run.ask('review', ['confirm']);
    expect(run.during).toBe('review');
    // The review takes no Replace: only a failed insert offers it (D8).
    expect(run.answer('replace')).toBe(false);
    expect(run.answer('confirm')).toBe(true);
    expect(run.answer('confirm')).toBe(false);
    await expect(answer).resolves.toBe('confirm');
  });

  it('answers a failure with what it takes, once: Replace, or Insert anyway where the refold ran (D8)', async () => {
    const broken = createFoldInsertRun();
    const replaced = broken.ask('failed', ['confirm', 'replace']);
    expect(broken.during).toBe('failed');
    expect(broken.answer('replace')).toBe(true);
    expect(broken.answer('confirm')).toBe(false);
    await expect(replaced).resolves.toBe('replace');

    // Refused, nothing was folded again: Insert anyway is no answer.
    const refused = createFoldInsertRun();
    const answer = refused.ask('failed', ['replace']);
    expect(refused.answer('confirm')).toBe(false);
    expect(refused.cancel('user')).toBe(true);
    await expect(answer).resolves.toBe('cancel');
    expect(refused).toMatchObject({ cancelled: 'user', during: 'failed' });
  });
});

describe('foldInsertNext: what an insert does once its refold has ended (D3, D8)', () => {
  const report = (
    path: Partial<FoldRebaseReport['path']> = {},
    offPath: Partial<FoldRebaseReport['offPath']> = {}
  ): FoldRebaseReport => ({
    path: { broken: null, differs: [], unchecked: [], stopsAt: null, ...path },
    offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0, ...offPath },
    total: 2,
  });
  const done = (found = report()) => ({ status: 'done' as const, report: found });
  const broken = report({ broken: { id: 'c', code: 'layer_order', after: 1 } });

  it('writes a clean refold at once, and asks about any change first', () => {
    expect(foldInsertNext(done(), true)).toEqual({ next: 'write' });
    expect(foldInsertNext(done(report({ differs: ['c'] })), true)).toEqual({ next: 'review' });
    expect(foldInsertNext(done(report({ stopsAt: 'c' })), false)).toEqual({ next: 'review' });
  });

  it('asks about a step it could not check, on the path or another branch, and never fails for one (D8)', () => {
    for (const replaceable of [true, false]) {
      expect(foldInsertNext(done(report({ unchecked: ['c'] })), replaceable)).toEqual({
        next: 'review',
      });
      expect(foldInsertNext(done(report({}, { uncheckedBranches: 1 })), replaceable)).toEqual({
        next: 'review',
      });
    }
    // Beside a step that broke, it is the break that fails it.
    expect(foldInsertNext(done(report({ ...broken.path, unchecked: ['b'] })), true)).toEqual({
      next: 'fail',
      cause: 'broken',
    });
  });

  it('fails where a step on the path breaks and Replace can write the step; else asks in the review', () => {
    expect(foldInsertNext(done(broken), true)).toEqual({ next: 'fail', cause: 'broken' });
    expect(foldInsertNext(done(broken), false)).toEqual({ next: 'review' });
  });

  it('fails a refold that could not keep the step where Replace can write it, and blocks any other refusal', () => {
    const refused = (code: FoldInsertRefusalCode) => ({ status: 'refused' as const, code });
    expect(foldInsertNext(refused('insert_not_insertable'), true)).toEqual({
      next: 'fail',
      cause: 'refused',
    });
    expect(foldInsertNext(refused('insert_not_insertable'), false)).toEqual({
      next: 'block',
      code: 'insert_not_insertable',
    });
    for (const code of ['insert_target_moved', 'insert_locked_later'] as const)
      expect(foldInsertNext(refused(code), true)).toEqual({ next: 'block', code });
  });
});
