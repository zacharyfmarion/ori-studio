import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const menu = vi.hoisted(() => ({ handleMenuAction: vi.fn() }));
vi.mock('../../commands/menuActions', () => ({ handleMenuAction: menu.handleMenuAction }));

const analytics = vi.hoisted(() => ({ trackFoldStepAdded: vi.fn() }));
vi.mock('../../analytics/trackFold', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/trackFold')>()),
  trackFoldStepAdded: analytics.trackFoldStepAdded,
}));

/** The app's session is the worker-bound one; these tests hand the commands one over a fake engine. */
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

import i18n from '../../i18n';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import { createFoldSession } from '../session/foldSession';
import type { FoldInsertOutcome } from '../session/foldSessionInsert';
import { fakeFoldEngine, inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import {
  actionStatus,
  currentFoldActions,
  foldActionContext,
  foldActionsAt,
  foldCommandActionId,
  registerFoldKindControl,
  runFoldMenuVerb,
  turnOp,
} from './foldCommands';
import { foldPathEntries } from './foldSequencePath';
import { foldInsertAsks } from '../insert/foldInsertAsker';
import { foldTools } from '../tools/foldToolState';

const t = i18n.t.bind(i18n);
const state = () => useWorkspaceStore.getState();
const shownSteps = () => state().foldSequences[0]?.document.steps ?? [];

/** An insert the session wrote, every step after it folding as it did. */
const INSERTED: FoldInsertOutcome = {
  status: 'inserted',
  stepId: 'x',
  fingerprint: 'fs1:x',
  report: {
    path: { broken: null, differs: [], unchecked: [], stopsAt: null },
    offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
    total: 1,
  },
};

beforeEach(async () => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  menu.handleMenuAction.mockClear();
  analytics.trackFoldStepAdded.mockClear();
  app.session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime: inProcessFoldRuntime(() => fakeFoldEngine()),
  });
  app.session.retain();
  await settle();
});

afterEach(() => {
  app.session?.dispose();
  app.session = null;
});

