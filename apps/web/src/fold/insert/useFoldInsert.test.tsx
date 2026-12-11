import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The app's session is the worker-bound one; the binding's tests hand it one over a fake engine. */
const app = vi.hoisted(() => ({
  session: null as import('../session/foldSession').FoldSession | null,
}));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!app.session) throw new Error('no session');
    return app.session;
  },
}));

import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldPrecreaseOp } from '../document/foldSequenceDocument';
import { createFoldSession } from '../session/foldSession';
import {
  fakeFoldEngine,
  foldOpLabel,
  inProcessFoldRuntime,
  settle,
  type InProcessFoldRuntime,
} from '../session/foldSession.fixtures';
import type { FoldInsertOutcome, FoldInsertProgress } from '../session/foldSessionInsert';
import { FOLD_TOOL_INITIAL, foldTools } from '../tools/foldToolState';
import { useFoldInsert, type FoldInsertBinding } from './useFoldInsert';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** X: a valley precrease. The fake engine labels it `precrease`. */
const CREASE: FoldPrecreaseOp = { ...valleyAt(0.6), kind: 'precrease', direction: 'valley' };

let binding: FoldInsertBinding | null = null;
function Probe() {
  const current = useFoldInsert();
  useEffect(() => {
    binding = current;
  });
  return null;
}

let root: Root;
let runtime: InProcessFoldRuntime;

beforeEach(async () => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  foldTools().store.setState(FOLD_TOOL_INITIAL, true);
  binding = null;
  // The third step no longer folds once X's crease is under it: an insert before the second asks first.
  runtime = inProcessFoldRuntime(() =>
    fakeFoldEngine({
      flatPoses: true,
      refuse: (op, parent) =>
        parent.includes('precrease') && foldOpLabel(op) === 'valley@0.75' ? 'nothing_stays' : null,
    })
  );
  app.session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime,
  });
  app.session.retain();
  await settle();
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  // Three valleys: steps 1, 2 and 3, the reader on step 3, the path's tip.
  await act(async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await app.session!.commitStep(valleyAt(0.75));
    await settle();
  });
});

afterEach(() => {
  act(() => root.unmount());
  app.session?.dispose();
  app.session = null;
});

const steps = () => useWorkspaceStore.getState().foldSequences[0]!.document.steps;
const atFirstStep = () =>
  act(async () => {
    useWorkspaceStore.getState().moveFoldCursor(steps()[0]!.id);
    await settle();
  });
/** An insert of X after the step on screen, left running. */
function startInsert(): Promise<FoldInsertOutcome> {
  let inserting!: Promise<FoldInsertOutcome>;
  act(() => {
    inserting = app.session!.insertStep(CREASE);
  });
  return inserting;
}
/** Once the insert under way reaches `status`. */
const until = (status: FoldInsertProgress['status']) =>
  act(
    () =>
      new Promise<void>((resolve) => {
        const reached = () => app.session!.store.getState().insert.status === status;
        if (reached()) return resolve();
        const stop = app.session!.store.subscribe(() => {
          if (!reached()) return;
          stop();
          resolve();
        });
      })
  );

describe('useFoldInsert', () => {
  it('says where a commit goes from the step on screen and the tool in hand: append, insert, or blocked with why (D7)', async () => {
    // At the path's tip a step is appended: nothing blocked, nothing to fold again.
    expect(binding).toMatchObject({
      placement: { placement: 'append' },
      precrease: { placement: 'append' },
      blocked: null,
      total: 0,
      busy: false,
      insert: { status: 'idle' },
      review: null,
    });

    await atFirstStep();
    // The valley in hand cannot go in part way, and starts no branch: blocked, with the way to the tip.
    expect(binding?.placement).toEqual({ placement: 'blocked', reason: 'not_insertable' });
    expect(binding?.blocked).toMatchObject({ reason: 'not_insertable', kind: 'valley' });
    expect(binding?.blocked?.toTip).toEqual(expect.any(Function));
    // A precrease would go in before step 2; steps 2 and 3 fold again on top of it.
    expect(binding?.precrease).toEqual({ placement: 'insert' });
    expect(binding?.total).toBe(2);
    act(() => foldTools().selectTool('precrease'));
    expect(binding?.placement).toEqual({ placement: 'insert' });
    expect(binding?.blocked).toBeNull();

    // Go to last step: the cursor onto the path's tip, where the valley can be made.
    act(() => foldTools().selectTool('valley'));
    act(() => binding!.blocked!.toTip!());
    await act(() => settle());
    const { activePath, cursor } = app.session!.store.getState();
    expect(cursor).toBe(activePath.at(-1));
    expect(binding?.placement).toEqual({ placement: 'append' });
    expect(binding?.blocked).toBeNull();
  });

  it('is busy from the moment an insert starts, its progress idle while X lands, and Cancel stops it', async () => {
    await atFirstStep();
    // X's landing waits on the engine.
    runtime.hold();
    const inserting = startInsert();
    await act(() => settle());
    expect(useWorkspaceStore.getState().foldInsertBusy).toBe(true);
    expect(binding).toMatchObject({ busy: true, insert: { status: 'idle' }, total: 2 });

    let stopped = false;
    act(() => {
      stopped = binding!.cancel();
    });
    expect(stopped).toBe(true);
    await act(() => runtime.open());
    await expect(inserting).resolves.toMatchObject({ status: 'cancelled', by: 'user' });
    expect(binding?.busy).toBe(false);
    expect(steps().some((step) => step.op?.kind === 'precrease')).toBe(false);
  });

  it('says what the review asks, numbered as the steps will be once it is written, and Insert anyway writes it', async () => {
    await atFirstStep();
    const inserting = startInsert();
    await until('review');
    expect(binding).toMatchObject({ busy: true, insert: { status: 'review', total: 2 } });
    // Step 3 now, step 4 once X is step 2.
    expect(binding?.review).toBe('Step 4 no longer folds with this crease.');

    act(() => binding!.confirm());
    await act(async () => {
      await inserting;
      await settle();
    });
    await expect(inserting).resolves.toMatchObject({ status: 'inserted' });
    expect(binding).toMatchObject({ busy: false, insert: { status: 'idle' }, review: null });
    expect(steps().filter((step) => step.op?.kind === 'precrease')).toHaveLength(1);
  });
});
