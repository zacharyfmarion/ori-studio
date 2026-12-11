import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { foldInsertNeedsReview, type FoldRebaseNode } from '../document/foldRebase';
import { withFoldCursor } from '../document/foldReaderState';
import { step } from '../document/foldSequence.fixtures';
import type { FoldOp } from '../document/foldSequenceDocument';
import { childrenOf, foldStepTree, subtreeIds } from '../document/foldStepTree';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import {
  flatPrecrease,
  flatStep,
  foldInsertCase,
  foldReplaySaid,
  openedFoldFixture,
} from '../rebase/foldRebase.fixtures';
import { createFoldSession, type FoldSession } from './foldSession';
import { inProcessFoldRuntime, settle } from './foldSession.fixtures';

/**
 * Insert through the session over the real bridge, in-process — exactly the
 * calls the worker runs, minus comlink — and the real Fold slice for its undo
 * step (`implementation-plans/fold-insert-step.md`, "Tests", lane D). Each
 * fixture is opened as a project opens and given a fork at the step B that X
 * goes in after: a turn over there as a second branch, as a file holds one,
 * the reader on the file's own, whose first step is C. X goes in between B
 * and C, built as the Precrease tool builds it. Once the replay that follows
 * has settled, every step shows what the walk said it would; undo brings
 * every step back as it was and keeps the reader on C's branch at the fork;
 * redo lands on X, every step as the insert left it. And where C no longer
 * folds on top of a valley fold put in there, the insert fails and Replace
 * deletes C with every step under it, X the last step beside the fork (D8),
 * which undo and redo take back and forth the same way.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

/** The second branch at the fork: it lands on any flat state. */
const TURN_OVER: FoldOp = { kind: 'turn', axis: 'vertical' };

/** Tasks to wait for a replay: far more than any here takes. */
const ROUNDS = 2_000;

async function bridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return inProcessFoldRuntime(() => {
    const raw = new wasm.FoldEngine();
    const calls: FoldEngineCalls = {
      ...createFoldEngineCalls(raw),
      ...createFoldEngineCompoundCalls(raw),
    };
    return calls;
  }, wasm.fold_engine_version());
}

const store = () => useWorkspaceStore.getState();

/** The children of `id` in the slice's shown sequence, by id. */
const childrenIn = (id: string) =>
  childrenOf(foldStepTree(store().foldSequences[0]?.document.steps ?? []), id).map(
    (node) => node.id
  );

const sessions: FoldSession[] = [];

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
});

/** Wait until no replay runs or is due, every step settled. */
async function settled(session: FoldSession): Promise<void> {
  const quiet = () => {
    const { progress } = session.store.getState();
    return !progress.replaying && progress.done;
  };
  for (let round = 0; round < ROUNDS; round += 1) {
    await settle(1);
    if (!quiet()) continue;
    await settle();
    if (quiet()) return;
  }
  throw new Error('the replay never settled');
}

/** Do `act`, and wait for the replay it starts to settle. */
async function replayedAfter<T>(session: FoldSession, act: () => T | Promise<T>): Promise<T> {
  let started = false;
  const stop = session.store.subscribe(({ progress }) => {
    if (progress.replaying) started = true;
  });
  try {
    const result = await act();
    await settled(session);
    expect(started, 'a replay ran').toBe(true);
    return result;
  } finally {
    stop();
  }
}

/** What the session shows of every step, as a replay says it. */
function shown(session: FoldSession) {
  return new Map(
    [...session.store.getState().nodes].map(([id, node]) => [id, foldReplaySaid(node)])
  );
}

