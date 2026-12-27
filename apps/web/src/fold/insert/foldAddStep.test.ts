/**
 * Adding a step from the step on screen, as every verb does it
 * (`implementation-plans/fold-insert-step.md`, D8): appended at the tip, put
 * in before the next step anywhere else, the session's answer passed on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toasts = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const tracked = vi.hoisted(() => ({ insertEnded: vi.fn() }));
vi.mock('../../analytics/trackFold', async (original) => ({
  ...(await original<typeof import('../../analytics/trackFold')>()),
  trackFoldInsertEnded: tracked.insertEnded,
}));

/** The gate's default reading of the session is never asked here. */
vi.mock('../../store/workspaceStore/foldSession', () => ({
  foldSession: () => {
    throw new Error('no session');
  },
}));

import { createStore } from 'zustand/vanilla';
import type { FoldRebaseReport } from '../document/foldRebase';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldCommitOutcome, FoldLandedStep } from '../session/foldSession';
import type { FoldInsertOutcome } from '../session/foldSessionInsert';
import { FOLD_IDLE, type FoldSessionSnapshot } from '../session/foldSessionState';
import { FOLD_TOOL_INITIAL, type FoldToolState } from '../tools/foldToolState';
import { addFoldStep, addLandedFoldStep, foldAddSession } from './foldAddStep';
import { foldInsertAsks, type FoldInsertAsker } from './foldInsertAsker';

const VALLEY = valleyAt(0.5);
const CLEAN: FoldRebaseReport = {
  path: { broken: null, differs: [], unchecked: [], stopsAt: null },
  offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
  total: 3,
};
const COMMITTED: FoldCommitOutcome = { status: 'committed', stepId: 'x', fingerprint: 'fs1:x' };
const INSERTED: FoldInsertOutcome = {
  status: 'inserted',
  stepId: 'x',
  fingerprint: 'fs1:x',
  report: CLEAN,
};
const CANCELLED: FoldInsertOutcome = { status: 'cancelled', by: 'user', during: 'refolding' };
const LANDED = { op: VALLEY } as unknown as FoldLandedStep;

/** A session whose verbs a case answers, its snapshot idle with step `a` on screen. */
function sessionOf() {
  const store = createStore<FoldSessionSnapshot>(
    () => ({ insert: FOLD_IDLE, cursor: 'a' }) as unknown as FoldSessionSnapshot
  );
  return foldAddSession(
    {
      commitStep: vi.fn(async () => COMMITTED),
      commitLanded: vi.fn(async () => COMMITTED),
      insertStep: vi.fn(async () => INSERTED),
      insertLanded: vi.fn(async () => INSERTED),
      cancelInsert: vi.fn(() => true),
    },
    store
  );
}

