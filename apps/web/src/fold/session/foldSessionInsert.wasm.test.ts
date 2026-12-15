import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createNativeProjectFile,
  parseNativeProjectFile,
  serializeNativeProjectFile,
} from '../../lib/nativeProjectFile';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import {
  projectDocumentFileValues,
  projectDocumentViewState,
  readProjectDocuments,
} from '../../store/workspaceStore/projectDocuments';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { foldInsertNeedsReview, type FoldRebaseNode } from '../document/foldRebase';
import { withFoldCursor } from '../document/foldReaderState';
import { step } from '../document/foldSequence.fixtures';
import type { FoldChoices, FoldOp, FoldSequenceDocument } from '../document/foldSequenceDocument';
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
  type FoldInsertAt,
} from '../rebase/foldRebase.fixtures';
import { createFoldSession, type FoldSession } from './foldSession';
import { inProcessFoldRuntime, settle } from './foldSession.fixtures';
import type { FoldInsertFailure } from './foldSessionInsert';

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
 * redo lands on X, every step as the insert left it. Where a later step no
 * longer folds on top of a valley fold put in there, the insert fails, and
 * Insert anyway deletes that step with every step under it, the fork kept
 * (D9), which undo and redo take back and forth the same way. And whatever
 * Insert anyway writes, a session of its own replaying it afresh finds every
 * step that was OK still OK: none Changed, none Broken (D9) — once through
 * the project file too, saved and opened again.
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

/**
 * Insert `x` after the step on screen, answering Insert anyway once it
 * fails, and wait for the replay that follows: how it ended, the failure it
 * asked about, the walk's word on every later step, and the steps it was to
 * delete — each that folded and no longer does, with every step under it in
 * `document`.
 */
async function insertedAnyway(
  session: FoldSession,
  document: FoldSequenceDocument,
  x: { op: FoldOp; choices?: FoldChoices }
) {
  const failures: FoldInsertFailure[] = [];
  let predicted: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>> = new Map();
  const watch = session.store.subscribe(({ insert }) => {
    if (insert.status !== 'failed' || failures.length > 0) return;
    failures.push(insert.failure);
    predicted = insert.nodes;
    // Insert anyway, once the failure waits for its answer.
    void Promise.resolve().then(() => session.confirmInsert());
  });
  const outcome = await replayedAfter(session, () => session.insertStep(x.op, x.choices));
  watch();
  const [failure] = failures;
  if (outcome.status !== 'inserted' || !failure) throw new Error(JSON.stringify(outcome));
  const tree = foldStepTree(document.steps);
  const gone = new Set(
    [...predicted.values()]
      .filter((node) => node.outcome === 'broken' && ['ok', 'changed'].includes(node.before))
      .flatMap((node) => [...subtreeIds(tree, node.id)])
  );
  expect(failure.deletes.count, 'what the failure says it deletes').toBe(gone.size);
  const written = new Set(store().foldSequences[0]?.document.steps.map((node) => node.id));
  for (const id of gone) expect(written.has(id), `${id}, deleted`).toBe(false);
  return { outcome, failure, predicted, gone };
}

/**
 * The project saved as the app saves it — its Fold sequences and reader
 * state through the file's writer, to the text of a .osf — then opened again
 * into a store as it is at launch: the shown sequence as the file gives it
 * back.
 */
function savedAndOpened(): FoldSequenceDocument {
  const text = serializeNativeProjectFile(
    createNativeProjectFile({
      workspaceTitle: 'Insert',
      filename: 'insert.osf',
      path: null,
      designs: [],
      creasePattern: null,
      ...projectDocumentFileValues(store()),
      workspaceViewState: projectDocumentViewState(store()),
      appVersion: '0.0.0-test',
    })
  );
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  readProjectDocuments(parseNativeProjectFile(text).workspace).install(useWorkspaceStore.getState);
  const reopened = store().foldSequences[0]?.document;
  if (!reopened) throw new Error('the file gave back no sequence');
  return reopened;
}

/** The slice's shown sequence replayed from scratch, in a session of its own over a new engine. */
async function replayedAfresh(): Promise<ReturnType<typeof shown>> {
  const fresh = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime: await bridge(),
  });
  sessions.push(fresh);
  await replayedAfter(fresh, () => fresh.retain());
  return shown(fresh);
}

/**
 * Every step `before` showed OK that a fresh replay of the document as
 * Insert anyway wrote it shows otherwise, by id, beside its status now;
 * none of the steps it deleted (D9).
 */