describe.skipIf(!existsSync(WASM))('Insert through the session (the bridge, the slice)', () => {
  for (const file of [
    'fold-regressions/unfold-to-after-import.osf',
    'fold-examples/petal-fold.osf',
  ]) {
    it(`shows what the walk predicted in ${file}, and undoes and redoes at a fork`, async () => {
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      const { document, reader } = openedFoldFixture(file);
      store().installFoldSequences([{ document, readOnlyRaw: null }], reader);
      const runtime = await bridge();
      const session = createFoldSession({
        document: foldSessionDocumentSource(useWorkspaceStore),
        runtime,
      });
      sessions.push(session);
      await replayedAfter(session, () => session.retain());

      // B, the step X goes in after, and C, its child on the file's branch.
      const where = foldInsertCase(file).partWay(document);
      const b = where.after;
      if (b === null || reader.cursor === null) throw new Error('the case goes in after a step');
      const [c, ...others] = childrenIn(b);
      if (!c || others.length > 0) throw new Error(`${b} has no one child`);

      // The fork: a second branch at B, newer than C's, as a file holds one — installed as a
      // file's sequences are, since no commit starts a branch any more (fold-insert-step D7) —
      // with the file's branch on screen.
      const d = 'fstep-fork';
      const forked = { ...document, steps: [...document.steps, step(d, b, TURN_OVER)] };
      await replayedAfter(session, () =>
        store().installFoldSequences(
          [{ document: forked, readOnlyRaw: null }],
          withFoldCursor(reader, forked, reader.cursor)
        )
      );
      expect(childrenIn(b)).toEqual([c, d]);
      expect(store().moveFoldCursor(b)).toBe(true);
      await settled(session);
      expect(store().foldReader?.activeChild[b]).toBe(c);
      const before = shown(session);

      // X, built on B as the tool builds it, put in between B and C.
      const parent = session.store.getState().nodes.get(b)?.state;
      if (!parent) throw new Error(`${b} did not land`);
      const x = flatPrecrease(withFlatScenes(runtime.engine()), parent.id, where);
      let predicted: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>> = new Map();
      let reviewed = false;
      let confirmed = false;
      const watch = session.store.subscribe(({ insert }) => {
        if (insert.status === 'idle') return;
        predicted = insert.nodes;
        if (insert.status !== 'review' || reviewed) return;
        reviewed = true;
        // Insert anyway, once the review waits for its answer.
        void Promise.resolve().then(() => {
          confirmed = session.confirmInsert();
        });
      });
      const outcome = await replayedAfter(session, () => session.insertStep(x.op, x.choices));
      watch();
      if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
      expect(reviewed, 'asked about what it changes').toBe(foldInsertNeedsReview(outcome.report));
      expect(confirmed).toBe(reviewed);
      expect(store().foldHistory.past.at(-1)?.label).toBe('Insert step');
      expect(store().foldReader?.cursor).toBe(outcome.stepId);
      expect(childrenIn(b)).toEqual([outcome.stepId, d]);
      expect(childrenIn(outcome.stepId)).toEqual([c]);

      // Every step under X shows what the walk said it would; every other step, what it did.
      const under = subtreeIds(foldStepTree(document.steps), c);
      expect(new Set(predicted.keys())).toEqual(under);
      const inserted = shown(session);
      expect(inserted.get(outcome.stepId)).toMatchObject({
        status: 'ok',
        fingerprint: outcome.fingerprint,
      });
      for (const [id, node] of predicted) {
        expect(inserted.get(id), `${id}, predicted`).toEqual(foldReplaySaid(node.replay));
        // Folded again on top of X: the undo below has something to bring back.
        expect(inserted.get(id)?.path, `${id}, its path`).not.toBe(before.get(id)?.path);
      }
      for (const [id, was] of before)
        if (!under.has(id)) expect(inserted.get(id), `${id}, not under X`).toEqual(was);

      // Undo: every step as it was, the cursor back on B, C's branch still B's at the fork.
      await replayedAfter(session, () => expect(store().undoFold()).toBe(true));
      expect(childrenIn(b)).toEqual([c, d]);
      expect(store().foldReader?.cursor).toBe(b);
      expect(store().foldReader?.activeChild[b]).toBe(c);
      expect(session.store.getState().activePath).toContain(c);
      expect(session.store.getState().activePath).not.toContain(d);
      expect(shown(session)).toEqual(before);

      // Redo: on X, every step as the insert left it.
      await replayedAfter(session, () => expect(store().redoFold()).toBe(true));
      expect(store().foldReader?.cursor).toBe(outcome.stepId);
      expect(session.store.getState().cursor).toBe(outcome.stepId);
      expect(shown(session)).toEqual(inserted);
    }, 120_000);
  }

  it('fails a valley fold the next step no longer folds on top of, and Replace makes it the last step, undone and redone at a fork (D8)', async () => {
    const file = 'fold-regressions/collapse-person-step-28.osf';
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    const { document, reader } = openedFoldFixture(file);
    const where = foldInsertCase(file).partWay(document);
    const b = where.after;
    if (b === null || reader.cursor === null) throw new Error('the case goes in after a step');
    const [c, ...others] = childrenOf(foldStepTree(document.steps), b).map((node) => node.id);
    if (!c || others.length > 0) throw new Error(`${b} has no one child`);
    // A second branch at B, as a file holds one, the file's own on screen: Replace keeps it.
    const d = 'fstep-fork';
    const forked = { ...document, steps: [...document.steps, step(d, b, TURN_OVER)] };
    store().installFoldSequences(
      [{ document: forked, readOnlyRaw: null }],
      withFoldCursor(reader, forked, b)
    );
    const runtime = await bridge();
    const session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime,
    });
    sessions.push(session);
    await replayedAfter(session, () => session.retain());
    expect(store().foldReader?.activeChild[b]).toBe(c);
    const before = shown(session);
    const replaced = [...subtreeIds(foldStepTree(document.steps), c)];

    // X, a valley fold through every layer along the case's line: C no longer folds on top of it.
    const parent = session.store.getState().nodes.get(b)?.state;
    if (!parent) throw new Error(`${b} did not land`);
    const x = flatStep(
      withFlatScenes(runtime.engine()),
      parent.id,
      { ...where, seed: 'every-layer' },
      'valley'
    );
    let failed: unknown = null;
    const watch = session.store.subscribe(({ insert }) => {
      if (insert.status !== 'failed' || failed) return;
      failed = insert.failure;
      // Replace, once the failure waits for its answer.
      void Promise.resolve().then(() => session.replaceInsert());
    });
    const outcome = await session.insertStep(x.op, x.choices);
    watch();
    await settled(session);
    if (outcome.status !== 'replaced') throw new Error(JSON.stringify(outcome));
    expect(failed).toEqual(outcome.failure);
    expect(outcome.failure).toMatchObject({ cause: 'broken', deletes: { branches: 0 } });
    // What Replace deletes is the path from C on: every step the file's branch holds after B.
    expect(new Set(outcome.failure.deletes.path)).toEqual(new Set(replaced));

    // One undo step; X the last step after B, beside the fork, the cursor on it, landed as folded.
    expect(store().foldHistory.past.at(-1)?.label).toBe('Replace steps');
    expect(store().foldReader?.cursor).toBe(outcome.stepId);
    expect(childrenIn(b)).toEqual([outcome.stepId, d]);
    expect(childrenIn(outcome.stepId)).toEqual([]);
    const steps = store().foldSequences[0]!.document.steps.map((node) => node.id);
    for (const id of replaced) expect(steps).not.toContain(id);
    const after = shown(session);
    expect(after.get(outcome.stepId)).toMatchObject({
      status: 'ok',
      fingerprint: outcome.fingerprint,
    });
    for (const [id, was] of before)
      if (!replaced.includes(id)) expect(after.get(id), `${id}, kept`).toEqual(was);

    // Undo: every step back as it was, the cursor on B, C's branch still B's at the fork.
    await replayedAfter(session, () => expect(store().undoFold()).toBe(true));
    expect(childrenIn(b)).toEqual([c, d]);
    expect(store().foldReader?.cursor).toBe(b);
    expect(store().foldReader?.activeChild[b]).toBe(c);
    expect(session.store.getState().activePath).toContain(c);
    expect(session.store.getState().activePath).not.toContain(d);
    expect(shown(session)).toEqual(before);

    // Redo: X the last step again, the cursor on it.
    expect(store().redoFold()).toBe(true);
    await settled(session);
    expect(store().foldReader?.cursor).toBe(outcome.stepId);
    expect(childrenIn(b)).toEqual([outcome.stepId, d]);
    expect(shown(session).get(outcome.stepId)).toMatchObject({
      status: 'ok',
      fingerprint: outcome.fingerprint,
    });
  }, 120_000);
});