beforeEach(() => {
  toasts.info.mockReset();
  tracked.insertEnded.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('addFoldStep', () => {
  it('appends at the tip through commitStep, and says it went there', async () => {
    const session = sessionOf();
    const commitStep = vi.spyOn(session, 'commitStep');
    const insertStep = vi.spyOn(session, 'insertStep');
    await expect(addFoldStep(session, VALLEY, undefined, { placement: 'append' })).resolves.toEqual(
      { status: 'added', stepId: 'x', fingerprint: 'fs1:x', placement: 'append' }
    );
    expect(commitStep).toHaveBeenCalledExactlyOnceWith(VALLEY, undefined, undefined);
    expect(insertStep).not.toHaveBeenCalled();
    expect(tracked.insertEnded).not.toHaveBeenCalled();
  });

  it('adds nothing once it is called off: a commit is told, and an insert is cancelled, never one that comes later', async () => {
    const session = sessionOf();
    const called = new AbortController();
    const { signal } = called;
    const commitStep = vi.spyOn(session, 'commitStep');
    const insertStep = vi.spyOn(session, 'insertStep');
    const cancelInsert = vi.spyOn(session, 'cancelInsert');
    await addFoldStep(session, VALLEY, undefined, { placement: 'append', signal });
    expect(commitStep).toHaveBeenCalledExactlyOnceWith(VALLEY, undefined, signal);

    let answer: (outcome: FoldInsertOutcome) => void = () => undefined;
    insertStep.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    cancelInsert.mockImplementation(() => {
      answer(CANCELLED);
      return true;
    });
    const adding = addFoldStep(session, VALLEY, undefined, { placement: 'insert', signal });
    called.abort();
    await expect(adding).resolves.toEqual({ status: 'not-added', outcome: CANCELLED });
    for (const placement of ['append', 'insert'] as const) {
      await expect(addFoldStep(session, VALLEY, undefined, { placement, signal })).resolves.toEqual(
        { status: 'not-added', outcome: { status: 'stale' } }
      );
    }
    expect(commitStep).toHaveBeenCalledOnce();
    expect(insertStep).toHaveBeenCalledOnce();

    const over = new AbortController();
    await addFoldStep(session, VALLEY, undefined, { placement: 'insert', signal: over.signal });
    over.abort();
    expect(cancelInsert).toHaveBeenCalledOnce();
  });

  it('puts any step in before the next step from a step before the tip, through insertStep, and says how it ended (D8)', async () => {
    const session = sessionOf();
    const commitStep = vi.spyOn(session, 'commitStep');
    const insertStep = vi.spyOn(session, 'insertStep');
    await expect(addFoldStep(session, VALLEY, undefined, { placement: 'insert' })).resolves.toEqual(
      { status: 'added', stepId: 'x', fingerprint: 'fs1:x', placement: 'insert' }
    );
    expect(insertStep).toHaveBeenCalledExactlyOnceWith(VALLEY, undefined);
    expect(commitStep).not.toHaveBeenCalled();
    expect(tracked.insertEnded).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'inserted', laterSteps: 3 })
    );
  });

  it('says a step a failed insert wrote on Insert anyway was put in, how the insert ended and how many steps it deleted (D9)', async () => {
    const session = sessionOf();
    const failure = {
      cause: 'refused',
      deletes: { path: ['b', 'c'], branches: 0, count: 2 },
    } as const;
    vi.spyOn(session, 'insertStep').mockImplementation(async () => {
      // The insert failed where the refold could not keep the step: no report to ask about.
      session.store.setState({
        insert: {
          status: 'failed',
          after: 'a',
          before: 'b',
          stepId: 'x',
          op: VALLEY,
          state: { generation: 1, id: 9 },
          fingerprint: 'fs1:x',
          done: 2,
          total: 2,
          nodes: new Map(),
          report: null,
          failure,
        },
      });
      session.store.setState({ insert: FOLD_IDLE });
      // Insert anyway made it the last step: nothing the refold found to report.
      return { status: 'inserted', stepId: 'x', fingerprint: 'fs1:x', report: null };
    });
    await expect(addFoldStep(session, VALLEY, undefined, { placement: 'insert' })).resolves.toEqual(
      { status: 'added', stepId: 'x', fingerprint: 'fs1:x', placement: 'insert' }
    );
    expect(tracked.insertEnded).toHaveBeenCalledExactlyOnceWith({
      outcome: 'inserted',
      asked: 'failed',
      reason: 'refused',
      opKind: 'valley',
      report: null,
      laterSteps: 2,
      deleted: 2,
    });
  });

  it('asks in the verb’s window, or in the insert’s dialog for a verb with none, while it runs', async () => {
    const asked: (FoldInsertAsker | null)[] = [];
    const session = sessionOf();
    vi.spyOn(session, 'insertStep').mockImplementation(async () => {
      asked.push(foldInsertAsks());
      return INSERTED;
    });
    await addFoldStep(session, VALLEY, undefined, { placement: 'insert' });
    await addFoldStep(session, VALLEY, undefined, { placement: 'insert', asks: 'dialog' });
    expect(asked).toEqual(['window', 'dialog']);
    // Let go as each ended.
    expect(foldInsertAsks()).toBeNull();
  });

  it('leaves where the insert under way asks as it is when another starts beside it (D5)', async () => {
    const session = sessionOf();
    let answer: (outcome: FoldInsertOutcome) => void = () => undefined;
    vi.spyOn(session, 'insertStep')
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      )
      .mockResolvedValueOnce({ status: 'unavailable', reason: 'busy' });
    const first = addFoldStep(session, VALLEY, undefined, { placement: 'insert', asks: 'dialog' });
    await expect(
      addFoldStep(session, VALLEY, undefined, { placement: 'insert' })
    ).resolves.toMatchObject({ status: 'not-added' });
    expect(foldInsertAsks()).toBe('dialog');
    answer(INSERTED);
    await first;
    expect(foldInsertAsks()).toBeNull();
  });

  it('puts the step in before the step a redo put back after the step on screen while it folded', async () => {
    const session = sessionOf();
    vi.spyOn(session, 'commitStep').mockResolvedValue({ status: 'not-at-tip' });
    const insertStep = vi.spyOn(session, 'insertStep');
    await expect(
      addFoldStep(session, VALLEY, undefined, { placement: 'append' })
    ).resolves.toMatchObject({ status: 'added', placement: 'insert' });
    expect(insertStep).toHaveBeenCalledOnce();
  });

  it('stops an insert when the tools that made its step change under it', async () => {
    const session = sessionOf();
    const tools = createStore<FoldToolState>(() => FOLD_TOOL_INITIAL);
    let answer: (outcome: FoldInsertOutcome) => void = () => undefined;
    vi.spyOn(session, 'insertStep').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const cancelInsert = vi.spyOn(session, 'cancelInsert');
    const adding = addFoldStep(session, VALLEY, undefined, { placement: 'insert', tools });
    tools.setState({ tool: 'mountain' });
    expect(cancelInsert).toHaveBeenCalledOnce();
    answer({ status: 'cancelled', by: 'user', during: 'refolding' });
    await expect(adding).resolves.toEqual({
      status: 'not-added',
      outcome: { status: 'cancelled', by: 'user', during: 'refolding' },
    });
  });

  it('adds nothing under a newer build’s step, and says why', async () => {
    const session = sessionOf();
    vi.spyOn(session, 'insertStep').mockResolvedValue({
      status: 'blocked',
      code: 'insert_locked_later',
    });
    await expect(
      addFoldStep(session, VALLEY, undefined, { placement: 'insert' })
    ).resolves.toMatchObject({ status: 'not-added', outcome: { status: 'blocked' } });
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(
      'A later step is from a newer Ori Studio, so nothing can go in before it.'
    );
  });

  it('passes on what the session answered when nothing was added', async () => {
    const session = sessionOf();
    vi.spyOn(session, 'commitStep').mockResolvedValue({ status: 'stale' });
    await expect(addFoldStep(session, VALLEY, undefined, { placement: 'append' })).resolves.toEqual(
      { status: 'not-added', outcome: { status: 'stale' } }
    );
    expect(toasts.info).not.toHaveBeenCalled();
  });
});