describe('the catalog’s context', () => {
  it('gates on the step’s standing: ready, still folding, broken or locked', () => {
    expect(
      ['ok', 'changed', 'pending', 'broken', 'brokenAbove', 'locked'].map((each) =>
        actionStatus(each as never)
      )
    ).toEqual(['ready', 'ready', 'replaying', 'broken', 'broken', 'locked']);
  });

  it('says where the step is, what follows it, and how many steps there are', () => {
    const document = sequenceOf([
      step('a', null),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'a', valleyAt(0.75)),
    ]);
    const ok = { ...FOLD_PENDING_NODE, status: 'ok' as const };
    const entries = foldPathEntries(
      document,
      ['a', 'c'],
      ok,
      new Map([
        ['a', ok],
        ['c', ok],
      ]),
      FOLD_PENDING_NODE
    );
    expect(foldActionContext(document, entries, 1, false, 'mountain')).toEqual({
      step: { id: 'a', followers: 2 },
      state: 'ready',
      path: 'ready',
      atTip: false,
      laterLocked: false,
      readOnly: false,
      foldKind: 'mountain',
      stepCount: 3,
    });
    expect(foldActionContext(document, entries, 0, true, 'valley')).toMatchObject({
      step: null,
      atTip: false,
      readOnly: true,
    });
  });

  it('says when a step after it was made by a newer build, on any branch', () => {
    const document = sequenceOf([
      step('a', null),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
      { id: 'd', parent: 'b', unknown: { op: { kind: 'sink' } } },
    ]);
    const entries = foldPathEntries(
      document,
      ['a', 'b', 'c'],
      FOLD_PENDING_NODE,
      new Map(),
      FOLD_PENDING_NODE
    );
    const locked = (at: number) =>
      foldActionContext(document, entries, at, false, null).laterLocked;
    // The sheet and the first step have it among what follows; the step beside it and the tip do not.
    expect([0, 1, 2, 3].map(locked)).toEqual([true, true, false, false]);
  });

  it('offers Repeat on a 3D step, and on a step folded from one, as on a flat step (fold-3d-repeat R1)', () => {
    const raise = { ...valleyAt(0.5), angle: 90, on: [0.75, 0.5] as [number, number] };
    const document = sequenceOf([
      step('a', null),
      step('b', 'a', raise),
      step('c', 'b', valleyAt(0.25)),
    ]);
    const node = (spatial: boolean) =>
      ({
        ...FOLD_PENDING_NODE,
        status: 'ok',
        summary: spatial ? { spatial: true } : {},
      }) as unknown as typeof FOLD_PENDING_NODE;
    const sheet = node(false);
    const entries = foldPathEntries(
      document,
      ['a', 'b', 'c'],
      sheet,
      new Map([
        ['a', node(false)],
        ['b', node(true)],
        ['c', node(false)],
      ]),
      FOLD_PENDING_NODE
    );
    // The raise on screen, the step folded from it, and the flat step before it: the menu's Repeat, bound, at each.
    for (const at of [1, 2, 3]) {
      const repeat = foldActionsAt(t, document, entries, at, false).find(
        (action) => action.kind === 'command' && action.id === 'repeat'
      );
      expect(repeat, `step ${at}`).toMatchObject({ disabled: false, hint: undefined });
    }
    // While the raise is still folding, it waits as any step does, in the same words.
    const landing = foldPathEntries(
      document,
      ['a', 'b', 'c'],
      sheet,
      new Map([['a', node(false)]]),
      FOLD_PENDING_NODE
    );
    const waiting = foldActionsAt(t, document, landing, 2, false).find(
      (action) => action.kind === 'command' && action.id === 'repeat'
    );
    expect(waiting).toMatchObject({
      disabled: true,
      hint: 'Still folding the steps before this one.',
    });
  });

  it('offers Repeat at every step before the tip, whatever comes before it (fold-insert-step D8)', () => {
    // Three valleys: no precrease anywhere.
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
    ]);
    const ok = { ...FOLD_PENDING_NODE, status: 'ok' as const };
    const entries = foldPathEntries(
      document,
      ['a', 'b', 'c'],
      ok,
      new Map([
        ['a', ok],
        ['b', ok],
        ['c', ok],
      ]),
      FOLD_PENDING_NODE
    );
    for (const at of [1, 2, 3]) {
      const repeat = foldActionsAt(t, document, entries, at, false).find(
        (action) => action.kind === 'command' && action.id === 'repeat'
      );
      expect(repeat, `step ${at}`).toMatchObject({ disabled: false, hint: undefined });
    }
  });

  it('turns a turn into the step that makes it', () => {
    expect(turnOp({ kind: 'turn-over', axis: 'vertical' })).toEqual({
      kind: 'turn',
      axis: 'vertical',
    });
    expect(turnOp({ kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } })).toEqual({
      kind: 'rotate',
      rotate: { amount: 'quarter', direction: 'ccw' },
    });
  });
});

