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
  it('says where a commit goes from the step on screen and the tool in hand: append, or insert whatever the tool (D8)', async () => {
    // At the path's tip a step is appended: nothing blocked, nothing to fold again.
    expect(binding).toMatchObject({
      placement: { placement: 'append' },
      here: { placement: 'append' },
      blocked: null,
      total: 0,
      busy: false,
      insert: { status: 'idle' },
      ask: null,
      asker: null,
    });

    await atFirstStep();
    // The valley in hand goes in before step 2, as a precrease does; steps 2 and 3 fold again on top of it.
    expect(binding?.placement).toEqual({ placement: 'insert' });
    expect(binding?.here).toEqual({ placement: 'insert' });
    expect(binding?.blocked).toBeNull();
    expect(binding?.total).toBe(2);
    act(() => foldTools().selectTool('precrease'));
    expect(binding?.placement).toEqual({ placement: 'insert' });
    expect(binding?.blocked).toBeNull();
    act(() => foldTools().selectTool('rotate'));
    expect(binding?.placement).toEqual({ placement: 'insert' });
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

  it('says what a failed insert asks, numbered as the steps will be once it is written, and Insert anyway writes it (D8)', async () => {
    await atFirstStep();
    const inserting = startInsert();
    await until('failed');
    expect(binding).toMatchObject({ busy: true, insert: { status: 'failed', total: 2 } });
    // Steps 2 and 3 now, 3 and 4 once X is step 2.
    expect(binding?.ask).toEqual({
      code: 'insert_failed',
      title: 'Insertion failed',
      heading: 'Insertion failed',
      text:
        'Step 4 no longer folds with this crease. ' +
        'Replace deletes steps 3–4 and makes this crease the last step.',
      anyway: 'Insert anyway',
      commit: { answer: 'replace', label: 'Replace' },
    });

    act(() => binding!.confirm());
    await act(async () => {
      await inserting;
      await settle();
    });
    await expect(inserting).resolves.toMatchObject({ status: 'inserted' });
    expect(binding).toMatchObject({ busy: false, insert: { status: 'idle' }, ask: null });
    expect(steps().map((step) => step.op?.kind)).toEqual([
      'valley',
      'precrease',
      'valley',
      'valley',
    ]);
  });

  it('writes the crease in place of the later steps on Replace, the last step (D8)', async () => {
    await atFirstStep();
    const inserting = startInsert();
    await until('failed');

    act(() => binding!.replace());
    await act(async () => {
      await inserting;
      await settle();
    });
    await expect(inserting).resolves.toMatchObject({ status: 'replaced' });
    expect(binding).toMatchObject({ busy: false, insert: { status: 'idle' }, ask: null });
    expect(steps().map((step) => step.op?.kind)).toEqual(['valley', 'precrease']);
    expect(app.session!.store.getState().cursor).toBe(steps()[1]!.id);
  });
});