describe('addLandedFoldStep', () => {
  it('appends a landed step at the tip through commitLanded, and puts it in anywhere else through insertLanded', async () => {
    const session = sessionOf();
    const commitLanded = vi.spyOn(session, 'commitLanded');
    const insertLanded = vi.spyOn(session, 'insertLanded');
    await expect(addLandedFoldStep(session, LANDED, { placement: 'append' })).resolves.toEqual({
      status: 'added',
      stepId: 'x',
      fingerprint: 'fs1:x',
      placement: 'append',
    });
    expect(commitLanded).toHaveBeenCalledExactlyOnceWith(LANDED);
    expect(insertLanded).not.toHaveBeenCalled();
    await expect(addLandedFoldStep(session, LANDED, { placement: 'insert' })).resolves.toEqual({
      status: 'added',
      stepId: 'x',
      fingerprint: 'fs1:x',
      placement: 'insert',
    });
    expect(insertLanded).toHaveBeenCalledExactlyOnceWith(LANDED);
  });

  it('adds nothing where a landed step can no longer be appended: it cannot land again', async () => {
    const session = sessionOf();
    vi.spyOn(session, 'commitLanded').mockResolvedValue({ status: 'not-at-tip' });
    const insertLanded = vi.spyOn(session, 'insertLanded');
    await expect(addLandedFoldStep(session, LANDED, { placement: 'append' })).resolves.toEqual({
      status: 'not-added',
      outcome: { status: 'not-at-tip' },
    });
    expect(insertLanded).not.toHaveBeenCalled();
  });
});
