/**
 * Insert as the Fold session runs it, over the fake engine and a document in
 * memory (the Fold slice for its undo step): X folded from the step on
 * screen and put in before the next step, every step after it folded again
 * and shown at its new state at once, the replay that follows folding none of
 * them twice; the review a change asks; every way of stopping one before it
 * writes; and the outcomes that write nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  FoldPrecreaseOp,
  FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { setFoldStepNote } from '../document/foldSequenceEdits';
import { createFoldSession, type FoldSession } from './foldSession';
import {
  fakeFoldEngine,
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
}: {
  document?: FoldSequenceDocument;
  cursor?: string | null;
  engine?: FakeFoldEngineOptions;
} = {}) {
  const engines: FakeFoldEngine[] = [];
  const runtime = inProcessFoldRuntime(() => {
    const made = fakeFoldEngine({ flatPoses: true, ...engine });
    engines.push(made);
    return made;
  });
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: readerOn(document, cursor),
  });
  const session = createFoldSession({ document: source, runtime });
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
  it('asks first when a step after X breaks, and writes it on confirmInsert', async () => {
    const t = setup({ engine: { refuse: BREAKS_C } });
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
      report: { path: { broken: { id: 'c' } } },
    });
    expect(t.source.inserts).toHaveLength(0);
    expect(t.session.confirmInsert()).toBe(true);
    const outcome = await inserting;
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(t.session.confirmInsert()).toBe(false);
    // The step that broke is no longer shown at its state from before the insert.
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'pending' });

    await settle();
    expect(t.statuses()).toEqual({ a: 'ok', [outcome.stepId]: 'ok', b: 'ok', c: 'broken' });
  });

  it('discards it on cancelInsert, releasing what it landed, the preview it came from left on screen', async () => {
    const t = setup({ engine: { refuse: BREAKS_C } });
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

describe('insertStep: stopped before it writes', () => {
  const STOPS: { what: string; by: 'user' | 'change' | 'engine'; act: (t: Setup) => void }[] = [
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
    { what: 'cancelInsert', by: 'user', act: (t) => void t.session.cancelInsert() },
  ];

  describe.each(['refolding', 'review'] as const)('during %s', (during) => {
    it.each(STOPS)('stops on $what', async ({ by, act }) => {
      const t = setup({ engine: during === 'review' ? { refuse: BREAKS_C } : {} });
      t.session.retain();
      await settle();
      const live = t.engine().live();
      if (during === 'refolding') holdWhenRefolding(t);

      const inserting = t.session.insertStep(CREASE);
      await until(t.session, during);
      act(t);
      await t.runtime.open();
      await expect(inserting).resolves.toEqual({ status: 'cancelled', by, during });
      expect(t.source.inserts).toHaveLength(0);
      expect(t.snapshot().insert).toEqual({ status: 'idle' });
      // Every state it landed went back, X's and the refold's, to an engine still there.
      if (by === 'engine') return;
      await settle();
      expect(liveTrails(t.engine()).filter((trail) => trail.includes('precrease'))).toEqual([]);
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

  it('is busy for a commit or another insert while it runs', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    holdWhenRefolding(t);

    const inserting = t.session.insertStep(CREASE);
    await until(t.session, 'refolding');
    await expect(t.session.commitStep(valleyAt(0.9))).resolves.toEqual({
      status: 'unavailable',
      reason: 'busy',
    });
    await expect(t.session.insertStep(CREASE)).resolves.toEqual({
      status: 'unavailable',
      reason: 'busy',
    });
    await t.runtime.open();
    expect((await inserting).status).toBe('inserted');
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

  it('blocks an op that cannot go in, and a cursor with no step after it', async () => {
    const t = setup();
    t.session.retain();
    await settle();
    await expect(t.session.insertStep(valleyAt(0.9))).resolves.toEqual({
      status: 'blocked',
      code: 'insert_not_insertable',
    });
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
    await expect(run.review()).resolves.toBe('cancel');
    expect(run.confirm()).toBe(false);
  });

  it('answers its review with confirm, once', async () => {
    const run = createFoldInsertRun();
    expect(run.confirm()).toBe(false);
    const answer = run.review();
    expect(run.during).toBe('review');
    expect(run.confirm()).toBe(true);
    expect(run.confirm()).toBe(false);
    await expect(answer).resolves.toBe('confirm');
  });
});