describe('running the verbs', () => {
  it('turns the model over as a step of its own, after the step on screen', async () => {
    expect(runFoldMenuVerb(t, { kind: 'command', id: 'turn-over' })).toBe(true);
    await settle();
    expect(shownSteps().map((node) => node.op)).toEqual([{ kind: 'turn', axis: 'vertical' }]);
    expect(state().foldReader?.cursor).toBe(shownSteps()[0]?.id);
    // The step it added is counted as the rail's and T's turn is; the press was `command invoked`'s.
    // Added after the path's tip — the sheet, here — it is appended.
    expect(analytics.trackFoldStepAdded.mock.calls).toEqual([['turn', undefined, 'append']]);
  });

  it('puts a turn in before the next step from a step before the path’s tip, counted as an insert (fold-insert-step D8)', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
    state().moveFoldCursor(shownSteps()[0]!.id);
    await settle();
    analytics.trackFoldStepAdded.mockClear();
    const commitStep = vi.spyOn(app.session!, 'commitStep');
    // The session's insert is its own tests' (foldSessionInsert.test.ts): here, that the verb asks
    // it, and that it asks in the insert's own dialog, a turn having no window (D8).
    const asked: unknown[] = [];
    const insertStep = vi.spyOn(app.session!, 'insertStep').mockImplementation(async () => {
      asked.push(foldInsertAsks());
      return INSERTED;
    });
    try {
      expect(runFoldMenuVerb(t, { kind: 'command', id: 'turn-over' })).toBe(true);
      await settle();
      expect(commitStep).not.toHaveBeenCalled();
      expect(insertStep).toHaveBeenCalledExactlyOnceWith(
        { kind: 'turn', axis: 'vertical' },
        undefined
      );
      expect(asked).toEqual(['dialog']);
      expect(analytics.trackFoldStepAdded.mock.calls).toEqual([['turn', undefined, 'insert']]);
    } finally {
      commitStep.mockRestore();
      insertStep.mockRestore();
    }
  });

  it('offers every verb that adds a step at a step before the path’s tip (fold-insert-step D8)', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
    state().moveFoldCursor(shownSteps()[0]!.id);
    await settle();
    const refused = vi.fn();
    // Rotate and Unfold to step take their tools; Draw pattern and Import CP dispatch their rows.
    for (const id of ['rotate', 'unfold-last', 'unfold-to', 'draw-pattern', 'import-cp'] as const) {
      expect(runFoldMenuVerb(t, { kind: 'command', id }, refused), id).toBe(true);
      foldTools().putDown();
    }
    expect(refused).not.toHaveBeenCalled();
    expect(menu.handleMenuAction.mock.calls).toEqual([['fold.draw-pattern'], ['fold.import-cp']]);
  });

  it('deletes the step on screen and what follows, and nothing at the sheet', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
    expect(runFoldMenuVerb(t, { kind: 'command', id: 'delete-step' })).toBe(true);
    expect(shownSteps()).toHaveLength(1);
    state().moveFoldCursor(null);
    expect(runFoldMenuVerb(t, { kind: 'command', id: 'delete-step' })).toBe(false);
    expect(shownSteps()).toHaveLength(1);
  });

  it('arms a fold kind through the tools, and offers none without them', () => {
    expect(runFoldMenuVerb(t, { kind: 'fold-kind', id: 'mountain' })).toBe(false);
    const arm = vi.fn();
    const release = registerFoldKindControl({ kind: () => 'valley', arm });
    expect(runFoldMenuVerb(t, { kind: 'fold-kind', id: 'mountain' })).toBe(true);
    expect(arm).toHaveBeenCalledWith('mountain');
    release();
    const choice = currentFoldActions(t).find((action) => action.kind === 'choice');
    expect(choice).toMatchObject({ disabled: true });
  });

  it('says why, in the catalog’s words, when the catalog turns down a verb the menu bar or a key ran', () => {
    const refused = vi.fn();
    // No tools on screen (no canvas mounted): no kind to arm.
    expect(runFoldMenuVerb(t, { kind: 'fold-kind', id: 'valley' }, refused)).toBe(false);
    expect(refused).toHaveBeenLastCalledWith('Take a fold tool on the canvas to choose its kind.');
    // The flat sheet on screen: no step to delete.
    expect(runFoldMenuVerb(t, { kind: 'command', id: 'delete-step' }, refused)).toBe(false);
    expect(refused).toHaveBeenLastCalledWith(
      'The flat sheet is where the steps start: there is no step to delete.'
    );
    expect(refused).toHaveBeenCalledTimes(2);
    // A verb that runs says nothing.
    const release = registerFoldKindControl({ kind: () => 'valley', arm: vi.fn() });
    expect(runFoldMenuVerb(t, { kind: 'fold-kind', id: 'mountain' }, refused)).toBe(true);
    release();
    expect(refused).toHaveBeenCalledTimes(2);
  });

  it('dispatches Import CP, Send to Edit and the exports by the catalog’s ids', () => {
    const ids = [
      'import-cp',
      'send-to-edit',
      'export-fold',
      'export-steps',
      'export-video',
    ] as const;
    for (const id of ids) {
      const command = currentFoldActions(t).find(
        (action) => action.kind === 'command' && action.id === id
      );
      if (command?.kind === 'command') command.run();
    }
    expect(menu.handleMenuAction.mock.calls).toEqual([
      ['fold.import-cp'],
      ['fold.send-to-edit'],
      ['fold.export-fold'],
      ['fold.export-steps'],
      ['fold.export-video'],
    ]);
    expect(foldCommandActionId('delete-step')).toBe('fold.delete-step');
  });

  it('adds a turn at a card’s step by putting the reader there first', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
    const [first, last] = shownSteps();
    state().moveFoldCursor(first!.id);
    await settle();
    // The last step's card: the path's tip, where a turn is added.
    const turn = currentFoldActions(t, last!.id).find(
      (action) => action.kind === 'command' && action.id === 'turn-over'
    );
    expect(turn).toMatchObject({ disabled: false });
    expect(turn).not.toHaveProperty('note');
    if (turn?.kind === 'command') turn.run();
    await settle();
    const added = shownSteps()[2];
    expect(added).toMatchObject({ parent: last!.id, op: { kind: 'turn' } });
    expect(state().foldReader?.cursor).toBe(added?.id);
  });

  it('puts a turn in before the step a redo put back after its step while it folded (D8)', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await settle();
    // The tip when it was asked; by the time it landed, a redo had put a step back after it.
    const commitStep = vi
      .spyOn(app.session!, 'commitStep')
      .mockResolvedValue({ status: 'not-at-tip' });
    const insertStep = vi.spyOn(app.session!, 'insertStep').mockResolvedValue(INSERTED);
    analytics.trackFoldStepAdded.mockClear();
    try {
      const turn = currentFoldActions(t, shownSteps()[0]!.id).find(
        (action) => action.kind === 'command' && action.id === 'turn-over'
      );
      if (turn?.kind !== 'command') throw new Error('no turn');
      turn.run();
      await settle();
      expect(commitStep).toHaveBeenCalledTimes(1);
      expect(insertStep).toHaveBeenCalledExactlyOnceWith(
        { kind: 'turn', axis: 'vertical' },
        undefined
      );
      expect(analytics.trackFoldStepAdded.mock.calls).toEqual([['turn', undefined, 'insert']]);
    } finally {
      commitStep.mockRestore();
      insertStep.mockRestore();
    }
  });

  it('offers a turn on the card of a step before the tip (fold-insert-step D8)', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
    const [first] = shownSteps();
    for (const id of ['turn-over', 'rotate'] as const) {
      const action = currentFoldActions(t, first!.id).find(
        (each) => each.kind === 'command' && each.id === id
      );
      expect(action).toMatchObject({ disabled: false });
      expect(action).not.toHaveProperty('note');
    }
  });

  it('takes the Rotate tool at a card’s step, the reader put there first, and adds nothing until it is applied', async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
    const [first, last] = shownSteps();
    state().moveFoldCursor(first!.id);
    await settle();
    const rotate = currentFoldActions(t, last!.id).find(
      (action) => action.kind === 'command' && action.id === 'rotate'
    );
    expect(rotate).toMatchObject({ label: 'Rotate…', disabled: false });
    if (rotate?.kind === 'command') rotate.run();
    await settle();
    expect(state().foldReader?.cursor).toBe(last!.id);
    expect(foldTools().store.getState().tool).toBe('rotate');
    expect(shownSteps()).toHaveLength(2);
    foldTools().putDown();
  });
});