function noLongerOk(
  before: ReturnType<typeof shown>,
  now: ReturnType<typeof shown>,
  deleted: ReadonlySet<string>
): string[] {
  return [...before].flatMap(([id, was]) =>
    deleted.has(id) || was?.status !== 'ok' || now.get(id)?.status === 'ok'
      ? []
      : [`${id}: ${now.get(id)?.status ?? 'gone'}`]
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
      if (outcome.status !== 'inserted' || !outcome.report)
        throw new Error(JSON.stringify(outcome));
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

  it('deletes the step that no longer folds on top of a valley fold, with every step after it, on Insert anyway: one undo step, the fork kept, undone and redone (D9)', async () => {
    const file = 'fold-regressions/collapse-person-step-28.osf';
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    const { document, reader } = openedFoldFixture(file);
    const where = foldInsertCase(file).partWay(document);
    const b = where.after;
    if (b === null || reader.cursor === null) throw new Error('the case goes in after a step');
    const [c, ...others] = childrenOf(foldStepTree(document.steps), b).map((node) => node.id);
    if (!c || others.length > 0) throw new Error(`${b} has no one child`);
    // A second branch at B, as a file holds one, the file's own on screen: Insert anyway keeps it.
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
    const past = store().foldHistory.past.length;

    // X, a valley fold through every layer along the case's line: C no longer folds on top of it.
    const parent = session.store.getState().nodes.get(b)?.state;
    if (!parent) throw new Error(`${b} did not land`);
    const x = flatStep(
      withFlatScenes(runtime.engine()),
      parent.id,
      { ...where, seed: 'every-layer' },
      'valley'
    );
    const { outcome, failure, gone } = await insertedAnyway(session, forked, x);
    // C goes, and every step under it: the path from C on, all the file's branch holds after B.
    const steps = subtreeIds(foldStepTree(document.steps), c);
    expect(gone).toEqual(steps);
    expect(failure).toMatchObject({ cause: 'broken', deletes: { branches: 0, count: steps.size } });
    expect(new Set(failure.deletes.path)).toEqual(steps);

    // One undo step, Insert step; X the last step after B, beside the fork, the cursor on it.
    expect(store().foldHistory.past).toHaveLength(past + 1);
    expect(store().foldHistory.past.at(-1)?.label).toBe('Insert step');
    expect(store().foldReader?.cursor).toBe(outcome.stepId);
    expect(childrenIn(b)).toEqual([outcome.stepId, d]);
    expect(childrenIn(outcome.stepId)).toEqual([]);
    const after = shown(session);
    expect(after.get(outcome.stepId)).toMatchObject({
      status: 'ok',
      fingerprint: outcome.fingerprint,
    });
    for (const [id, was] of before)
      if (!gone.has(id)) expect(after.get(id), `${id}, kept`).toEqual(was);
    // Replayed afresh, no step that was OK is Changed or Broken, and none of those that went is there.
    const fresh = await replayedAfresh();
    for (const id of gone) expect(fresh.has(id), `${id}, deleted`).toBe(false);
    expect(noLongerOk(before, fresh, gone)).toEqual([]);

    // Undo: every step back as it was, the cursor on B, C's branch still B's at the fork.
    await replayedAfter(session, () => expect(store().undoFold()).toBe(true));
    expect(childrenIn(b)).toEqual([c, d]);
    expect(store().foldReader?.cursor).toBe(b);
    expect(store().foldReader?.activeChild[b]).toBe(c);
    expect(session.store.getState().activePath).toContain(c);
    expect(session.store.getState().activePath).not.toContain(d);
    expect(shown(session)).toEqual(before);

    // Redo: the insert again, the steps that went gone, the cursor on X.
    await replayedAfter(session, () => expect(store().redoFold()).toBe(true));
    expect(store().foldReader?.cursor).toBe(outcome.stepId);
    expect(childrenIn(b)).toEqual([outcome.stepId, d]);
    expect(shown(session).get(outcome.stepId)).toMatchObject({
      status: 'ok',
      fingerprint: outcome.fingerprint,
    });
  }, 120_000);

  it('keeps the step before the one that no longer folds, as it folds now, and deletes the rest on Insert anyway: a fresh replay finds nothing Changed or Broken, and undo brings them back (petal-fold, D9)', async () => {
    const file = 'fold-examples/petal-fold.osf';
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    const { document, reader } = openedFoldFixture(file);
    store().installFoldSequences(
      [{ document, readOnlyRaw: null }],
      withFoldCursor(reader, document, null)
    );
    const runtime = await bridge();
    const session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime,
    });
    sessions.push(session);
    await replayedAfter(session, () => session.retain());
    const before = shown(session);
    const tree = foldStepTree(document.steps);
    const [first] = childrenOf(tree, null).map((node) => node.id);
    const [second] = first ? childrenOf(tree, first).map((node) => node.id) : [];
    if (!first || !second) throw new Error('petal-fold starts with two steps');

    // X after the sheet, a valley fold along the square's horizontal middle: the first valley
    // fold folds again on top of it, differently, and the second no longer folds.
    const sheet = session.store.getState().sheet.state;
    if (!sheet) throw new Error('the sheet did not land');
    const x = flatStep(withFlatScenes(runtime.engine()), sheet.id, HORIZONTAL_MIDDLE, 'valley');
    const { outcome, failure, predicted, gone } = await insertedAnyway(session, document, x);
    expect(predicted.get(first)).toMatchObject({ outcome: 'differs', before: 'ok' });
    expect(predicted.get(second)).toMatchObject({ outcome: 'broken', before: 'ok' });
    expect(failure.deletes.path[0]).toBe(second);
    expect(gone).toEqual(subtreeIds(tree, second));

    // X, then the first fold as it folds now; nothing after it.
    const written = store().foldSequences[0]!.document.steps;
    expect(written.map((node) => [node.id, node.parent])).toEqual([
      [outcome.stepId, null],
      [first, outcome.stepId],
    ]);
    expect(written[1]).toMatchObject({ expect: predicted.get(first)?.replay.fingerprint });
    const fresh = await replayedAfresh();
    expect([...fresh.keys()]).toEqual([outcome.stepId, first]);
    expect(noLongerOk(before, fresh, gone)).toEqual([]);

    // Undo: every step back as it was.
    await replayedAfter(session, () => expect(store().undoFold()).toBe(true));
    expect(store().foldSequences[0]!.document.steps.map((node) => node.id)).toEqual(
      document.steps.map((node) => node.id)
    );
    expect(shown(session)).toEqual(before);
  }, 120_000);

  it('writes a later step the review says folds differently as it folds now on Insert anyway, and a fresh replay finds it OK, the project saved and opened again (crimp-lines-meet-on-fold, D9)', async () => {
    const file = 'fold-examples/crimp-lines-meet-on-fold.osf';
    // The Import CP step: X along the anti-diagonal moves the whole pattern it lays down.
    const moved = 'fstep-crimp-lines-meet-on-fold-3';
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    const { document, reader } = openedFoldFixture(file);
    store().installFoldSequences(
      [{ document, readOnlyRaw: null }],
      withFoldCursor(reader, document, null)
    );
    const runtime = await bridge();
    const session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime,
    });
    sessions.push(session);
    await replayedAfter(session, () => session.retain());
    const before = shown(session);
    expect(before.get(moved)?.status).toBe('ok');

    // X after the sheet, as the Precrease tool builds it.
    const sheet = session.store.getState().sheet.state;
    if (!sheet) throw new Error('the sheet did not land');
    const x = flatPrecrease(withFlatScenes(runtime.engine()), sheet.id, ANTI_DIAGONAL);
    let predicted: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>> = new Map();
    const asked: string[] = [];
    const watch = session.store.subscribe(({ insert }) => {
      if (insert.status === 'idle' || asked.length > 0) return;
      predicted = insert.nodes;
      if (insert.status !== 'review') return;
      asked.push(...(insert.report?.path.differs ?? []));
      // Insert anyway, once the review waits for its answer.
      void Promise.resolve().then(() => session.confirmInsert());
    });
    const outcome = await replayedAfter(session, () => session.insertStep(x.op, x.choices));
    watch();
    if (outcome.status !== 'inserted') throw new Error(JSON.stringify(outcome));
    expect(asked).toEqual([moved]);
    // Written as it folds now: what it landed is what it expects.
    const node = predicted.get(moved);
    expect(node).toMatchObject({ outcome: 'differs', before: 'ok' });
    const written = store().foldSequences[0]!.document.steps.find((each) => each.id === moved);
    expect(written).toMatchObject({ expect: node?.replay.fingerprint });
    // Nothing deleted, and nothing that was OK is Changed or Broken, shown or replayed afresh.
    const none = new Set<string>();
    expect(noLongerOk(before, shown(session), none)).toEqual([]);
    const steps = store().foldSequences[0]!.document.steps.map((each) => each.id);
    // Saved and opened again (D9: what Insert anyway writes is the new state): the file keeps
    // every step, and what the moved step expects, so a replay of what it gives back finds
    // nothing Changed or Broken.
    const reopened = savedAndOpened();
    expect(reopened.steps.map((each) => each.id)).toEqual(steps);
    expect(reopened.steps.find((each) => each.id === moved)).toMatchObject({
      expect: node?.replay.fingerprint,
    });
    const fresh = await replayedAfresh();
    expect([...fresh.keys()].sort()).toEqual([...steps].sort());
    expect(fresh.get(moved)).toMatchObject({ status: 'ok', fingerprint: node?.replay.fingerprint });
    expect(noLongerOk(before, fresh, none)).toEqual([]);
  }, 120_000);
});

/**
 * After the sheet, through two points either side of the square's middle,
 * every layer: as the corpus check draws its sheet lines.
 */
const atTheSheet = (dx: number, dy: number): FoldInsertAt => {
  const k = 0.25 / Math.hypot(dx, dy);
  return {
    after: null,
    through: [
      [0.5 - k * dx, 0.5 - k * dy],
      [0.5 + k * dx, 0.5 + k * dy],
    ],
    seed: 'every-layer',
  };
};
/** The square's anti-diagonal and its horizontal middle (the corpus check's `anti` and `midH`). */
const ANTI_DIAGONAL = atTheSheet(1, -1);
const HORIZONTAL_MIDDLE = atTheSheet(1, 0);
